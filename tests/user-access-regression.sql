-- ISOLATED DATABASE ONLY. Requires the existing ERP schema and migrations
-- through 20261210174000_hr_employment_history_guards.sql. Run as database owner:
-- psql -v ON_ERROR_STOP=1 -f tests/user-access-regression.sql
-- Everything, including fixture Auth accounts, is rolled back. Do not run
-- against a hosted/shared database.
BEGIN;

-- The portable test bootstrap models only the Auth columns used by this case.
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_change text NOT NULL DEFAULT '';
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_change_token_current text NOT NULL DEFAULT '';
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_change_token_new text NOT NULL DEFAULT '';
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_change_confirm_status smallint NOT NULL DEFAULT 0;

INSERT INTO auth.users (id,email,raw_user_meta_data) VALUES
 ('f0100000-0000-4000-8000-000000000001','access-owner-a@example.test','{"name":" Owner A ","role":"superadmin","account_status":"active"}'),
 ('f0100000-0000-4000-8000-000000000002','access-owner-b@example.test','{"name":"Owner B"}'),
 ('f0100000-0000-4000-8000-000000000003','access-admin@example.test','{"name":"Admin"}'),
 ('f0100000-0000-4000-8000-000000000004','access-staff@example.test','{"name":"Staff"}'),
 ('f0100000-0000-4000-8000-000000000005','access-pending@example.test','{"name":"Pending"}'),
 ('f0100000-0000-4000-8000-000000000006','access-mismatch@example.test','{"name":"Mismatch target"}'),
 ('f0100000-0000-4000-8000-000000000007','access-stale@example.test','{"name":"Stale target"}'),
 ('f0100000-0000-4000-8000-000000000008','access-confirm@example.test','{"name":"Confirm target"}'),
 ('f0100000-0000-4000-8000-000000000009','access-valid-intent@example.test','{"name":"Valid intent target"}'),
 ('f0100000-0000-4000-8000-000000000010','access-confirm-demoted@example.test','{"name":"Demoted intent confirmation"}'),
 ('f0100000-0000-4000-8000-000000000011','access-confirm-version@example.test','{"name":"Stale version confirmation"}'),
 ('f0100000-0000-4000-8000-000000000012','access-confirm-live@example.test','{"name":"Live intent confirmation"}'),
 ('f0100000-0000-4000-8000-000000000013','access-hr-editor@example.test','{"name":"HR editor"}'),
 ('f0100000-0000-4000-8000-000000000014','access-separated@example.test','{"name":"Separated account"}'),
 ('f0100000-0000-4000-8000-000000000015','access-hr-setup@example.test','{"name":"HR setup gate"}');
DO $$ BEGIN
  ASSERT (SELECT role = 'user' AND account_status = 'pending' AND name = 'Owner A' FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000001'), 'Signup trusted role/status metadata or failed to trim name';
  ASSERT (SELECT count(*) = 5 AND bool_and(NOT enabled) FROM public.user_modules WHERE user_id = 'f0100000-0000-4000-8000-000000000005'), 'Signup must have no module access';
END $$;

-- Fixture bootstrap is restricted to this rolled-back owner connection.
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role = 'superadmin'
  WHERE id IN ('f0100000-0000-4000-8000-000000000001','f0100000-0000-4000-8000-000000000002');
UPDATE public.users SET role = 'admin' WHERE id = 'f0100000-0000-4000-8000-000000000003';
-- Ready active fixtures have completed approval/setup and retain version 0.
UPDATE public.users SET account_status = 'active', approved_at = now(), approved_by = 'f0100000-0000-4000-8000-000000000001',
  password_setup_required = false, password_setup_completed_at = now()
  WHERE id IN ('f0100000-0000-4000-8000-000000000001','f0100000-0000-4000-8000-000000000002',
    'f0100000-0000-4000-8000-000000000003','f0100000-0000-4000-8000-000000000004',
    'f0100000-0000-4000-8000-000000000013','f0100000-0000-4000-8000-000000000014');
UPDATE public.users SET separation_date = CURRENT_DATE - 1 WHERE id = 'f0100000-0000-4000-8000-000000000014';
-- Deliberately inconsistent legacy state isolates the setup gate from status.
UPDATE public.users SET account_status = 'active', approved_at = now(), approved_by = 'f0100000-0000-4000-8000-000000000001'
  WHERE id = 'f0100000-0000-4000-8000-000000000015';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
INSERT INTO public.user_rights(user_id,right_code)
  SELECT u.id,r.code FROM (VALUES ('f0100000-0000-4000-8000-000000000013'::uuid),('f0100000-0000-4000-8000-000000000015'::uuid)) u(id)
  CROSS JOIN (VALUES ('hr.view'),('hr.empAdd'),('hr.empEdit')) r(code);
UPDATE public.user_modules SET enabled = true WHERE module_code = 'hr'
  AND user_id IN ('f0100000-0000-4000-8000-000000000013','f0100000-0000-4000-8000-000000000015');

SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
SELECT public.erp_update_user('f0100000-0000-4000-8000-000000000004', jsonb_build_object(
 'expectedVersion',0,'rights',jsonb_build_array('customers.view','customers.add','products.price.edit'),
 'modules',jsonb_build_object('customers',true,'products',false,'hr',false,'sales',false,'reports',false)));
DO $$ BEGIN
  ASSERT public.erp_has_right('audit.view'), 'Active superadmin audit right missing';
  BEGIN
    UPDATE public.users SET role = 'superadmin' WHERE id = 'f0100000-0000-4000-8000-000000000004';
    RAISE EXCEPTION 'Direct role escalation succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.user_rights (user_id,right_code) VALUES ('f0100000-0000-4000-8000-000000000004','sales.add');
    RAISE EXCEPTION 'Direct rights assignment succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000004','{"expectedVersion":0,"account_status":"blocked"}');
    RAISE EXCEPTION 'Stale edit succeeded';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;

SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000004',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
DO $$ BEGIN
  ASSERT public.erp_has_right('customers.add'), 'Explicit action + module must allow access';
  ASSERT NOT public.erp_has_right('customers.delete'), 'Unassigned action allowed';
  ASSERT NOT public.erp_has_right('products.price.edit'), 'Disabled module allowed an explicit legacy right';
  ASSERT NOT public.erp_has_right('customers.restore'), 'Ordinary restore bypass';
  ASSERT NOT public.erp_has_right('users.manage'), 'Ordinary management bypass';
END $$;

-- HR rights operate on the employee master, never login/account fields.
SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000013',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000013","role":"authenticated"}',true);
DO $$ DECLARE v_target uuid; v_field record; BEGIN
  ASSERT public.erp_has_right('employees.edit') AND public.erp_has_right('employees.add'), 'HR fixture lacks effective rights';
  PERFORM public.save_employee_profile(NULL,'{"empno":"ACCESS-HR","firstname":"Employee","lastname":"Fixture","gender":"F","birthdate":"1980-01-01","hiredate":"2000-01-01"}');
  PERFORM public.save_employee_profile('ACCESS-HR','{"empno":"ACCESS-HR","firstname":"Employee","lastname":"Edited","gender":"F","birthdate":"1980-01-01","hiredate":"2000-01-01"}');
  PERFORM public.change_employee_employment('ACCESS-HR','separate',CURRENT_DATE);
  PERFORM public.change_employee_employment('ACCESS-HR','reinstate',NULL);
  FOREACH v_target IN ARRAY ARRAY['f0100000-0000-4000-8000-000000000004'::uuid,'f0100000-0000-4000-8000-000000000005'::uuid,'f0100000-0000-4000-8000-000000000014'::uuid] LOOP
    FOR v_field IN SELECT * FROM (VALUES
      ('separation_date','NULL'),('separation_date','CURRENT_DATE'),('empno',quote_literal('ACCESS-HR')),
      ('name',quote_literal('HR changed login')),('email',quote_literal('hr-login@example.test')),
      ('service_date','CURRENT_DATE'),('is_deleted','true'),('account_status',quote_literal('active')),
      ('password_setup_required','false')
    ) AS fields(column_name,expression) LOOP
      BEGIN
        EXECUTE format('UPDATE public.users SET %I = %s WHERE id = %L',v_field.column_name,v_field.expression,v_target);
        RAISE EXCEPTION 'HR editor directly updated account field % on %',v_field.column_name,v_target;
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END LOOP;
  END LOOP;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT lastname = 'Edited' AND sepdate IS NULL FROM public.employee WHERE empno = 'ACCESS-HR'), 'HR RPC master edit/reinstatement failed';
  ASSERT (SELECT name = 'Staff' AND empno IS NULL AND separation_date IS NULL AND access_version = 1
    FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000004'), 'HR writes changed the active account';
  ASSERT (SELECT account_status = 'pending' AND password_setup_required AND approved_at IS NULL AND access_version = 0
    FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000005'), 'HR writes bypassed approval/setup';
  -- Owner execution with HR claims models the legacy SECURITY DEFINER bypass of
  -- ACL/RLS. The identity trigger must independently reject these writes too.
  BEGIN
    UPDATE public.users SET separation_date = NULL WHERE id = 'f0100000-0000-4000-8000-000000000014';
    RAISE EXCEPTION 'Legacy definer path let HR clear a login separation gate';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.users SET empno = 'ACCESS-HR' WHERE id = 'f0100000-0000-4000-8000-000000000004';
    RAISE EXCEPTION 'Legacy definer path let HR relink a login';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT (SELECT separation_date = CURRENT_DATE - 1 AND access_version = 0
    FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000014'), 'HR reactivated a separated login';
END $$;
SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000015',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000015","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT public.erp_has_right('employees.edit'), 'Setup-required HR account bypassed the setup gate';
  BEGIN
    PERFORM public.change_employee_employment('ACCESS-HR','separate',CURRENT_DATE);
    RAISE EXCEPTION 'Setup-required HR account changed employment';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT public.erp_update_user('f0100000-0000-4000-8000-000000000013','{"expectedVersion":0,"account_status":"blocked"}');
SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000013',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000013","role":"authenticated"}',true);
DO $$ BEGIN
  ASSERT NOT public.erp_has_right('employees.edit'), 'Blocked HR account bypassed the active gate';
  BEGIN
    PERFORM public.change_employee_employment('ACCESS-HR','separate',CURRENT_DATE);
    RAISE EXCEPTION 'Blocked HR account changed employment';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT public.erp_update_user('f0100000-0000-4000-8000-000000000013','{"expectedVersion":1,"account_status":"active"}');
DO $$ DECLARE v_case record; BEGIN
  FOR v_case IN SELECT * FROM (VALUES
    ('f0100000-0000-4000-8000-000000000009'::uuid,'e'),('f0100000-0000-4000-8000-000000000010'::uuid,'b'),
    ('f0100000-0000-4000-8000-000000000011'::uuid,'c'),('f0100000-0000-4000-8000-000000000012'::uuid,'d')
  ) AS cases(user_id,hash_char) LOOP
    PERFORM public.erp_update_user(v_case.user_id,'{"expectedVersion":0,"approved":true}');
    PERFORM public.erp_reserve_password_setup(v_case.user_id,repeat(v_case.hash_char,64),
      (SELECT email FROM public.users WHERE id=v_case.user_id),(SELECT access_version FROM public.users WHERE id=v_case.user_id));
    PERFORM public.erp_publish_password_setup(v_case.user_id,repeat(v_case.hash_char,64));
  END LOOP;
END $$;
-- Keep this actor authorized while making only the target version stale.
SELECT public.erp_prepare_email_change('f0100000-0000-4000-8000-000000000011','access-confirm-version-new@example.test',1);
SELECT public.erp_update_user('f0100000-0000-4000-8000-000000000011','{"expectedVersion":1,"name":"Version changed"}');

SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000003',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.users WHERE role = 'superadmin'), 'Admin can read superadmin profiles';
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000004','{"expectedVersion":1,"role":"admin"}');
    RAISE EXCEPTION 'Admin promoted a user';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000002','{"expectedVersion":0,"account_status":"blocked"}');
    RAISE EXCEPTION 'Admin changed a superadmin';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000005','{"expectedVersion":0,"account_status":"active"}');
    RAISE EXCEPTION 'Admin activated a pending registration';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000005','{"expectedVersion":0,"approved":true}');
    RAISE EXCEPTION 'Admin approved a pending registration';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT (SELECT account_status = 'pending' AND approved_at IS NULL AND password_setup_required AND access_version = 0
    FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000005'), 'Denied Admin activation/approval changed registration';
  PERFORM public.erp_prepare_email_change('f0100000-0000-4000-8000-000000000004','access-missing@example.test',1);
  PERFORM public.erp_prepare_email_change('f0100000-0000-4000-8000-000000000006','access-mismatch-new@example.test',0);
  PERFORM public.erp_prepare_email_change('f0100000-0000-4000-8000-000000000007','access-stale-new@example.test',0);
  PERFORM public.erp_prepare_email_change('f0100000-0000-4000-8000-000000000009','access-authorized@example.test',1);
  PERFORM public.erp_prepare_email_change('f0100000-0000-4000-8000-000000000010','access-confirm-demoted-new@example.test',1);
  PERFORM public.erp_prepare_email_change('f0100000-0000-4000-8000-000000000012','access-confirm-live-new@example.test',1);
END $$;
RESET ROLE;

-- Preserve both supported Auth paths: an unqueued user-confirmed change and
-- an active administrator's exact, current intent.
-- Published GoTrue source: supabase/auth 825170ff1a020491467a94d1d7d22f62080b3f6d,
-- models/user.go ConfirmEmailChange and api/admin.go adminUserUpdate/SetEmail.
-- This fixture models their auth.users writes, not HTTP/token verification.
UPDATE auth.users SET email_change = 'access-user-confirmed@example.test', email_change_token_new = 'new-token', email_change_confirm_status = 1
  WHERE id = 'f0100000-0000-4000-8000-000000000008';
UPDATE auth.users SET email = 'access-user-confirmed@example.test', email_change = '', email_change_token_current = '', email_change_token_new = '', email_change_confirm_status = 0
  WHERE id = 'f0100000-0000-4000-8000-000000000008';
UPDATE auth.users SET email_confirmed_at = now() WHERE id = 'f0100000-0000-4000-8000-000000000009';
UPDATE auth.users SET email = 'access-authorized@example.test' WHERE id = 'f0100000-0000-4000-8000-000000000009';
-- The relevant projection of GoTrue's later ClearAllPendingTokens write does
-- not include email, so it must not create a second email event/version bump.
UPDATE auth.users SET email_change = '', email_change_token_current = '', email_change_token_new = '', email_change_confirm_status = 0
  WHERE id = 'f0100000-0000-4000-8000-000000000009';
-- Even an exact, live, authorized intent must not steal a self-service audit.
UPDATE auth.users SET email_change = 'access-confirm-live-new@example.test', email_change_token_new = 'new-token', email_change_confirm_status = 1
  WHERE id = 'f0100000-0000-4000-8000-000000000012';
UPDATE auth.users SET email = 'access-confirm-live-new@example.test', email_change = '', email_change_token_current = '', email_change_token_new = '', email_change_confirm_status = 0
  WHERE id = 'f0100000-0000-4000-8000-000000000012';
DO $$ BEGIN
  ASSERT (SELECT email = 'access-user-confirmed@example.test' FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000008'), 'Confirmed self-service email change was rejected';
  ASSERT (SELECT email = 'access-authorized@example.test' FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000009'), 'Current administrator email intent was rejected';
  ASSERT (SELECT count(*) = 1 AND bool_and(actor_id = 'f0100000-0000-4000-8000-000000000008') FROM public.audit_log
    WHERE entity_type = 'user' AND entity_id = 'f0100000-0000-4000-8000-000000000008' AND action = 'update'
      AND details->'after'->>'email' = 'access-user-confirmed@example.test'), 'Unqueued confirmation lost its self-service audit attribution';
  ASSERT (SELECT count(*) = 1 AND bool_and(actor_id = 'f0100000-0000-4000-8000-000000000003') FROM public.audit_log
    WHERE entity_type = 'user' AND entity_id = 'f0100000-0000-4000-8000-000000000009' AND action = 'update'
      AND details->'after'->>'email' = 'access-authorized@example.test'), 'Validated administrator intent lost its audit attribution';
  ASSERT (SELECT count(*) = 1 AND bool_and(actor_id = 'f0100000-0000-4000-8000-000000000012') FROM public.audit_log
    WHERE entity_type = 'user' AND entity_id = 'f0100000-0000-4000-8000-000000000012' AND action = 'update'
      AND details->'after'->>'email' = 'access-confirm-live-new@example.test'), 'Live matching intent stole self-service audit attribution';
  ASSERT (SELECT count(*) = 2 AND bool_and(access_version = 2 AND account_status = 'pending' AND password_setup_required)
    FROM public.users WHERE id IN ('f0100000-0000-4000-8000-000000000009','f0100000-0000-4000-8000-000000000012')), 'Email changes advanced approval versions incorrectly or bypassed setup';
END $$;

-- Simulate a missing, mismatched or expired row after preparation, then revoke
-- its actor's admin role before GoTrue applies each queued email update.
DELETE FROM public.user_email_changes WHERE user_id = 'f0100000-0000-4000-8000-000000000004';
UPDATE public.user_email_changes SET email = 'access-mismatch-stored@example.test' WHERE user_id = 'f0100000-0000-4000-8000-000000000006';
UPDATE public.user_email_changes SET expires_at = now() - interval '1 second' WHERE user_id = 'f0100000-0000-4000-8000-000000000007';
SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
SELECT public.erp_update_user('f0100000-0000-4000-8000-000000000003','{"expectedVersion":0,"role":"user"}');
RESET ROLE;
DO $$ DECLARE v_case record; BEGIN
  FOR v_case IN SELECT * FROM (VALUES
    ('f0100000-0000-4000-8000-000000000004'::uuid,'access-missing@example.test'),
    ('f0100000-0000-4000-8000-000000000006'::uuid,'access-mismatch-new@example.test'),
    ('f0100000-0000-4000-8000-000000000007'::uuid,'access-stale-new@example.test'),
    ('f0100000-0000-4000-8000-000000000010'::uuid,'access-confirm-demoted-new@example.test'),
    ('f0100000-0000-4000-8000-000000000011'::uuid,'access-confirm-version-new@example.test')
  ) AS cases(user_id,email) LOOP
    -- GoTrue AdminUserUpdate confirms before changing email; this column-only
    -- update does not fire the email trigger itself.
    UPDATE auth.users SET email_confirmed_at = now() WHERE id = v_case.user_id;
    BEGIN
      UPDATE auth.users SET email = v_case.email WHERE id = v_case.user_id;
      RAISE EXCEPTION 'Email update proceeded with % intent after actor demotion', v_case.email;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    ASSERT (SELECT email <> v_case.email FROM auth.users WHERE id = v_case.user_id), 'Denied email update changed Auth';
    ASSERT (SELECT email <> v_case.email FROM public.users WHERE id = v_case.user_id), 'Denied Auth update changed the ERP email';
  END LOOP;
END $$;

-- The same live matching rows cannot misattribute a confirmed user change,
-- whether the actor was demoted or only the target version changed.
DO $$ DECLARE v_case record; BEGIN
  FOR v_case IN SELECT * FROM (VALUES
    ('f0100000-0000-4000-8000-000000000010'::uuid,'access-confirm-demoted-new@example.test',2),
    ('f0100000-0000-4000-8000-000000000011'::uuid,'access-confirm-version-new@example.test',3)
  ) AS cases(user_id,email,expected_version) LOOP
    ASSERT EXISTS (SELECT 1 FROM public.user_email_changes WHERE user_id = v_case.user_id AND email = v_case.email AND expires_at > now()), 'Matching intent was not retained after denied admin email update';
    UPDATE auth.users SET email_change = v_case.email, email_change_token_new = 'new-token', email_change_confirm_status = 1 WHERE id = v_case.user_id;
    UPDATE auth.users SET email = v_case.email, email_change = '', email_change_token_current = '', email_change_token_new = '', email_change_confirm_status = 0 WHERE id = v_case.user_id;
    ASSERT (SELECT email = v_case.email AND access_version = v_case.expected_version FROM public.users WHERE id = v_case.user_id), 'Confirmed user email did not advance exactly once';
    ASSERT (SELECT count(*) = 1 AND bool_and(actor_id = v_case.user_id) FROM public.audit_log
      WHERE entity_type = 'user' AND entity_id = v_case.user_id::text AND action = 'update'
        AND details->'after'->>'email' = v_case.email), 'Invalid administrator intent stole self-service audit attribution';
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_password_setup WHERE user_id IN
    ('f0100000-0000-4000-8000-000000000009','f0100000-0000-4000-8000-000000000010','f0100000-0000-4000-8000-000000000011','f0100000-0000-4000-8000-000000000012')), 'Email change retained a setup token for the old mailbox';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_email_changes WHERE user_id IN
    ('f0100000-0000-4000-8000-000000000009','f0100000-0000-4000-8000-000000000010','f0100000-0000-4000-8000-000000000011','f0100000-0000-4000-8000-000000000012')), 'Email change retained a queued intent';
END $$;
SET LOCAL ROLE authenticated;
DO $$ DECLARE v_case record; BEGIN
  FOR v_case IN SELECT * FROM (VALUES
    ('f0100000-0000-4000-8000-000000000009'::uuid,'e'),('f0100000-0000-4000-8000-000000000010'::uuid,'b'),
    ('f0100000-0000-4000-8000-000000000011'::uuid,'c'),('f0100000-0000-4000-8000-000000000012'::uuid,'d')
  ) AS cases(user_id,hash_char) LOOP
    PERFORM set_config('request.jwt.claim.sub',v_case.user_id::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_case.user_id,'role','authenticated')::text,true);
    BEGIN
      PERFORM public.erp_complete_password_setup(repeat(v_case.hash_char,64));
      RAISE EXCEPTION 'Old mailbox setup token activated the changed identity';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
SELECT public.erp_update_user('f0100000-0000-4000-8000-000000000005','{"expectedVersion":0,"approved":true}');
DO $$ BEGIN
  ASSERT (SELECT account_status = 'pending' AND approved_at IS NOT NULL AND password_setup_required AND access_version = 1
    FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000005'), 'Superadmin approval must leave registration pending setup';
END $$;
SELECT public.erp_reserve_password_setup(id,repeat('a',64),email,access_version)
  FROM public.users WHERE id='f0100000-0000-4000-8000-000000000005';
SELECT public.erp_publish_password_setup('f0100000-0000-4000-8000-000000000005',repeat('a',64));

SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000005',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000005","role":"authenticated"}',true);
DO $$ BEGIN
  -- A fresh link has no installed-password progress.
  ASSERT public.erp_check_password_setup(repeat('a',64)) = '{"valid":true,"passwordChanged":false}'::jsonb, 'Fresh setup link state is incorrect';
  BEGIN
    PERFORM public.erp_complete_password_setup(repeat('a',64));
    RAISE EXCEPTION 'Setup completed without an Auth password change';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
-- Synthetic provider-side hash change exercises the real Auth trigger; it is
-- not a usable password hash or a GoTrue sign-in test.
UPDATE auth.users SET encrypted_password = 'synthetic-test-password-hash'
  WHERE id = 'f0100000-0000-4000-8000-000000000005';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.erp_check_password_setup(repeat('a',64)) = '{"valid":true,"passwordChanged":true}'::jsonb, 'Auth password change did not advance setup';
  ASSERT public.erp_complete_password_setup(repeat('a',64))->>'account_status' = 'active', 'Setup did not activate the approved account';
  ASSERT (SELECT account_status = 'active' AND NOT password_setup_required AND access_version = 2
    FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000005'), 'Setup completion must advance approval version once';
  BEGIN
    PERFORM public.erp_complete_password_setup(repeat('a',64));
    RAISE EXCEPTION 'One-time setup token was reused';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT approved_by = 'f0100000-0000-4000-8000-000000000001' AND password_setup_completed_at IS NOT NULL AND access_version = 2
    FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000005'), 'Completed setup lost approval or replay changed version';
  ASSERT (SELECT used_at IS NOT NULL AND used_by = user_id AND password_changed_at >= issued_at
    FROM public.user_password_setup WHERE user_id = 'f0100000-0000-4000-8000-000000000005'), 'Setup token consumption was not recorded';
END $$;

SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000001','{"expectedVersion":0,"role":"user"}');
    RAISE EXCEPTION 'Self demotion succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- Schedule owner A to leave; B must remain as a non-expiring active owner.
UPDATE public.users SET separation_date = CURRENT_DATE + 10 WHERE id = 'f0100000-0000-4000-8000-000000000001';
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000002','{"expectedVersion":0,"account_status":"blocked"}');
    RAISE EXCEPTION 'Last permanent active superadmin was lost';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
UPDATE public.users SET separation_date = NULL WHERE id = 'f0100000-0000-4000-8000-000000000001';
SELECT public.erp_update_user('f0100000-0000-4000-8000-000000000002','{"expectedVersion":0,"account_status":"blocked"}');

SELECT set_config('request.jwt.claim.sub','f0100000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"f0100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $$ BEGIN
  ASSERT NOT public.erp_has_right('users.manage'), 'Blocked superadmin bypass';
  ASSERT NOT public.erp_has_right('customers.view'), 'Blocked superadmin module bypass';
  BEGIN
    PERFORM public.erp_update_user('f0100000-0000-4000-8000-000000000005','{"expectedVersion":2,"account_status":"blocked"}');
    RAISE EXCEPTION 'Blocked owner mutated another account';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

RESET ROLE;
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.audit_log WHERE actor_id = 'f0100000-0000-4000-8000-000000000001' AND action = 'access_update' AND entity_id = 'f0100000-0000-4000-8000-000000000004'), 'Access change was not audited';
  ASSERT (SELECT access_version = 1 FROM public.users WHERE id = 'f0100000-0000-4000-8000-000000000004'), 'Failed operations changed account version';
END $$;
ROLLBACK;
