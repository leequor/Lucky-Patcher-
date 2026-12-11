-- ISOLATED LOCAL DATABASE ONLY, with the complete ERP migration chain applied.
-- psql -X -w -h 127.0.0.1 -p <disposable-port> -d <disposable-db> -v ON_ERROR_STOP=1 -c "SET erp.test_runtime='local-native-profile-rls'" -f tests/hr-profile-read-isolation.sql
-- Synthetic Auth, account, employee and audit rows all roll back. No mail/login.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';
SET LOCAL plpgsql.check_asserts = on;
DO $$ BEGIN
  ASSERT coalesce(current_setting('erp.test_runtime',true),'') IN ('local-native-profile-rls','in-memory-pglite'),
    'Run only in an explicitly marked disposable local database';
END $$;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  ('f0300000-0000-4000-8000-000000000001','rls-owner@example.invalid','{"name":"RLS owner"}'),
  ('f0300000-0000-4000-8000-000000000002','rls-admin@example.invalid','{"name":"RLS admin"}'),
  ('f0300000-0000-4000-8000-000000000003','rls-hr@example.invalid','{"name":"RLS HR reader"}'),
  ('f0300000-0000-4000-8000-000000000004','rls-other@example.invalid','{"name":"RLS other"}'),
  ('f0300000-0000-4000-8000-000000000005','rls-separated@example.invalid','{"name":"RLS separated"}'),
  ('f0300000-0000-4000-8000-000000000006','rls-pending@example.invalid','{"name":"RLS pending"}'),
  ('f0300000-0000-4000-8000-000000000007','rls-blocked@example.invalid','{"name":"RLS blocked admin"}'),
  ('f0300000-0000-4000-8000-000000000008','rls-other-owner@example.invalid','{"name":"RLS other owner"}');

-- Owner-only setup in this rolled-back fixture, never an application path.
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET
  role = CASE right(id::text,1) WHEN '1' THEN 'superadmin' WHEN '8' THEN 'superadmin' WHEN '2' THEN 'admin' WHEN '7' THEN 'admin' ELSE 'user' END,
  account_status = CASE right(id::text,1) WHEN '5' THEN 'separated' WHEN '7' THEN 'blocked' ELSE 'active' END,
  approved_at = now(), password_setup_required = false, password_setup_completed_at = now(),
  separation_date = CASE WHEN right(id::text,1) = '5' THEN CURRENT_DATE - 1 END
WHERE id::text LIKE 'f0300000-%' AND right(id::text,1) <> '6';
SELECT set_config('request.jwt.claim.sub','f0300000-0000-4000-8000-000000000001',true);
DO $$ DECLARE u record; BEGIN
  PERFORM public.save_hr_department(NULL,jsonb_build_object('code','RLSD','name','RLS department'));
  PERFORM public.save_hr_job(NULL,jsonb_build_object('code','RLSJ','title','RLS job'));
  FOR u IN SELECT id,right(id::text,1) AS suffix FROM public.users WHERE id::text LIKE 'f0300000-%' LOOP
    PERFORM public.save_employee_profile(NULL,jsonb_build_object('empno','RLS-'||u.suffix,
      'firstname','Employee','lastname',u.suffix,'gender','O','birthdate','1980-01-01','hiredate','2000-01-01'));
    UPDATE public.users SET empno = 'RLS-'||u.suffix WHERE id = u.id;
  END LOOP;
  PERFORM public.save_employee_profile(NULL,jsonb_build_object('empno','RLS-MASTER',
    'firstname','Standalone','lastname','Employee','gender','O','birthdate','1980-01-01','hiredate','2000-01-01'));
  PERFORM public.save_employee_history('RLS-4',NULL,jsonb_build_object('effectiveDate','2000-01-01',
    'jobCode','RLSJ','departmentCode','RLSD','action','initial','salary','25.00'));
END $$;
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
INSERT INTO public.user_rights(user_id,right_code) VALUES ('f0300000-0000-4000-8000-000000000003','employees.view');
UPDATE public.user_modules SET enabled = true WHERE user_id = 'f0300000-0000-4000-8000-000000000003' AND module_code = 'hr';

SELECT set_config('request.jwt.claim.sub','f0300000-0000-4000-8000-000000000003',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE surface text; n integer; row_data jsonb; BEGIN
  ASSERT current_user = 'authenticated', 'RLS must run as the PostgREST application role';
  ASSERT public.erp_has_right('employees.view') AND public.erp_has_right('hr.view'), 'HR alias/module fixture is not authorized';
  ASSERT NOT public.erp_has_right('users.manage'), 'HR fixture must have no account-management access';
  FOREACH surface IN ARRAY ARRAY['users','erp_user_accounts','employee_active'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE id <> auth.uid()',surface) INTO n;
    ASSERT n = 0, surface||' exposes another account to employees.view';
    EXECUTE format('SELECT count(*) FROM public.%I WHERE id = auth.uid() AND email = %L',surface,'rls-hr@example.invalid') INTO n;
    ASSERT n = 1, surface||' hides the signed-in account';
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM public.employee_current_job WHERE employee_id <> auth.uid()),
    'employee_current_job exposes another account to employees.view';
  ASSERT (SELECT email FROM public.employee_current_job WHERE employee_id = auth.uid()) = 'rls-hr@example.invalid',
    'employee_current_job hides the signed-in account';
  ASSERT (SELECT count(*) FROM public.erp_employee_active WHERE empno LIKE 'RLS-%') = 9,
    'Account isolation must preserve the employee-only HR selector';
  SELECT to_jsonb(e) INTO row_data FROM public.erp_employee_current_job e WHERE empno = 'RLS-4';
  ASSERT row_data->>'jobcode' = 'RLSJ' AND row_data->>'deptname' = 'RLS department',
    'Account isolation breaks another employee master/current-job join';
  ASSERT NOT row_data ?| ARRAY['email','role','account_status','access_version','approved_at','password_setup_required','salary'],
    'The employee-only current-job projection exposes account metadata or salary';
  SELECT to_jsonb(a) INTO row_data FROM public.erp_employee_current_assignment('f0300000-0000-4000-8000-000000000004') a;
  ASSERT row_data->>'jobcode' = 'RLSJ', 'The explicit legacy UUID-to-employee join must still work';
  row_data := public.erp_list_employees('RLS-','active',1,20);
  ASSERT (row_data->>'total')::integer = 9, 'Account isolation hides linked or standalone HR employee records';
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(row_data->'employees') e WHERE
    e ?| ARRAY['email','role','account_status','access_version','approved_at','password_setup_required','salary'] OR e->'current_job' ? 'salary'),
    'The HR projection exposes account metadata';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_rights WHERE user_id <> auth.uid()), 'HR leaks another account right';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_modules WHERE user_id <> auth.uid()), 'HR leaks another account module';
  BEGIN
    PERFORM public.erp_list_employee_history('RLS-4','active');
    RAISE EXCEPTION 'Employee view must not grant the separate salary/history right';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- The separate history grant preserves authorized joins to another account's
-- linked employee, without making that account itself readable.
RESET ROLE;
INSERT INTO public.user_rights(user_id,right_code) VALUES ('f0300000-0000-4000-8000-000000000003','employees.history.view');
SET LOCAL ROLE authenticated;
DO $$ DECLARE row_data jsonb; BEGIN
  row_data := public.erp_list_employee_history('f0300000-0000-4000-8000-000000000004','active');
  ASSERT jsonb_array_length(row_data->'history') = 1, 'Authorized history lost the explicit account/employee link';
  ASSERT (row_data->'history'->0->>'salary')::numeric = 25, 'The independent history grant must preserve salary access';
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(row_data->'history') h WHERE
    h ?| ARRAY['email','role','account_status','access_version','approved_at','password_setup_required']),
    'Authorized HR history exposes account metadata';
  ASSERT NOT EXISTS (SELECT 1 FROM public.erp_user_accounts WHERE id <> auth.uid()),
    'Adding history access must not expose linked accounts';
END $$;

-- Administrators retain account management, including pending/separated rows;
-- only the Superadmin may see another Superadmin account.
SELECT set_config('request.jwt.claim.sub','f0300000-0000-4000-8000-000000000002',true);
DO $$ DECLARE surface text; n integer; BEGIN
  ASSERT public.erp_has_right('users.manage') AND NOT public.erp_has_right('audit.view');
  FOREACH surface IN ARRAY ARRAY['users','erp_user_accounts','employee_active'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE id::text LIKE %L',surface,'f0300000-%') INTO n;
    ASSERT n = 6, surface||' changed Admin account visibility';
    EXECUTE format('SELECT count(*) FROM public.%I WHERE role = %L',surface,'superadmin') INTO n;
    ASSERT n = 0, surface||' exposes Superadmin accounts to an Admin';
  END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub','f0300000-0000-4000-8000-000000000001',true);
DO $$ DECLARE surface text; n integer; BEGIN
  ASSERT public.erp_has_right('users.manage') AND public.erp_has_right('audit.view');
  FOREACH surface IN ARRAY ARRAY['users','erp_user_accounts','employee_active'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE id::text LIKE %L',surface,'f0300000-%') INTO n;
    ASSERT n = 8, surface||' changed Superadmin account visibility';
  END LOOP;
END $$;

-- A user without HR rights, a separated user, a pending signup and a disabled
-- administrator still read their own status, without gaining accounts or HR.
DO $$ DECLARE actor uuid; surface text; n integer; BEGIN
  FOREACH actor IN ARRAY ARRAY['f0300000-0000-4000-8000-000000000004'::uuid,'f0300000-0000-4000-8000-000000000005'::uuid,
    'f0300000-0000-4000-8000-000000000006'::uuid,'f0300000-0000-4000-8000-000000000007'::uuid] LOOP
    PERFORM set_config('request.jwt.claim.sub',actor::text,true);
    ASSERT NOT public.erp_has_right('users.manage');
    FOREACH surface IN ARRAY ARRAY['users','erp_user_accounts'] LOOP
      EXECUTE format('SELECT count(*) FROM public.%I',surface) INTO n;
      ASSERT n = 1, surface||' leaks accounts to an inactive identity or hides its own status';
    END LOOP;
    ASSERT NOT EXISTS (SELECT 1 FROM public.erp_employee_active), 'An identity without HR rights can use the employee selector';
    BEGIN
      PERFORM public.erp_list_employees('RLS-','active',1,20);
      RAISE EXCEPTION 'An identity without HR rights can list employees';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
END $$;
RESET ROLE;
ROLLBACK;
