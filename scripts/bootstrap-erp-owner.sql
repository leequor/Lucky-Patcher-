-- Run with psql -X as the unimpersonated database/public.users owner.
-- Required: -v owner_auth_id=<existing-uuid> -v owner_email=<confirmed-email>.
-- Defaults: read-only preview; approval alone never completes password setup.
-- See docs/erp/owner-bootstrap.md. No account, credential, token or RPC is created.
\set ON_ERROR_STOP on
\if :{?dry_run}
\else
  \set dry_run true
\endif
\if :{?complete_existing_password}
\else
  \set complete_existing_password false
\endif

-- Cast flags before branching: an invalid psql boolean must never mean "apply".
SELECT :'dry_run'::boolean AS bootstrap_dry_run,
       :'complete_existing_password'::boolean AS bootstrap_complete \gset
\if :bootstrap_dry_run
  BEGIN READ ONLY;
\else
  BEGIN;
\endif
SET LOCAL search_path = pg_catalog;
SELECT set_config('erp.bootstrap_owner_id', :'owner_auth_id'::uuid::text, true) AS bootstrap_owner_id,
       set_config('erp.bootstrap_owner_email', lower(btrim(:'owner_email')), true) AS bootstrap_owner_email,
       set_config('erp.bootstrap_dry_run', :'bootstrap_dry_run', true) AS bootstrap_read_only,
       set_config('erp.bootstrap_complete', :'bootstrap_complete', true) AS bootstrap_completion \gset

DO $bootstrap$
DECLARE
  v_id uuid := current_setting('erp.bootstrap_owner_id')::uuid;
  v_email text := current_setting('erp.bootstrap_owner_email');
  v_dry_run boolean := current_setting('erp.bootstrap_dry_run')::boolean;
  v_complete boolean := current_setting('erp.bootstrap_complete')::boolean;
  v_auth record; v_target public.users; v_before jsonb; v_count integer;
BEGIN
  IF current_user <> session_user OR session_user IN ('anon','authenticated','service_role','authenticator')
     OR NOT EXISTS (SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba
       WHERE d.datname = current_database() AND r.rolname = current_user)
     OR NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
       WHERE c.oid = 'public.users'::regclass AND r.rolname = current_user) THEN
    RAISE EXCEPTION 'Connect directly as the database and ERP users-table owner; API roles/SET ROLE are not supported.' USING ERRCODE = '42501';
  END IF;
  -- Auth email events lock Auth before the advisory lock; keep that same order.
  IF NOT v_dry_run THEN
    PERFORM 1 FROM auth.users WHERE id = v_id FOR SHARE;
  END IF;
  -- Same lock as erp_update_user/erp_issue_password_setup, held through commit.
  PERFORM pg_advisory_xact_lock(721904731);
  IF NOT v_dry_run THEN
    LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE;
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE role = 'superadmin' AND account_status = 'active'
      AND NOT password_setup_required AND NOT is_deleted
      AND (separation_date IS NULL OR separation_date > CURRENT_DATE)) THEN
    RAISE EXCEPTION 'An enabled superadmin already exists. Use the normal Users flow.' USING ERRCODE = '23514';
  END IF;
  -- Read only a password-presence boolean, never the encrypted value itself.
  SELECT id, email, email_confirmed_at, coalesce(encrypted_password, '') <> '' AS has_password
    INTO v_auth FROM auth.users WHERE id = v_id;
  IF NOT FOUND OR v_email = '' OR length(v_email) > 254
     OR lower(v_auth.email) IS DISTINCT FROM v_email OR v_auth.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Supply the UUID and matching email of an existing, email-confirmed Auth account.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_target FROM public.users WHERE id = v_id;
  IF NOT FOUND OR lower(v_target.email) IS DISTINCT FROM v_email THEN
    RAISE EXCEPTION 'The chosen Auth account must already have a matching ERP profile.' USING ERRCODE = '23514';
  END IF;
  IF v_target.is_deleted OR v_target.separation_date IS NOT NULL
     OR v_target.account_status NOT IN ('pending','active') THEN
    RAISE EXCEPTION 'Choose an eligible profile without deletion, blocking, disapproval or separation.' USING ERRCODE = '23514';
  END IF;
  IF v_complete AND NOT v_auth.has_password THEN
    RAISE EXCEPTION 'Existing-password completion requires a preexisting Auth password. No password is set by this script.' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND NOT tgisinternal
      AND tgname IN ('erp_guard_identity_update','erp_audit_identity_update') AND tgenabled = 'O') <> 2 THEN
    RAISE EXCEPTION 'Expected enabled identity guard/audit triggers are missing or changed; reconcile migrations first.' USING ERRCODE = '23514';
  END IF;
  IF v_dry_run THEN
    RAISE NOTICE 'Read-only preflight passed. Proposed status: %, password setup required: %.',
      CASE WHEN v_complete THEN 'active' ELSE 'pending' END, NOT v_complete;
    RETURN;
  END IF;

  v_before := jsonb_build_object('role',v_target.role,'account_status',v_target.account_status,
    'approved_at',v_target.approved_at,'password_setup_required',v_target.password_setup_required,
    'password_setup_completed_at',v_target.password_setup_completed_at,'access_version',v_target.access_version);
  -- Owner-selected identity is the audit subject/actor; this is not a login token.
  PERFORM set_config('request.jwt.claim.sub', v_id::text, true);
  ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
  UPDATE public.users SET role = 'superadmin', approved_at = coalesce(approved_at, now()), approved_by = v_id,
    account_status = CASE WHEN v_complete THEN 'active' ELSE 'pending' END,
    password_setup_required = NOT v_complete,
    password_setup_completed_at = CASE WHEN v_complete THEN now() ELSE password_setup_completed_at END,
    access_version = access_version + 1
    WHERE id = v_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Bootstrap must update exactly one chosen owner.' USING ERRCODE = '23514'; END IF;
  ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
  -- Keep the standard identity audit, and append explicit operator attribution.
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details)
    VALUES ('user',v_id::text,'update',v_id,jsonb_build_object(
      'operation','bootstrap_first_superadmin','operator_role',session_user,
      'password_basis',CASE WHEN v_complete THEN 'owner_attested_existing_auth_password' ELSE 'one_time_setup_pending' END,
      'before',v_before,'after',jsonb_build_object('role','superadmin',
        'account_status',CASE WHEN v_complete THEN 'active' ELSE 'pending' END,
        'password_setup_required',NOT v_complete)));
END;
$bootstrap$;

SELECT :'bootstrap_dry_run'::boolean AS dry_run, id AS owner_auth_id, email, role, account_status,
       approved_at, password_setup_required, password_setup_completed_at, access_version
FROM public.users WHERE id = :'owner_auth_id'::uuid;
\if :bootstrap_dry_run
  ROLLBACK;
\else
  COMMIT;
\endif
