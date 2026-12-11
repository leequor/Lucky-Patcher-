BEGIN;

CREATE TABLE public.user_password_setup_attempts (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expected_email text NOT NULL CHECK (length(expected_email) BETWEEN 1 AND 254),
  expected_version bigint NOT NULL CHECK (expected_version >= 0),
  actor_id uuid NOT NULL REFERENCES public.users(id),
  requested_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  -- Detect password progress, consumption or another publication during delivery.
  setup_state_hash text NOT NULL CHECK (setup_state_hash ~ '^[0-9a-f]{64}$')
);
ALTER TABLE public.user_password_setup_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_password_setup_attempts FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.erp_reserve_password_setup(p_user_id uuid,p_token_hash text,p_email text,p_expected_version bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_target public.users; v_setup public.user_password_setup; v_now timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(721904731);
  IF NOT public.erp_has_right('audit.view') THEN RAISE EXCEPTION 'Active superadmin required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_target FROM public.users WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_target.account_status <> 'pending' OR v_target.approved_at IS NULL OR NOT v_target.password_setup_required
    OR v_target.is_deleted OR v_target.separation_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'Approve a pending account before issuing setup.' USING ERRCODE = '23514';
  END IF;
  IF p_expected_version IS NULL OR p_expected_version IS DISTINCT FROM v_target.access_version
    OR p_email IS NULL OR p_email IS DISTINCT FROM v_target.email
    OR p_email IS DISTINCT FROM (SELECT email FROM auth.users WHERE id=p_user_id) THEN
    RAISE EXCEPTION 'Account identity changed. Reload.' USING ERRCODE = '40001';
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid token hash.' USING ERRCODE = '22023';
  END IF;
  -- An expired lease does not prove an uncertain provider request has stopped.
  IF EXISTS(SELECT 1 FROM public.user_password_setup_attempts WHERE user_id=p_user_id) THEN
    RAISE EXCEPTION 'A setup delivery request is unresolved. Inspect it before retrying.' USING ERRCODE = '55P03';
  END IF;
  SELECT * INTO v_setup FROM public.user_password_setup WHERE user_id=p_user_id FOR UPDATE;
  IF v_setup.issued_at >= v_target.approved_at AND (v_setup.password_changed_at IS NOT NULL OR v_setup.used_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Finish the current password setup before requesting another link.' USING ERRCODE = '23514';
  END IF;
  IF v_setup.token_hash = p_token_hash THEN
    RAISE EXCEPTION 'Use a new setup token.' USING ERRCODE = '22023';
  END IF;
  v_now := clock_timestamp();
  INSERT INTO public.user_password_setup_attempts(user_id,token_hash,expected_email,expected_version,actor_id,requested_at,expires_at,setup_state_hash)
    VALUES(p_user_id,p_token_hash,p_email,p_expected_version,auth.uid(),v_now,v_now+interval '5 minutes',
      encode(sha256(convert_to(coalesce(to_jsonb(v_setup)::text,'null'),'UTF8')),'hex'));
END;
$$;

CREATE FUNCTION public.erp_publish_password_setup(p_user_id uuid,p_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_target public.users; v_attempt public.user_password_setup_attempts; v_setup public.user_password_setup;
BEGIN
  PERFORM pg_advisory_xact_lock(721904731);
  IF NOT public.erp_has_right('audit.view') THEN RAISE EXCEPTION 'Active superadmin required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_target FROM public.users WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_target.account_status <> 'pending' OR v_target.approved_at IS NULL OR NOT v_target.password_setup_required
    OR v_target.is_deleted OR v_target.separation_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'Account is no longer eligible for password setup.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_setup FROM public.user_password_setup WHERE user_id=p_user_id FOR UPDATE;
  -- A lost successful response is a no-op, never a second issue/reset/audit.
  IF p_token_hash=v_setup.token_hash AND EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='user'
    AND entity_id=p_user_id::text AND action='setup_link_published' AND actor_id=auth.uid()
    AND details->>'token_hash'=p_token_hash AND details->>'access_version'=v_target.access_version::text
    AND details->>'email_sha256'=encode(sha256(convert_to(v_target.email,'UTF8')),'hex')) THEN
    RETURN;
  END IF;
  SELECT * INTO v_attempt FROM public.user_password_setup_attempts WHERE user_id=p_user_id FOR UPDATE;
  IF NOT FOUND OR p_token_hash IS NULL OR v_attempt.token_hash IS DISTINCT FROM p_token_hash
    OR v_attempt.actor_id IS DISTINCT FROM auth.uid() OR v_attempt.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'Setup attempt is invalid, expired or superseded.' USING ERRCODE = '42501';
  END IF;
  IF v_attempt.expected_version IS DISTINCT FROM v_target.access_version
    OR v_attempt.expected_email IS DISTINCT FROM v_target.email
    OR v_attempt.expected_email IS DISTINCT FROM (SELECT email FROM auth.users WHERE id=p_user_id)
    OR v_attempt.requested_at < v_target.approved_at THEN
    RAISE EXCEPTION 'Account identity changed. Reload.' USING ERRCODE = '40001';
  END IF;
  IF v_attempt.setup_state_hash IS DISTINCT FROM encode(sha256(convert_to(coalesce(to_jsonb(v_setup)::text,'null'),'UTF8')),'hex') THEN
    RAISE EXCEPTION 'Password setup progressed during delivery. Reload.' USING ERRCODE = '40001';
  END IF;
  PERFORM public.erp_issue_password_setup(p_user_id,p_token_hash);
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details) VALUES('user',p_user_id::text,'setup_link_published',auth.uid(),
    jsonb_build_object('token_hash',p_token_hash,'access_version',v_target.access_version,
      'email_sha256',encode(sha256(convert_to(v_target.email,'UTF8')),'hex')));
  DELETE FROM public.user_password_setup_attempts WHERE user_id=p_user_id;
END;
$$;

CREATE FUNCTION public.erp_cancel_password_setup(p_user_id uuid,p_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(721904731);
  IF NOT public.erp_has_right('audit.view') THEN RAISE EXCEPTION 'Active superadmin required.' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.users WHERE id=p_user_id FOR UPDATE;
  DELETE FROM public.user_password_setup_attempts WHERE user_id=p_user_id AND token_hash=p_token_hash AND actor_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Setup reservation does not match.' USING ERRCODE = '42501'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_check_password_setup(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_setup public.user_password_setup; v_user public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in using the emailed setup link.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_user FROM public.users WHERE id=auth.uid();
  IF v_user.id IS NULL OR v_user.account_status <> 'pending' OR v_user.approved_at IS NULL OR NOT v_user.password_setup_required
    OR v_user.is_deleted OR v_user.separation_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'This setup link is invalid, expired or already used.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_setup FROM public.user_password_setup WHERE user_id=auth.uid() AND token_hash=p_token_hash;
  -- Preserve a usable older link while another delivery is unresolved.
  IF v_setup.user_id IS NOT NULL AND v_setup.used_at IS NULL AND v_setup.expires_at>now() AND v_setup.issued_at>=v_user.approved_at THEN
    RETURN jsonb_build_object('valid',true,'passwordChanged',CASE WHEN EXISTS(SELECT 1 FROM auth.users
      WHERE id=auth.uid() AND nullif(btrim(encrypted_password),'') IS NOT NULL)
      THEN coalesce(v_setup.password_changed_at>=v_setup.issued_at,false) ELSE false END);
  END IF;
  IF EXISTS(SELECT 1 FROM public.user_password_setup_attempts a JOIN public.users actor ON actor.id=a.actor_id
    WHERE a.user_id=auth.uid() AND a.token_hash=p_token_hash AND a.expected_email=v_user.email
      AND a.expected_email=(SELECT email FROM auth.users WHERE id=auth.uid()) AND a.expected_version=v_user.access_version
      AND a.requested_at>=v_user.approved_at AND a.expires_at>now()
      AND actor.role='superadmin' AND actor.account_status='active' AND NOT actor.password_setup_required AND NOT actor.is_deleted
      AND (actor.separation_date IS NULL OR actor.separation_date>CURRENT_DATE)) THEN
    RETURN jsonb_build_object('valid',false,'pending',true,'passwordChanged',false);
  END IF;
  RAISE EXCEPTION 'This setup link is invalid, expired or already used.' USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_complete_password_setup(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_setup public.user_password_setup; v_result jsonb; v_hash text;
BEGIN
  -- Lock the authoritative hash before identity/setup locks, as Auth does.
  SELECT encrypted_password INTO v_hash FROM auth.users WHERE id=auth.uid() FOR SHARE;
  PERFORM pg_advisory_xact_lock(721904731);
  v_result := public.erp_check_password_setup(p_token_hash);
  IF v_result->>'valid' IS DISTINCT FROM 'true' OR nullif(btrim(v_hash),'') IS NULL THEN
    RAISE EXCEPTION 'Set the initial password before completing setup.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_setup FROM public.user_password_setup WHERE user_id=auth.uid() FOR UPDATE;
  IF v_setup.password_changed_at IS NULL OR v_setup.password_changed_at<v_setup.issued_at THEN
    RAISE EXCEPTION 'Set the initial password before completing setup.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.user_password_setup SET used_at=now(),used_by=auth.uid() WHERE user_id=auth.uid();
  UPDATE public.users SET account_status='active',password_setup_required=false,password_setup_completed_at=now()
    WHERE id=auth.uid() RETURNING jsonb_build_object('id',id,'name',name,'email',email,'role',role,'account_status',account_status) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_auth_account_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_intent public.user_email_changes; v_actor public.users; v_target public.users; v_confirmed_email_change boolean;
BEGIN
  IF NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password THEN
    UPDATE public.user_password_setup SET password_changed_at=CASE WHEN nullif(btrim(NEW.encrypted_password),'') IS NOT NULL THEN now() ELSE NULL END
      WHERE user_id=NEW.id AND used_at IS NULL AND expires_at>now();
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

REVOKE ALL ON FUNCTION public.erp_issue_password_setup(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.erp_reserve_password_setup(uuid,text,text,bigint),public.erp_publish_password_setup(uuid,text),public.erp_cancel_password_setup(uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.erp_reserve_password_setup(uuid,text,text,bigint),public.erp_publish_password_setup(uuid,text),public.erp_cancel_password_setup(uuid,text) TO authenticated;

COMMIT;
