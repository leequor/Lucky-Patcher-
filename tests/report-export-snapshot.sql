-- DISPOSABLE LOCAL DATABASE ONLY; everything, including helpers, rolls back.
-- Apply migrations through 20261211142000_report_export_snapshot.sql first.
-- psql -X -v ON_ERROR_STOP=1 -v disposable_reports_db=1 \
--   -v actor_uuid=<existing-active-superadmin> -f tests/report-export-snapshot.sql
-- No payment fixtures, disabled guards, credentials or hosted writes.
\set ON_ERROR_STOP on
\if :{?disposable_reports_db}
\else
  \quit 1
\endif
\if :disposable_reports_db
\else
  \quit 1
\endif
\if :{?actor_uuid}
\else
  \quit 1
\endif

BEGIN;
SET LOCAL plpgsql.check_asserts = on;
DO $$ BEGIN
  IF (current_database() !~ '^erp_report_test(_[a-z0-9]+)?$'
      AND coalesce(current_setting('erp.test_runtime',true),'') <> 'in-memory-pglite')
      OR (inet_server_addr() IS NOT NULL AND inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet)) THEN
    RAISE EXCEPTION 'Use only a local disposable report-test database.';
  END IF;
  ASSERT NOT EXISTS (SELECT 1 FROM public.product)
    AND NOT EXISTS (SELECT 1 FROM public.employee)
    AND NOT EXISTS (SELECT 1 FROM public.sale), 'Start with empty disposable business masters.';
END $$;
SELECT set_config('request.jwt.claim.sub', :'actor_uuid', true),
  set_config('request.jwt.claim.role', 'authenticated', true),
  set_config('request.jwt.claims', jsonb_build_object('sub', :'actor_uuid', 'role', 'authenticated')::text, true);
DO $$ BEGIN
  ASSERT public.erp_has_right('audit.view'), 'Supply an active superadmin for fixture attribution.';
  ASSERT (SELECT provolatile = 's' AND prosecdef AND proconfig @> ARRAY['search_path=""']
    FROM pg_proc WHERE oid = 'public.erp_report_export(text,date,date,integer,text)'::regprocedure),
    'The entire export must be STABLE, SECURITY DEFINER and search-path locked.';
  ASSERT NOT has_function_privilege('anon','public.erp_report_export(text,date,date,integer,text)','EXECUTE');
END $$;

CREATE TEMP TABLE export_actors (
  label text PRIMARY KEY, user_id uuid NOT NULL DEFAULT gen_random_uuid(),
  rights text[] NOT NULL DEFAULT '{}', modules text[] NOT NULL DEFAULT '{reports}',
  status text NOT NULL DEFAULT 'active', report_id text
);
INSERT INTO export_actors(label,user_id) VALUES('bootstrap', :'actor_uuid');
INSERT INTO export_actors(label,report_id,rights)
SELECT id,id,ARRAY['reports.view',right_code] FROM (VALUES
  ('top-customers','reports.topCustomers'),('products','reports.productMaster'),
  ('top-products','reports.topProducts'),('employees-active','reports.activeEmployees'),
  ('employees-all','reports.allEmployees'),('employee-history','reports.empJobHistory'),
  ('top-sales','reports.topSales')
) AS reports(id,right_code);
INSERT INTO export_actors(label,rights,modules,status) VALUES
  ('salary','{reports.view,reports.empJobHistory,employees.history.view}','{reports,hr}','active'),
  ('module-only','{reports.view}','{reports}','active'),
  ('specific-only','{reports.empJobHistory}','{reports}','active'),
  ('disabled','{reports.view,reports.empJobHistory}','{}','active'),
  ('blocked','{reports.view,reports.empJobHistory}','{reports}','blocked'),
  ('deleted','{reports.view,reports.empJobHistory}','{reports}','active'),
  ('revoked','{reports.view,reports.empJobHistory}','{reports}','active');
INSERT INTO auth.users(id,email,raw_user_meta_data)
SELECT user_id,'export-' || user_id || '@example.invalid',jsonb_build_object('name','Export ' || label)
FROM export_actors WHERE label <> 'bootstrap';
UPDATE public.users u SET role='user',account_status=a.status,
  approved_at=now(),approved_by=auth.uid(),password_setup_required=false,password_setup_completed_at=now(),
  is_deleted=(a.label='deleted')
FROM export_actors a WHERE u.id=a.user_id AND a.label <> 'bootstrap';
UPDATE public.user_modules m SET enabled=(m.module_code=ANY(a.modules))
FROM export_actors a WHERE m.user_id=a.user_id AND a.label <> 'bootstrap';
INSERT INTO public.user_rights(user_id,right_code)
SELECT a.user_id,r.code FROM export_actors a CROSS JOIN LATERAL unnest(a.rights) AS r(code)
WHERE a.label <> 'bootstrap';
UPDATE public.user_rights SET is_deleted=true,revoked_at=now()
WHERE user_id=(SELECT user_id FROM export_actors WHERE label='revoked') AND right_code='reports.empJobHistory';

CREATE FUNCTION pg_temp.export_actor(p_label text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE v_id uuid;
BEGIN
  IF p_label IS NOT NULL THEN SELECT user_id INTO STRICT v_id FROM pg_temp.export_actors WHERE label=p_label; END IF;
  PERFORM set_config('request.jwt.claim.sub',coalesce(v_id::text,''),true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_id,'role','authenticated')::text,true);
END $$;
CREATE FUNCTION pg_temp.export_expect_error(p_sql text,p_state text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE=p_state THEN RETURN; END IF;
    RAISE EXCEPTION 'Expected %, got %: %',p_state,SQLSTATE,SQLERRM;
  END;
  RAISE EXCEPTION 'Expected %, but query succeeded: %',p_state,p_sql;
END $$;
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $$;
GRANT SELECT ON export_actors TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.export_actor(text),pg_temp.export_expect_error(text,text) TO authenticated;

INSERT INTO public.product(prodcode,description,unit)
SELECT 'XSNAP' || lpad(i::text,3,'0'),'Snapshot product ' || i,'each' FROM generate_series(0,204) AS g(i);
INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate)
VALUES('ESX01','Snapshot','Independent','F','1990-01-01','2020-01-01');
INSERT INTO public.job(jobcode,jobtitle) VALUES('JSX1','Snapshot job');
INSERT INTO public.department(deptcode,deptname) VALUES('DSX1','Snapshot department');
INSERT INTO public.jobhistory(empno,jobcode,deptcode,effdate,action,salary)
SELECT 'ESX01','JSX1','DSX1',DATE '2020-01-01'+i,'salary',1234.50 FROM generate_series(0,101) AS g(i);

SET LOCAL ROLE authenticated;
DO $$
DECLARE a record; b record; r jsonb; page jsonb; report text; label text;
BEGIN
  FOR a IN SELECT * FROM pg_temp.export_actors WHERE report_id IS NOT NULL LOOP
    PERFORM pg_temp.export_actor(a.label);
    ASSERT current_user='authenticated';
    ASSERT NOT public.erp_has_right('products.view') AND NOT public.erp_has_right('employees.history.view');
    r := public.erp_report_export(a.report_id,p_employee_id=>'ESX01');
    ASSERT jsonb_array_length(r->'rows')=(r->>'total')::integer;
    page := public.erp_report_data(a.report_id,p_employee_id=>'ESX01');
    ASSERT (r-'rows')=(page-'rows'), 'Export changed dates, salary flags, totals or employee context.';
    IF a.report_id='products' THEN
      ASSERT (r->>'total')::integer=205 AND r->'rows'->204->>'code'='XSNAP204';
      ASSERT r->'rows'->100->>'code'='XSNAP100';
    ELSIF a.report_id='employee-history' THEN
      ASSERT (r->>'total')::integer=102;
      ASSERT r->'employee' @> '{"id":"ESX01","name":"Snapshot Independent"}'::jsonb;
      ASSERT NOT (r->>'salaryVisible')::boolean;
      ASSERT NOT jsonb_path_exists(r,'$.rows[*].salary');
      ASSERT r->'rows'->101->>'effectiveDate'='2020-01-01';
    END IF;
    FOR b IN SELECT report_id FROM pg_temp.export_actors WHERE report_id IS NOT NULL AND report_id<>a.report_id LOOP
      PERFORM pg_temp.export_expect_error(format('SELECT public.erp_report_export(%L,p_employee_id=>''ESX01'')',b.report_id),'42501');
    END LOOP;
    FOREACH report IN ARRAY ARRAY['balances-transactions','balances-customers'] LOOP
      IF a.report_id='top-sales' THEN
        ASSERT public.erp_report_export(report)->'rows'='[]'::jsonb;
      ELSE
        PERFORM pg_temp.export_expect_error(format('SELECT public.erp_report_export(%L)',report),'42501');
      END IF;
    END LOOP;
  END LOOP;
  FOREACH label IN ARRAY ARRAY['module-only','specific-only','disabled','blocked','deleted','revoked'] LOOP
    PERFORM pg_temp.export_actor(label);
    PERFORM pg_temp.export_expect_error('SELECT public.erp_report_export(''employee-history'',p_employee_id=>''ESX01'')','42501');
  END LOOP;
  PERFORM pg_temp.export_actor(NULL);
  PERFORM pg_temp.export_expect_error('SELECT public.erp_report_export(''products'')','42501');
  PERFORM pg_temp.export_actor('salary');
  r := public.erp_report_export('employee-history',p_employee_id=>'ESX01');
  ASSERT (r->>'salaryVisible')::boolean AND jsonb_array_length(r->'rows')=102;
  ASSERT jsonb_array_length(jsonb_path_query_array(r,'$.rows[*].salary'))=102;
  ASSERT r->'rows'->101->>'salary'='1234.50';
  PERFORM pg_temp.export_expect_error('SELECT public.erp_report_export(''employee-history'',p_employee_id=>''ESX99'')','22023');
  PERFORM pg_temp.export_expect_error('SELECT public.erp_report_export(''employee-history'')','22023');
  PERFORM pg_temp.export_actor('products');
  PERFORM pg_temp.export_expect_error('SELECT public.erp_report_export(''products'',p_top_n=>101)','22023');
  PERFORM pg_temp.export_expect_error('SELECT public.erp_report_export(''products'',DATE ''2026-02-01'',DATE ''2026-01-01'')','22023');
END $$;
RESET ROLE;
SELECT pg_temp.export_actor('bootstrap');

-- Reproduce the old separate-statement algorithm with REAL projection calls:
-- the total stays 205 and IDs stay unique, yet offset 100 loses XSNAP100.
CREATE FUNCTION pg_temp.shift_export_products() RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER AS $$
BEGIN
  UPDATE public.product SET is_deleted=true WHERE prodcode='XSNAP000';
  INSERT INTO public.product(prodcode,description,unit) VALUES('XSNAP205','Appended product','each')
    ON CONFLICT(prodcode) DO UPDATE SET is_deleted=false;
  RETURN true;
END $$;
DO $$
DECLARE first_page jsonb; second_page jsonb; last_page jsonb; mixed jsonb;
BEGIN
  first_page := public.erp_report_data('products');
  PERFORM pg_temp.shift_export_products();
  second_page := public.erp_report_data('products',p_offset=>100);
  last_page := public.erp_report_data('products',p_offset=>200);
  ASSERT first_page->>'total'=second_page->>'total' AND second_page->>'total'=last_page->>'total';
  mixed := (first_page->'rows') || (second_page->'rows') || (last_page->'rows');
  ASSERT jsonb_array_length(mixed)=205;
  ASSERT (SELECT count(DISTINCT value->>'code') FROM jsonb_array_elements(mixed))=205;
  ASSERT NOT mixed @> '[{"code":"XSNAP100"}]'::jsonb AND mixed @> '[{"code":"XSNAP205"}]'::jsonb,
    'The fixture must demonstrate the load-bearing same-count mutation.';
END $$;
UPDATE public.product SET is_deleted=false WHERE prodcode='XSNAP000';
UPDATE public.product SET is_deleted=true WHERE prodcode='XSNAP205';

-- CASE forces a volatile writer BEFORE export evaluation in the SAME outer
-- statement. A STABLE export still sees that statement's pre-write snapshot;
-- a VOLATILE export would see the changed version through its inner SELECTs.
CREATE TEMP TABLE export_expected AS SELECT public.erp_report_export('products') AS result;
CREATE TEMP TABLE export_observed AS
SELECT CASE WHEN pg_temp.shift_export_products() THEN public.erp_report_export('products') END AS result;
DO $$
DECLARE expected jsonb; observed jsonb; latest jsonb;
BEGIN
  SELECT result INTO expected FROM pg_temp.export_expected;
  SELECT result INTO observed FROM pg_temp.export_observed;
  ASSERT observed->'rows'=expected->'rows' AND observed->>'total'=expected->>'total',
    'Export observed a mutation outside its statement snapshot.';
  ASSERT observed->'rows' @> '[{"code":"XSNAP100"}]'::jsonb AND NOT observed->'rows' @> '[{"code":"XSNAP205"}]'::jsonb;
  latest := public.erp_report_export('products');
  ASSERT latest->'rows' @> '[{"code":"XSNAP205"}]'::jsonb AND NOT latest->'rows' @> '[{"code":"XSNAP000"}]'::jsonb,
    'The mutation must be real and visible to the next statement.';
END $$;
ROLLBACK;
\echo 'PASS report export snapshot, mutation and permission checks; fixtures rolled back.'
