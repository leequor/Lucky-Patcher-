BEGIN;

CREATE FUNCTION public.erp_issue_password_setup(p_user_id uuid,p_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_target public.users;
BEGIN
  PERFORM pg_advisory_xact_lock(721904731);
  IF NOT public.erp_has_right('audit.view') THEN RAISE EXCEPTION 'Active superadmin required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_target FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_target.account_status <> 'pending' OR v_target.approved_at IS NULL OR NOT v_target.password_setup_required
     OR v_target.is_deleted OR v_target.separation_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'Approve a pending account before issuing setup.' USING ERRCODE = '23514';
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid token hash.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.user_password_setup (user_id,token_hash,issued_at,expires_at)
    VALUES (p_user_id,p_token_hash,now(),now() + interval '1 hour')
    ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, issued_at = EXCLUDED.issued_at,
      expires_at = EXCLUDED.expires_at, password_changed_at = NULL, used_at = NULL, used_by = NULL;
  INSERT INTO public.audit_log (entity_type,entity_id,action,actor_id,details)
    VALUES ('user',p_user_id::text,'setup_link_issued',auth.uid(),jsonb_build_object('expires_at',now() + interval '1 hour'));
END;
$$;

CREATE FUNCTION public.erp_check_password_setup(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_setup public.user_password_setup; v_user public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in using the emailed setup link.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid();
  SELECT * INTO v_setup FROM public.user_password_setup WHERE user_id = auth.uid() AND token_hash = p_token_hash;
  IF v_user.id IS NULL OR v_setup.user_id IS NULL OR v_setup.used_at IS NOT NULL OR v_setup.expires_at <= now()
     OR v_user.account_status <> 'pending' OR v_user.approved_at IS NULL OR NOT v_user.password_setup_required
     OR v_setup.issued_at < v_user.approved_at OR v_user.is_deleted OR v_user.separation_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'This setup link is invalid, expired or already used.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('valid',true,'passwordChanged',v_setup.password_changed_at >= v_setup.issued_at);
END;
$$;

CREATE FUNCTION public.erp_complete_password_setup(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_setup public.user_password_setup; v_result jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(721904731);
  PERFORM public.erp_check_password_setup(p_token_hash);
  SELECT * INTO v_setup FROM public.user_password_setup WHERE user_id = auth.uid() FOR UPDATE;
  IF v_setup.password_changed_at IS NULL OR v_setup.password_changed_at < v_setup.issued_at THEN
    RAISE EXCEPTION 'Set the initial password before completing setup.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.user_password_setup SET used_at = now(),used_by = auth.uid() WHERE user_id = auth.uid();
  UPDATE public.users SET account_status = 'active',password_setup_required = false,password_setup_completed_at = now()
    WHERE id = auth.uid()
    RETURNING jsonb_build_object('id',id,'name',name,'email',email,'role',role,'account_status',account_status) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE FUNCTION public.erp_prepare_email_change(p_user_id uuid,p_email text,p_expected_version bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor public.users; v_target public.users;
BEGIN
  PERFORM pg_advisory_xact_lock(721904731);
  IF NOT public.erp_has_right('users.manage') THEN RAISE EXCEPTION 'Active administrator required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_actor FROM public.users WHERE id = auth.uid();
  SELECT * INTO v_target FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_actor.role <> 'superadmin' AND v_target.role <> 'user' THEN RAISE EXCEPTION 'Account not manageable.' USING ERRCODE = '42501'; END IF;
  IF p_expected_version IS NULL OR p_expected_version <> v_target.access_version THEN RAISE EXCEPTION 'Account changed. Reload.' USING ERRCODE = '40001'; END IF;
  IF p_email IS NULL OR length(p_email) > 254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid email.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.user_email_changes (user_id,email,actor_id,expected_version,expires_at)
    VALUES (p_user_id,lower(btrim(p_email)),auth.uid(),p_expected_version,now() + interval '5 minutes')
    ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email,actor_id = EXCLUDED.actor_id,
      expected_version = EXCLUDED.expected_version,expires_at = EXCLUDED.expires_at;
END;
$$;

-- GoTrue owns the auth.users row. Only a real encrypted-password change records
-- setup progress; metadata edits, an approval or a client completion claim do not.
CREATE FUNCTION public.erp_auth_account_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_intent public.user_email_changes; v_actor public.users; v_target public.users; v_confirmed_email_change boolean;
BEGIN
  IF NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password THEN
    UPDATE public.user_password_setup SET password_changed_at = now()
      WHERE user_id = NEW.id AND used_at IS NULL AND expires_at > now();
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    PERFORM pg_advisory_xact_lock(721904731);
    -- Verified against supabase/auth 825170ff1a020491467a94d1d7d22f62080b3f6d:
    -- internal/models/user.go ConfirmEmailChange updates email and clears the
    -- pending fields atomically. internal/api/admin.go adminUserUpdate confirms
    -- first, then SetEmail updates email alone, then clears pending tokens.
    -- Other provider versions/identity-relink flows need separate verification;
    -- no confirmed-at heuristic may substitute for a live administrator intent.
    v_confirmed_email_change := COALESCE(to_jsonb(OLD)->>'email_change','') = NEW.email
      AND COALESCE(to_jsonb(NEW)->>'email_change','') = ''
      AND COALESCE(to_jsonb(NEW)->>'email_change_token_current','') = ''
      AND COALESCE(to_jsonb(NEW)->>'email_change_token_new','') = ''
      AND COALESCE(to_jsonb(NEW)->>'email_change_confirm_status','0') = '0';
    IF v_confirmed_email_change THEN
      -- A confirmed self-service change belongs to this user even if a live
      -- administrator intent happens to match. Do not let the nested audit
      -- trigger attribute it to a stale, demoted or unrelated administrator.
      DELETE FROM public.user_email_changes WHERE user_id = NEW.id;
    ELSE
      SELECT * INTO v_intent FROM public.user_email_changes WHERE user_id = NEW.id AND email = NEW.email AND expires_at > now();
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Email change authorization is missing, expired or mismatched.' USING ERRCODE = '42501';
      END IF;
      SELECT * INTO v_actor FROM public.users WHERE id = v_intent.actor_id;
      SELECT * INTO v_target FROM public.users WHERE id = NEW.id;
      IF v_actor.id IS NULL OR v_actor.account_status <> 'active' OR v_actor.password_setup_required OR v_actor.is_deleted
        OR v_actor.separation_date <= CURRENT_DATE OR v_actor.role NOT IN ('admin','superadmin')
        OR v_actor.role <> 'superadmin' AND v_target.role <> 'user'
        OR v_target.access_version <> v_intent.expected_version THEN
        RAISE EXCEPTION 'Email change authorization changed. Reload.' USING ERRCODE = '42501';
      END IF;
    END IF;
    UPDATE public.users SET email = NEW.email WHERE id = NEW.id;
    -- The old mailbox's outstanding setup token cannot activate the new identity.
    DELETE FROM public.user_password_setup WHERE user_id = NEW.id;
    DELETE FROM public.user_email_changes WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER erp_auth_account_event AFTER UPDATE OF encrypted_password,email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.erp_auth_account_event();

CREATE FUNCTION public.erp_validate_right_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT NEW.is_deleted AND NOT EXISTS (SELECT 1 FROM public.erp_rights WHERE code = public.erp_canonical_right(NEW.right_code)) THEN
    RAISE EXCEPTION 'Assign a right from the ERP catalogue.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER erp_validate_right_assignment BEFORE INSERT OR UPDATE ON public.user_rights
  FOR EACH ROW EXECUTE FUNCTION public.erp_validate_right_assignment();

-- Salary and job-history REST/RLS reads use the same active-state and module gate
-- as application APIs. No role-only shortcut survives this policy replacement.
DO $$ DECLARE p record; BEGIN
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename='employee_job_history' LOOP
    EXECUTE format('DROP POLICY %I ON public.employee_job_history',p.policyname);
  END LOOP;
END $$;
ALTER TABLE public.employee_job_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY erp_history_select ON public.employee_job_history FOR SELECT TO authenticated
  USING (public.erp_has_right('employees.history.view') AND (NOT is_deleted OR public.erp_has_right('users.manage')));
CREATE POLICY erp_history_insert ON public.employee_job_history FOR INSERT TO authenticated
  WITH CHECK (public.erp_has_right('employees.history.add'));
CREATE POLICY erp_history_update ON public.employee_job_history FOR UPDATE TO authenticated
  USING (public.erp_has_right('employees.history.edit') OR public.erp_has_right('employees.history.delete'))
  WITH CHECK (public.erp_has_right('employees.history.edit') OR public.erp_has_right('employees.history.delete'));
REVOKE DELETE ON public.employee_job_history FROM authenticated;

REVOKE ALL ON FUNCTION public.erp_issue_password_setup(uuid,text),public.erp_check_password_setup(text),
  public.erp_complete_password_setup(text),public.erp_prepare_email_change(uuid,text,bigint),
  public.erp_auth_account_event(),public.erp_validate_right_assignment() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.erp_issue_password_setup(uuid,text),public.erp_check_password_setup(text),
  public.erp_complete_password_setup(text),public.erp_prepare_email_change(uuid,text,bigint) TO authenticated;

COMMIT;
