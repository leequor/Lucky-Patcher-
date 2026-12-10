BEGIN;

-- This guard also protects older SECURITY DEFINER employee lifecycle functions.
CREATE FUNCTION public.erp_guard_identity_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor public.users;
BEGIN
  -- ponytail: serialize rare access changes; use a dedicated lock row if volume requires it.
  PERFORM pg_advisory_xact_lock(721904731);
  -- A nested Auth trigger may mirror the provider's authoritative email only.
  IF pg_trigger_depth() > 1 AND NEW.email IS DISTINCT FROM OLD.email
     AND NEW.email = (SELECT email FROM auth.users WHERE id = OLD.id)
     AND to_jsonb(NEW) - ARRAY['email','access_version'] = to_jsonb(OLD) - ARRAY['email','access_version'] THEN
    NEW.access_version := OLD.access_version + 1;
    RETURN NEW;
  END IF;
  -- Only the single-use completion RPC can produce this exact state transition.
  IF auth.uid() = OLD.id AND OLD.password_setup_required AND OLD.approved_at IS NOT NULL
     AND NEW.account_status = 'active' AND NOT NEW.password_setup_required
     AND NEW.password_setup_completed_at = now()
     AND to_jsonb(NEW) - ARRAY['account_status','password_setup_required','password_setup_completed_at','access_version'] =
       to_jsonb(OLD) - ARRAY['account_status','password_setup_required','password_setup_completed_at','access_version']
     AND EXISTS (SELECT 1 FROM public.user_password_setup WHERE user_id = OLD.id AND used_by = auth.uid() AND used_at = now() AND password_changed_at >= issued_at) THEN
    NEW.access_version := OLD.access_version + 1;
    RETURN NEW;
  END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'An authenticated actor is required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_actor FROM public.users WHERE id = auth.uid();
  IF NOT FOUND OR v_actor.account_status <> 'active' OR v_actor.password_setup_required OR v_actor.is_deleted OR v_actor.separation_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'An active account is required.' USING ERRCODE = '42501';
  END IF;
  IF OLD.role <> 'user' AND v_actor.role <> 'superadmin' THEN
    RAISE EXCEPTION 'Only a superadmin may change this account.' USING ERRCODE = '42501';
  END IF;
  IF OLD.id <> NEW.id OR OLD.created_at <> NEW.created_at THEN
    RAISE EXCEPTION 'Identity fields are immutable.' USING ERRCODE = '42501';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role AND v_actor.role <> 'superadmin' THEN
    RAISE EXCEPTION 'Only a superadmin can assign roles.' USING ERRCODE = '42501';
  END IF;
  IF NEW.account_status IS DISTINCT FROM OLD.account_status AND v_actor.role NOT IN ('superadmin','admin') THEN
    RAISE EXCEPTION 'Only administrators can approve or block accounts.' USING ERRCODE = '42501';
  END IF;
  IF (NEW.approved_at IS DISTINCT FROM OLD.approved_at OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.password_setup_required IS DISTINCT FROM OLD.password_setup_required
      OR NEW.account_status = 'disapproved' AND NEW.account_status IS DISTINCT FROM OLD.account_status)
      AND v_actor.role <> 'superadmin' THEN
    RAISE EXCEPTION 'Only a superadmin can approve or disapprove accounts.' USING ERRCODE = '42501';
  END IF;
  IF NEW.account_status = 'active' AND NEW.password_setup_required THEN
    RAISE EXCEPTION 'Complete approved one-time password setup before activation.' USING ERRCODE = '23514';
  END IF;
  -- Old SECURITY DEFINER employee functions must not turn HR grants into
  -- account management. HR master RPCs never update public.users.
  IF v_actor.role NOT IN ('superadmin','admin') THEN
    RAISE EXCEPTION 'Only administrators can change account fields.' USING ERRCODE = '42501';
  END IF;
  IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted AND NOT public.erp_has_right(CASE WHEN NEW.is_deleted THEN 'employees.delete' ELSE 'employees.restore' END) THEN
    RAISE EXCEPTION 'Employee lifecycle right is required.' USING ERRCODE = '42501';
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Change account email through Supabase Auth.' USING ERRCODE = '42501';
  END IF;
  IF NEW.id = v_actor.id AND (NEW.role <> OLD.role OR NEW.account_status <> 'active' OR NEW.is_deleted OR NEW.separation_date <= CURRENT_DATE) THEN
    RAISE EXCEPTION 'You cannot demote or disable your own account.' USING ERRCODE = '42501';
  END IF;
  IF OLD.role = 'superadmin' AND OLD.account_status = 'active' AND NOT OLD.is_deleted
     AND (OLD.separation_date IS NULL OR OLD.separation_date > CURRENT_DATE)
     AND (NEW.role <> 'superadmin' OR NEW.account_status <> 'active' OR NEW.is_deleted OR NEW.separation_date IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.users WHERE id <> OLD.id AND role = 'superadmin' AND account_status = 'active' AND NOT is_deleted AND separation_date IS NULL) THEN
    RAISE EXCEPTION 'Keep at least one active superadmin without a separation date.' USING ERRCODE = '23514';
  END IF;
  IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  NEW.access_version := OLD.access_version + 1;
  RETURN NEW;
END;
$$;
CREATE TRIGGER erp_guard_identity_update BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.erp_guard_identity_update();

CREATE FUNCTION public.erp_audit_identity_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid;
BEGIN
  IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  v_actor := auth.uid();
  IF pg_trigger_depth() > 1 AND NEW.email IS DISTINCT FROM OLD.email THEN
    -- Self-service confirmation removes any queued intent before mirroring.
    -- A surviving administrator intent must still match the pre-mirror version.
    SELECT c.actor_id INTO v_actor FROM public.user_email_changes c
      JOIN public.users a ON a.id = c.actor_id
      WHERE c.user_id = NEW.id AND c.email = NEW.email AND c.expires_at > now()
        AND c.expected_version = OLD.access_version
        AND a.account_status = 'active' AND NOT a.password_setup_required AND NOT a.is_deleted
        AND (a.separation_date IS NULL OR a.separation_date > CURRENT_DATE)
        AND (a.role = 'superadmin' OR a.role = 'admin' AND OLD.role = 'user');
    v_actor := COALESCE(v_actor,NEW.id);
  END IF;
  INSERT INTO public.audit_log (entity_type,entity_id,action,actor_id,details)
    VALUES ('user',NEW.id::text,'update',v_actor,jsonb_build_object(
      'before',jsonb_build_object('name',OLD.name,'email',OLD.email,'role',OLD.role,'account_status',OLD.account_status,'approved_at',OLD.approved_at,'password_setup_required',OLD.password_setup_required,'empno',OLD.empno,'is_deleted',OLD.is_deleted,'separation_date',OLD.separation_date,'access_version',OLD.access_version),
      'after',jsonb_build_object('name',NEW.name,'email',NEW.email,'role',NEW.role,'account_status',NEW.account_status,'approved_at',NEW.approved_at,'password_setup_required',NEW.password_setup_required,'empno',NEW.empno,'is_deleted',NEW.is_deleted,'separation_date',NEW.separation_date,'access_version',NEW.access_version)));
  RETURN NEW;
END;
$$;
CREATE TRIGGER erp_audit_identity_update AFTER UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.erp_audit_identity_update();

CREATE FUNCTION public.erp_update_user(p_user_id uuid,p_changes jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor public.users;
  v_target public.users;
  v_result jsonb;
  v_rights text[];
  v_before jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to continue.' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(721904731);
  SELECT * INTO v_actor FROM public.users WHERE id = auth.uid();
  IF NOT public.erp_has_right('users.manage') THEN RAISE EXCEPTION 'Active administrator required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_target FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND OR (v_actor.role <> 'superadmin' AND v_target.role <> 'user') THEN
    RAISE EXCEPTION 'Account not found or not manageable.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_changes) IS DISTINCT FROM 'object' OR p_changes = '{}'::jsonb THEN
    RAISE EXCEPTION 'Submit a change object.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN ('name','role','account_status','rights','modules','expectedVersion','approved','empno')) THEN
    RAISE EXCEPTION 'Unsupported user field.' USING ERRCODE = '22023';
  END IF;
  IF NOT (p_changes ? 'expectedVersion') OR jsonb_typeof(p_changes->'expectedVersion') <> 'number'
     OR (p_changes->>'expectedVersion') !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Reload the account before editing.' USING ERRCODE = '22023';
  END IF;
  IF (p_changes->>'expectedVersion')::numeric <> v_target.access_version THEN
    RAISE EXCEPTION 'This account changed. Reload before saving.' USING ERRCODE = '40001';
  END IF;
  IF p_changes - 'expectedVersion' = '{}'::jsonb THEN RAISE EXCEPTION 'Choose a change to save.' USING ERRCODE = '22023'; END IF;
  IF p_changes ? 'name' AND (jsonb_typeof(p_changes->'name') <> 'string' OR length(btrim(p_changes->>'name')) NOT BETWEEN 1 AND 100 OR (p_changes->>'name') ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'Enter a name of 1-100 characters.' USING ERRCODE = '22023';
  END IF;
  IF p_changes ? 'role' AND (jsonb_typeof(p_changes->'role') <> 'string' OR p_changes->>'role' NOT IN ('user','admin','superadmin')) THEN
    RAISE EXCEPTION 'Choose a valid role.' USING ERRCODE = '22023';
  END IF;
  IF p_changes ? 'role' AND p_changes->>'role' <> v_target.role AND v_actor.role <> 'superadmin' THEN
    RAISE EXCEPTION 'Only a superadmin can assign roles.' USING ERRCODE = '42501';
  END IF;
  IF p_changes ? 'account_status' AND (jsonb_typeof(p_changes->'account_status') <> 'string' OR p_changes->>'account_status' NOT IN ('pending','active','blocked','disapproved','deleted','separated')) THEN
    RAISE EXCEPTION 'Choose a valid account status.' USING ERRCODE = '22023';
  END IF;
  IF p_changes ? 'approved' AND (p_changes->'approved' <> 'true'::jsonb OR v_actor.role <> 'superadmin'
    OR v_target.account_status NOT IN ('pending','disapproved') OR v_target.is_deleted OR v_target.separation_date <= CURRENT_DATE) THEN
    RAISE EXCEPTION 'Only a superadmin can approve a pending registration.' USING ERRCODE = '42501';
  END IF;
  IF p_changes ? 'account_status' AND p_changes->>'account_status' <> v_target.account_status
    AND (v_target.account_status IN ('pending','disapproved') OR p_changes->>'account_status' IN ('pending','disapproved'))
    AND NOT (v_actor.role = 'superadmin' AND p_changes->>'account_status' IN ('pending','disapproved')) THEN
    RAISE EXCEPTION 'Only a superadmin can decide registration status.' USING ERRCODE = '42501';
  END IF;
  IF p_changes->>'account_status' = 'active' AND v_target.password_setup_required THEN
    RAISE EXCEPTION 'Use approved one-time password setup before activation.' USING ERRCODE = '23514';
  END IF;
  IF p_changes ? 'empno' AND p_changes->'empno' <> 'null'::jsonb
     AND (jsonb_typeof(p_changes->'empno') <> 'string' OR p_changes->>'empno' !~ '^[A-Za-z0-9._-]{1,50}$') THEN
    RAISE EXCEPTION 'Choose a valid employee number.' USING ERRCODE = '22023';
  END IF;
  IF p_changes->>'account_status' = 'active' AND (v_target.is_deleted OR v_target.separation_date <= CURRENT_DATE) THEN
    RAISE EXCEPTION 'Restore the employee record or end the separation before activating.' USING ERRCODE = '23514';
  END IF;
  IF (p_changes ? 'rights') <> (p_changes ? 'modules') THEN
    RAISE EXCEPTION 'Save rights and modules together.' USING ERRCODE = '22023';
  END IF;
  IF p_changes ? 'rights' THEN
    IF COALESCE(p_changes->>'role',v_target.role) <> 'user' THEN RAISE EXCEPTION 'Administrator rights are determined by role.' USING ERRCODE = '22023'; END IF;
    IF jsonb_typeof(p_changes->'rights') <> 'array' THEN RAISE EXCEPTION 'Rights must be an array.' USING ERRCODE = '22023'; END IF;
    IF jsonb_array_length(p_changes->'rights') > 41 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_changes->'rights') x
      WHERE jsonb_typeof(x) <> 'string' OR NOT EXISTS (SELECT 1 FROM public.erp_rights WHERE code = public.erp_canonical_right(x #>> '{}'))
    ) THEN RAISE EXCEPTION 'Unknown right.' USING ERRCODE = '22023'; END IF;
    IF jsonb_typeof(p_changes->'modules') <> 'object' THEN RAISE EXCEPTION 'Modules must be an object.' USING ERRCODE = '22023'; END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(p_changes->'modules')) <> 5 OR EXISTS (
      SELECT 1 FROM jsonb_each(p_changes->'modules') m
      WHERE m.key NOT IN ('customers','products','hr','sales','reports') OR jsonb_typeof(m.value) <> 'boolean'
    ) THEN RAISE EXCEPTION 'Provide all five module switches as booleans.' USING ERRCODE = '22023'; END IF;
    SELECT COALESCE(array_agg(DISTINCT public.erp_canonical_right(x)),ARRAY[]::text[]) INTO v_rights FROM jsonb_array_elements_text(p_changes->'rights') x;
    SELECT jsonb_build_object('rights',(SELECT COALESCE(jsonb_agg(right_code ORDER BY right_code),'[]'::jsonb) FROM public.user_rights WHERE user_id = p_user_id AND NOT is_deleted),
      'modules',(SELECT jsonb_object_agg(module_code,enabled) FROM public.user_modules WHERE user_id = p_user_id)) INTO v_before;
    UPDATE public.user_rights SET is_deleted = true, revoked_at = now(), updated_at = now() WHERE user_id = p_user_id AND NOT is_deleted;
    INSERT INTO public.user_rights (user_id,right_code) SELECT p_user_id,unnest(v_rights)
      ON CONFLICT (user_id,right_code) DO UPDATE SET is_deleted = false, revoked_at = NULL, updated_at = now();
    INSERT INTO public.user_modules (user_id,module_code,enabled)
      SELECT p_user_id,key,value::boolean FROM jsonb_each_text(p_changes->'modules')
      ON CONFLICT (user_id,module_code) DO UPDATE SET enabled = EXCLUDED.enabled;
    INSERT INTO public.audit_log (entity_type,entity_id,action,actor_id,details)
      VALUES ('user',p_user_id::text,'access_update',auth.uid(),jsonb_build_object('before',v_before,'after',jsonb_build_object('rights',to_jsonb(v_rights),'modules',p_changes->'modules')));
  END IF;
  UPDATE public.users SET
    access_version = access_version + 1,
    name = CASE WHEN p_changes ? 'name' THEN btrim(p_changes->>'name') ELSE name END,
    role = COALESCE(p_changes->>'role',role),
    empno = CASE WHEN p_changes ? 'empno' THEN p_changes->>'empno' ELSE empno END,
    account_status = CASE WHEN p_changes ? 'approved' THEN 'pending' ELSE COALESCE(p_changes->>'account_status',account_status) END,
    approved_at = CASE WHEN p_changes ? 'approved' THEN now() WHEN p_changes->>'account_status' = 'disapproved' THEN NULL ELSE approved_at END,
    approved_by = CASE WHEN p_changes ? 'approved' THEN auth.uid() WHEN p_changes->>'account_status' = 'disapproved' THEN NULL ELSE approved_by END,
    password_setup_required = CASE WHEN p_changes ? 'approved' THEN true ELSE password_setup_required END
    WHERE id = p_user_id RETURNING jsonb_build_object('id',id,'name',name,'email',email,'role',role,'account_status',account_status,'approved_at',approved_at,'password_setup_required',password_setup_required,'empno',empno,'is_deleted',is_deleted,'separation_date',separation_date,'created_at',created_at,'access_version',access_version) INTO v_result;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.erp_guard_identity_update(),public.erp_audit_identity_update(),public.erp_update_user(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.erp_update_user(uuid,jsonb) TO authenticated;

COMMIT;
