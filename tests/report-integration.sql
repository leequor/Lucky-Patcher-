-- DISPOSABLE LOCAL DATABASE ONLY. Source: docs/erp/report-sql-fixtures.md.
-- Not executed by the author. Requires PostgreSQL 15+, Supabase-compatible
-- auth.uid()/roles/signup trigger, and migrations through report_projections.
-- Connect as the database owner, supplying an EXISTING active superadmin UUID.
-- The database must be named erp_report_test (or erp_report_test_<suffix>), have
-- empty employee/customer/product/sale masters, and use a December 2026 clock
-- after December 1 (avoids a duplicate CURRENT_DATE price-history key).
-- Example, after the harness owner provisions/migrates that isolated database:
-- PowerShell (ERP_TEST_ACTOR_UUID is the pre-provisioned actor's UUID):
-- psql -X -h 127.0.0.1 -p 5432 -U postgres -d erp_report_test -v ON_ERROR_STOP=1 -v disposable_reports_db=1 -v "actor_uuid=$env:ERP_TEST_ACTOR_UUID" -f tests/report-integration.sql
-- No trigger/policy/constraint is disabled. Fixture Auth accounts, grants,
-- business rows, audits and temporary helpers all roll back, including on a
-- failed assertion when psql exits and disconnects. Sequence gaps may remain.
-- IMPORTANT: zero price is required. The portable baseline's original
-- pricehist_unitprice_check (> 0) must be reconciled by the migration owner;
-- adding a second >= 0 check alone does not remove it. This test must fail
-- rather than silently skip zero or weaken a production constraint.
-- Omitted proof: the 120-additional-customer/124-sale pagination stress case,
-- HTTP parsing/unavailable-RPC behavior, gateway JWT expiry/signatures,
-- concurrent requests, and hosted Supabase parity. Small-page checks below
-- do NOT establish the absence of an accidental top-10/100-row cutoff.
\set ON_ERROR_STOP on
\if :{?disposable_reports_db}
\else
  \echo 'Supply -v disposable_reports_db=1 for an isolated local test database.'
  \quit 1
\endif
\if :disposable_reports_db
\else
  \quit 1
\endif
\if :{?actor_uuid}
\else
  \echo 'Supply -v actor_uuid=<existing active superadmin UUID>.'
  \quit 1
\endif

BEGIN;
SET LOCAL plpgsql.check_asserts = on;
DO $$ BEGIN
  IF (current_database() !~ '^erp_report_test(_[a-z0-9]+)?$'
      AND coalesce(current_setting('erp.test_runtime',true),'') <> 'in-memory-pglite')
     OR (inet_server_addr() IS NOT NULL AND inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet)) THEN
    RAISE EXCEPTION 'Use only a local disposable erp_report_test database.';
  END IF;
  ASSERT CURRENT_DATE BETWEEN DATE '2026-12-02' AND DATE '2026-12-31',
    'Use the documented December 2026 source clock, or deliberately translate all fixture dates.';
  ASSERT NOT EXISTS (SELECT 1 FROM public.employee) AND NOT EXISTS (SELECT 1 FROM public.customer)
    AND NOT EXISTS (SELECT 1 FROM public.product) AND NOT EXISTS (SELECT 1 FROM public.sale),
    'Start with empty business masters; never delete shared data to satisfy this test.';
END $$;
SELECT set_config('request.jwt.claim.sub', :'actor_uuid', true),
  set_config('request.jwt.claim.role', 'authenticated', true),
  set_config('request.jwt.claims', jsonb_build_object('sub', :'actor_uuid', 'role', 'authenticated')::text, true);
DO $$ BEGIN
  ASSERT public.erp_has_right('audit.view'), 'An existing active superadmin must attribute fixture setup.';
END $$;

-- Setup uses the owner connection with a real actor. The ordinary-user tests
-- below run as authenticated; no SECURITY DEFINER test helper can mask denial.
CREATE TEMP TABLE report_actors (
  label text PRIMARY KEY, user_id uuid NOT NULL DEFAULT gen_random_uuid(),
  rights text[] NOT NULL DEFAULT '{}', modules text[] NOT NULL DEFAULT '{}',
  account_role text NOT NULL DEFAULT 'user', status text NOT NULL DEFAULT 'active',
  employee_no text, report_id text
);
INSERT INTO report_actors(label, user_id) VALUES ('bootstrap', :'actor_uuid');
INSERT INTO report_actors(label, report_id, rights, modules)
SELECT report_id, report_id, ARRAY['reports.view', right_code], ARRAY['reports']
FROM (VALUES
  ('top-customers', 'reports.topCustomers'), ('products', 'reports.productMaster'),
  ('top-products', 'reports.topProducts'), ('employees-active', 'reports.activeEmployees'),
  ('employees-all', 'reports.allEmployees'), ('employee-history', 'reports.empJobHistory'),
  ('top-sales', 'reports.topSales')
) AS reports(report_id, right_code);
INSERT INTO report_actors(label, rights, modules, account_role, status, employee_no) VALUES
  ('linked', '{}', '{}', 'user', 'active', 'E901'),
  ('blocked-linked', '{}', '{}', 'user', 'blocked', 'E901'),
  ('login-only', '{}', '{}', 'user', 'active', NULL),
  ('salary', '{reports.view,reports.empJobHistory,employees.history.view}', '{reports,hr}', 'user', 'active', NULL),
  ('admin', '{}', '{}', 'admin', 'active', NULL),
  ('inactive-admin', '{}', '{}', 'admin', 'blocked', NULL),
  ('module-only', '{reports.view}', '{reports}', 'user', 'active', NULL),
  ('specific-only', '{reports.empJobHistory}', '{reports}', 'user', 'active', NULL),
  ('neither', '{}', '{}', 'user', 'active', NULL),
  ('revoked', '{reports.view,reports.empJobHistory}', '{reports}', 'user', 'active', NULL),
  ('module-disabled', '{reports.view,reports.empJobHistory}', '{}', 'user', 'active', NULL),
  ('blocked', '{reports.view,reports.empJobHistory}', '{reports}', 'user', 'blocked', NULL),
  ('deleted', '{reports.view,reports.empJobHistory}', '{reports}', 'user', 'active', NULL),
  ('sales-only', '{sales.view}', '{sales}', 'user', 'active', NULL);

CREATE FUNCTION pg_temp.report_actor(p_label text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE v_id uuid;
BEGIN
  IF p_label IS NOT NULL THEN
    SELECT user_id INTO STRICT v_id FROM pg_temp.report_actors WHERE label = p_label;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_id::text, ''), true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_id, 'role', 'authenticated')::text, true);
END $$;
CREATE FUNCTION pg_temp.report_expect_error(p_sql text, p_state text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state THEN RETURN; END IF;
    RAISE EXCEPTION 'Expected SQLSTATE %, received %: %', p_state, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'Expected SQLSTATE %, but query succeeded: %', p_state, p_sql;
END $$;
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated', (SELECT nspname FROM pg_namespace WHERE oid = pg_my_temp_schema()));
END $$;
GRANT SELECT ON report_actors TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.report_actor(text), pg_temp.report_expect_error(text, text) TO authenticated;

INSERT INTO public.employee(empno, firstname, lastname, gender, birthdate, hiredate, sepdate) VALUES
  ('E901', 'Ada', 'Report', 'F', '1990-01-01', '2020-01-01', NULL),
  ('E902', 'Bea', 'Separated', 'F', '1991-01-01', '2020-01-01', '2026-10-31'),
  ('E903', 'Cal', 'Deleted', 'M', '1992-01-01', '2020-01-01', NULL),
  ('E904', 'Dee', 'Independent', 'F', '1993-01-01', '2021-01-01', NULL);
UPDATE public.employee SET is_deleted = true WHERE empno = 'E903';
INSERT INTO auth.users(id, email, raw_user_meta_data)
SELECT user_id, 'report-' || user_id || '@example.invalid',
  jsonb_build_object('name', 'Login ' || label, 'birth_date', '1994-01-01', 'service_date', '2025-01-01')
FROM report_actors WHERE label <> 'bootstrap';
-- Owner fixture setup, still subject to the live identity/audit triggers.
-- Login-only has profile dates but no employee; linked profile dates differ
-- from the master. public.users has no birth-date column in this contract.
UPDATE public.users AS u SET role = a.account_role, account_status = a.status,
  approved_at = now(), approved_by = auth.uid(), password_setup_required = false,
  password_setup_completed_at = now(), empno = a.employee_no,
  service_date = DATE '2025-01-01',
  separation_date = CASE WHEN a.label = 'login-only' THEN DATE '2026-10-31' ELSE NULL END,
  is_deleted = (a.label = 'deleted')
FROM report_actors AS a WHERE u.id = a.user_id AND a.label <> 'bootstrap';
UPDATE public.user_modules AS m SET enabled = (m.module_code = ANY(a.modules))
FROM report_actors AS a WHERE m.user_id = a.user_id AND a.label <> 'bootstrap';
INSERT INTO public.user_rights(user_id, right_code)
SELECT a.user_id, r.code FROM report_actors AS a CROSS JOIN LATERAL unnest(a.rights) AS r(code);
UPDATE public.user_rights SET is_deleted = true, revoked_at = now()
WHERE user_id = (SELECT user_id FROM report_actors WHERE label = 'revoked') AND right_code = 'reports.empJobHistory';

INSERT INTO public.job(jobcode, jobtitle) VALUES ('J901', 'Report job');
INSERT INTO public.department(deptcode, deptname) VALUES ('D901', 'Report department');
INSERT INTO public.jobhistory(empno, jobcode, deptcode, effdate, action, salary, is_deleted) VALUES
  ('E901', 'J901', 'D901', '2024-01-01', 'initial', 1000.00, false),
  ('E901', 'J901', 'D901', '2026-06-01', 'promotion', 1250.00, false),
  ('E901', 'J901', 'D901', '2027-01-01', 'transfer', 1500.00, false),
  ('E901', 'J901', 'D901', '2026-08-01', 'salary', 9999.00, true),
  ('E902', 'J901', 'D901', '2024-01-01', 'initial', 4321.00, false),
  ('E904', 'J901', 'D901', '2024-01-01', 'initial', 678.90, false);
INSERT INTO public.product(prodcode, description, unit) VALUES
  ('P901', 'Report original price', 'ea'), ('P902', 'Report second price', 'ea'),
  ('P903', 'Report zero price', 'ea'), ('P904', 'Report missing price', 'ea'),
  ('P905', 'Report deleted product', 'ea');
UPDATE public.product SET is_deleted = true WHERE prodcode = 'P905';
INSERT INTO public.pricehist(prodcode, effdate, unitprice) VALUES
  ('P901', '2026-10-01', 10.10), ('P901', '2026-12-01', 12.00),
  ('P901', CURRENT_DATE + 1, 99.00), ('P901', CURRENT_DATE, 777.00),
  ('P902', '2026-10-01', 5.25), ('P903', '2026-10-01', 0.00);
UPDATE public.pricehist SET is_deleted = true WHERE prodcode = 'P901' AND effdate = CURRENT_DATE;
INSERT INTO public.customer(custno, custname, address, payterm) VALUES
  ('C901', 'Report customer one', 'Fixture address', 'COD'), ('C902', 'Report customer two', 'Fixture address', 'COD');
INSERT INTO public.sale(saleno, custno, salesperson_empno, saledate) VALUES
  ('S900001', 'C901', 'E901', '2026-11-01'), ('S900002', 'C902', 'E901', '2026-11-30'),
  ('S900003', 'C901', 'E901', '2026-11-15'), ('S900004', 'C901', 'E901', '2026-10-31'),
  ('S900005', 'C901', 'E901', '2026-11-10'), ('S900006', 'C902', 'E901', '2026-11-20');
INSERT INTO public.sale_detail(saleno, prodcode, quantity, unitprice, is_deleted) VALUES
  ('S900001', 'P901', 3, 10.10, false), ('S900001', 'P902', 2, 5.25, false),
  ('S900002', 'P901', 1, 10.10, false), ('S900002', 'P903', 1, 0.00, false),
  ('S900003', 'P902', 4, 5.25, false), ('S900004', 'P901', 1, 10.10, false),
  ('S900005', 'P901', 1, 10.10, false), ('S900006', 'P903', 1, 0.00, false),
  ('S900001', 'P901', 1, 999.00, true);
-- Keep lifecycle guards intact: remove the active child before its sale.
UPDATE public.sale_detail SET is_deleted = true WHERE saleno = 'S900005';
UPDATE public.sale SET is_deleted = true WHERE saleno = 'S900005';
-- Physical tombstone loading is fixture-only, not a claim that the payment
-- mutation RPC accepts overpayment or exposes payment deletion.
INSERT INTO public.sale_payment(saleno, payment_date, amount, method, request_id, receipt_no, is_deleted) VALUES
  ('S900001', '2026-11-05', 10.00, 'cash', gen_random_uuid(), 'REPORT-1', false),
  ('S900001', '2026-12-01', 6.00, 'cash', gen_random_uuid(), 'REPORT-2', false),
  ('S900002', '2026-12-01', 10.10, 'cash', gen_random_uuid(), 'REPORT-3', false),
  ('S900001', '2026-11-05', 888.00, 'cash', gen_random_uuid(), 'REPORT-DELETED', true);
DO $$
DECLARE r jsonb; x jsonb; t record;
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.users WHERE empno = 'E904'), 'E904 must remain account-independent.';
  r := public.erp_report_data('top-sales', '2026-11-01', '2026-11-30', 100);
  FOR x IN SELECT value FROM jsonb_array_elements(r->'rows') LOOP
    SELECT * INTO STRICT t FROM public.erp_sale_totals(x->>'transaction');
    ASSERT ROW((x->>'total')::numeric, (x->>'paid')::numeric, (x->>'balance')::numeric)
      IS NOT DISTINCT FROM ROW(t.total, t.paid, t.balance), 'Report disagrees with authoritative sales totals helper.';
  END LOOP;
END $$;

SET LOCAL ROLE authenticated;
DO $$
DECLARE a record; b record; r jsonb; v_label text; report text;
BEGIN
  -- Seven separate report-only identities, each with exactly module + action.
  FOR a IN SELECT * FROM pg_temp.report_actors WHERE report_id IS NOT NULL LOOP
    PERFORM pg_temp.report_actor(a.label);
    ASSERT current_user = 'authenticated' AND auth.uid() = a.user_id;
    ASSERT NOT public.erp_has_right('customers.view') AND NOT public.erp_has_right('products.view')
      AND NOT public.erp_has_right('employees.view') AND NOT public.erp_has_right('sales.view')
      AND NOT public.erp_has_right('employees.history.view'), 'Report fixture gained raw module authority.';
    r := public.erp_report_data(a.report_id, p_employee_id => 'E901');
    ASSERT jsonb_array_length(r->'rows') > 0, 'Allowed report unexpectedly returned no fixture rows.';
    FOR b IN SELECT report_id FROM pg_temp.report_actors WHERE report_id IS NOT NULL AND report_id <> a.report_id LOOP
      PERFORM pg_temp.report_expect_error(format('SELECT public.erp_report_data(%L, p_employee_id => %L)', b.report_id, 'E901'), '42501');
    END LOOP;
    IF a.report_id = 'employee-history' THEN
      ASSERT (public.erp_report_employee_options()->>'total')::integer = 3;
    ELSE
      PERFORM pg_temp.report_expect_error('SELECT public.erp_report_employee_options()', '42501');
    END IF;
    IF a.report_id <> 'top-sales' THEN
      PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''balances-transactions'')', '42501');
      PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''balances-customers'')', '42501');
    END IF;
    PERFORM pg_temp.report_expect_error('SELECT * FROM public.erp_report_employee_records', '42501');
    PERFORM pg_temp.report_expect_error('SELECT * FROM public.erp_report_sale_totals', '42501');
  END LOOP;
  FOREACH v_label IN ARRAY ARRAY['module-only','specific-only','neither','revoked','module-disabled','blocked','deleted','inactive-admin','sales-only'] LOOP
    PERFORM pg_temp.report_actor(v_label);
    PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''employee-history'', p_employee_id => ''E901'')', '42501');
    PERFORM pg_temp.report_expect_error('SELECT public.erp_report_employee_options()', '42501');
    FOREACH report IN ARRAY ARRAY['balances-transactions','balances-customers'] LOOP
      PERFORM pg_temp.report_expect_error(format('SELECT public.erp_report_data(%L)', report), '42501');
    END LOOP;
  END LOOP;
  PERFORM pg_temp.report_actor(NULL); -- No auth, even though SQL role is authenticated.
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''products'')', '42501');
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_employee_options()', '42501');
END $$;

DO $$
DECLARE r jsonb; x jsonb; v_label text;
BEGIN
  PERFORM pg_temp.report_actor('employees-active');
  r := public.erp_report_data('employees-active');
  ASSERT r->>'sourceDate' = CURRENT_DATE::text AND (r->>'total')::integer = 2;
  ASSERT jsonb_path_query_array(r, '$.rows[*].employeeCode') = '["E901","E904"]'::jsonb;
  ASSERT r->'rows'->0 @> '{"id":"E901","name":"Ada Report","firstName":"Ada","lastName":"Report","gender":"F","birthDate":"1990-01-01","serviceDate":"2020-01-01","separationDate":null}'::jsonb;
  ASSERT r->'rows'->1 @> '{"id":"E904","name":"Dee Independent","firstName":"Dee","lastName":"Independent","gender":"F","birthDate":"1993-01-01","serviceDate":"2021-01-01","separationDate":null}'::jsonb;
  PERFORM set_config('report.test.active_rows', (r->'rows')::text, true);
  FOR x IN SELECT value FROM jsonb_array_elements(r->'rows') LOOP
    ASSERT NOT x ?| ARRAY['email','role','account_status','salary','is_deleted','stamp'];
  END LOOP;
  PERFORM pg_temp.report_actor('employees-all');
  r := public.erp_report_data('employees-all');
  ASSERT (r->>'total')::integer = 3;
  ASSERT jsonb_path_query_array(r, '$.rows[*].employeeCode') = '["E901","E902","E904"]'::jsonb;
  ASSERT r->'rows'->1 @> '{"id":"E902","name":"Bea Separated","firstName":"Bea","lastName":"Separated","gender":"F","birthDate":"1991-01-01","serviceDate":"2020-01-01","separationDate":"2026-10-31"}'::jsonb;
  PERFORM pg_temp.report_actor('employee-history');
  r := public.erp_report_employee_options();
  ASSERT (r->>'total')::integer = 3 AND jsonb_path_query_array(r, '$.rows[*].id') = '["E901","E902","E904"]'::jsonb;
  ASSERT public.erp_report_employee_options('E903')->'rows' = '[]'::jsonb;
  r := public.erp_report_data('employee-history', p_employee_id => 'E901');
  ASSERT (r->>'total')::integer = 3 AND r->'employee' = '{"id":"E901","code":"E901","name":"Ada Report"}'::jsonb;
  ASSERT jsonb_path_query_array(r, '$.rows[*].effectiveDate') = '["2027-01-01","2026-06-01","2024-01-01"]'::jsonb;
  ASSERT jsonb_path_query_array(r, '$.rows[*].action') = '["transfer","promotion","initial"]'::jsonb;
  ASSERT NOT (r->>'salaryVisible')::boolean;
  FOR x IN SELECT value FROM jsonb_array_elements(r->'rows') LOOP
    ASSERT NOT x ? 'salary', 'Report-only history must omit the salary key, not return null.';
    ASSERT x->>'jobCode' = 'J901' AND x->>'departmentCode' = 'D901' AND (x->>'id')::uuid IS NOT NULL;
  END LOOP;
  r := public.erp_report_data('employee-history', '2024-01-01', '2026-06-01', 100, 'E901');
  ASSERT (r->>'total')::integer = 2 AND jsonb_path_query_array(r, '$.rows[*].effectiveDate') = '["2026-06-01","2024-01-01"]'::jsonb;
  r := public.erp_report_data('employee-history', p_employee_id => 'E904');
  ASSERT (r->>'total')::integer = 1 AND r->'employee'->>'code' = 'E904' AND NOT r->'rows'->0 ? 'salary';
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''employee-history'', p_employee_id => ''E903'')', '22023');
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''employee-history'', p_employee_id => ''E999'')', '22023');
  PERFORM pg_temp.report_expect_error(format('SELECT public.erp_report_data(''employee-history'', p_employee_id => %L)',
    (SELECT user_id::text FROM pg_temp.report_actors WHERE label = 'linked')), '22023');
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''employee-history'')', '22023');
  -- Independent history grant and an active ADMIN (not merely superadmin).
  FOREACH v_label IN ARRAY ARRAY['salary','admin'] LOOP
    PERFORM pg_temp.report_actor(v_label);
    ASSERT public.erp_has_right('employees.history.view');
    r := public.erp_report_data('employee-history', p_employee_id => 'E901');
    ASSERT (r->>'salaryVisible')::boolean AND (r->>'total')::integer = 3;
    ASSERT jsonb_path_query_array(r, '$.rows[*].salary') = '["1500.00","1250.00","1000.00"]'::jsonb,
      'Wrong employee, deleted history, ordering, or salary projection.';
    r := public.erp_report_data('employee-history', p_employee_id => 'E904');
    ASSERT r->'rows'->0->>'salary' = '678.90';
  END LOOP;
  PERFORM pg_temp.report_actor('products');
  r := public.erp_report_data('products');
  ASSERT (r->>'total')::integer = 4 AND jsonb_path_query_array(r, '$.rows[*].code') = '["P901","P902","P903","P904"]'::jsonb;
  ASSERT r->'rows'->0 @> '{"unitPrice":"12.00","priceEffectiveDate":"2026-12-01"}'::jsonb;
  ASSERT r->'rows'->1 @> '{"unitPrice":"5.25","priceEffectiveDate":"2026-10-01"}'::jsonb;
  ASSERT r->'rows'->2 @> '{"unitPrice":"0.00","priceEffectiveDate":"2026-10-01"}'::jsonb;
  ASSERT r->'rows'->3 @> '{"unitPrice":null,"priceEffectiveDate":null}'::jsonb;
END $$;

-- Account blocking/deletion and a FUTURE nonnull separation date must not turn
-- reports into account-derived or current-assignment projections.
SELECT pg_temp.report_actor('bootstrap');
RESET ROLE;
UPDATE public.users SET account_status = 'blocked', is_deleted = true
WHERE id = (SELECT user_id FROM report_actors WHERE label = 'linked');
UPDATE public.employee SET sepdate = CURRENT_DATE + 10 WHERE empno = 'E902';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM pg_temp.report_actor('employees-active');
  ASSERT public.erp_report_data('employees-active')->'rows' = current_setting('report.test.active_rows')::jsonb;
  PERFORM pg_temp.report_actor('employees-all');
  ASSERT public.erp_report_data('employees-all')->'rows'->1->>'separationDate' = (CURRENT_DATE + 10)::text;
END $$;
SELECT pg_temp.report_actor('bootstrap');
RESET ROLE;
UPDATE public.employee SET sepdate = DATE '2026-10-31' WHERE empno = 'E902';

SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb; x jsonb; v_rows jsonb; report text; n integer;
BEGIN
  PERFORM pg_temp.report_actor('top-customers');
  r := public.erp_report_data('top-customers', '2026-11-01', '2026-11-30', 100);
  SELECT jsonb_agg(jsonb_build_array(value->>'code', (value->>'revenue')::numeric, (value->>'saleCount')::integer) ORDER BY ord)
    INTO v_rows FROM jsonb_array_elements(r->'rows') WITH ORDINALITY AS e(value, ord);
  ASSERT (r->>'total')::integer = 2 AND v_rows = '[["C901",61.80,2],["C902",10.10,2]]'::jsonb;
  ASSERT (SELECT sum((value->>'revenue')::numeric) FROM jsonb_array_elements(r->'rows')) = 71.90;
  PERFORM pg_temp.report_actor('top-products');
  r := public.erp_report_data('top-products', '2026-11-01', '2026-11-30', 100);
  SELECT jsonb_agg(jsonb_build_array(value->>'code', (value->>'quantity')::numeric, (value->>'revenue')::numeric) ORDER BY ord)
    INTO v_rows FROM jsonb_array_elements(r->'rows') WITH ORDINALITY AS e(value, ord);
  ASSERT (r->>'total')::integer = 3 AND v_rows = '[["P901",4,40.40],["P902",6,31.50],["P903",2,0]]'::jsonb;
  ASSERT (SELECT sum((value->>'revenue')::numeric) FROM jsonb_array_elements(r->'rows')) = 71.90;
  PERFORM pg_temp.report_actor('top-sales');
  r := public.erp_report_data('top-sales', '2026-11-01', '2026-11-30', 100);
  SELECT jsonb_agg(jsonb_build_array(value->>'transaction', (value->>'total')::numeric, (value->>'paid')::numeric, (value->>'balance')::numeric) ORDER BY ord)
    INTO v_rows FROM jsonb_array_elements(r->'rows') WITH ORDINALITY AS e(value, ord);
  ASSERT (r->>'total')::integer = 4 AND v_rows = '[["S900001",40.80,16,24.80],["S900003",21,0,21],["S900002",10.10,10.10,0],["S900006",0,0,0]]'::jsonb;
  ASSERT (SELECT sum((value->>'total')::numeric) FROM jsonb_array_elements(r->'rows')) = 71.90;
  ASSERT (SELECT sum((value->>'paid')::numeric) FROM jsonb_array_elements(r->'rows')) = 26.10;
  ASSERT (SELECT sum((value->>'balance')::numeric) FROM jsonb_array_elements(r->'rows')) = 45.80;
  FOR x IN SELECT value FROM jsonb_array_elements(r->'rows') LOOP
    ASSERT x->>'employeeName' = 'Ada Report';
  END LOOP;
  x := r;
  -- Top N is irrelevant to balance pagination, even when supplied as 1.
  r := public.erp_report_data('balances-transactions', '2026-11-01', '2026-11-30', 1);
  ASSERT (r->>'total')::integer = 4 AND jsonb_array_length(r->'rows') = 4;
  ASSERT r->'rows' = x->'rows', 'Transaction balances lost exact amounts or sale-number tie order.';
  r := public.erp_report_data('balances-customers', '2026-11-01', '2026-11-30', 1);
  SELECT jsonb_agg(jsonb_build_array(value->>'customerCode', (value->>'saleCount')::integer, (value->>'total')::numeric, (value->>'paid')::numeric, (value->>'balance')::numeric) ORDER BY ord)
    INTO v_rows FROM jsonb_array_elements(r->'rows') WITH ORDINALITY AS e(value, ord);
  ASSERT (r->>'total')::integer = 2 AND v_rows = '[["C901",2,61.80,16,45.80],["C902",2,10.10,10.10,0]]'::jsonb;
  FOREACH report IN ARRAY ARRAY['balances-transactions','balances-customers'] LOOP
    n := CASE WHEN report = 'balances-transactions' THEN 4 ELSE 2 END;
    FOR i IN 0..n - 1 LOOP
      r := public.erp_report_data(report, '2026-11-01', '2026-11-30', 1, NULL, i, 1);
      ASSERT (r->>'total')::integer = n AND jsonb_array_length(r->'rows') = 1;
      x := public.erp_report_data(report, '2026-11-01', '2026-11-30', 100);
      ASSERT r->'rows'->0 = x->'rows'->i, 'Small-page offset/order mismatch.';
    END LOOP;
  END LOOP;
  FOREACH report IN ARRAY ARRAY['top-customers','top-products','top-sales','balances-transactions','balances-customers'] LOOP
    PERFORM pg_temp.report_actor(CASE WHEN report LIKE 'balances-%' THEN 'top-sales' ELSE report END);
    r := public.erp_report_data(report, '2026-11-01', '2026-11-30', 1);
    IF report NOT LIKE 'balances-%' THEN
      x := public.erp_report_data(report, '2026-11-01', '2026-11-30', 100);
      ASSERT (r->>'total')::integer = 1 AND r->'rows' = jsonb_build_array(x->'rows'->0), 'Top 1 must be the largest row.';
    END IF;
    r := public.erp_report_data(report, '2025-01-01', '2025-01-02', 100);
    ASSERT r->'rows' = '[]'::jsonb AND (r->>'total')::integer = 0;
    ASSERT (SELECT coalesce(sum((value->>(CASE WHEN report IN ('top-customers','top-products') THEN 'revenue' ELSE 'total' END))::numeric), 0)
      FROM jsonb_array_elements(r->'rows')) = 0;
  END LOOP;
END $$;

-- Extra decimal/tie cases use a separate range so November's exact totals stay
-- unchanged: round(0.5 * 0.29, 2) + round(0.5 * 0.29, 2) = 0.30, not 0.29.
SELECT pg_temp.report_actor('bootstrap');
RESET ROLE;
INSERT INTO public.customer(custno, custname, address, payterm) VALUES ('C903', 'Report tie A', 'Fixture address', 'COD'), ('C904', 'Report tie B', 'Fixture address', 'COD');
INSERT INTO public.product(prodcode, description, unit) VALUES ('P906', 'Report decimal A', 'ea'), ('P907', 'Report decimal B', 'ea');
INSERT INTO public.pricehist(prodcode, effdate, unitprice) VALUES ('P906', '2026-10-01', 0.29), ('P907', '2026-10-01', 0.29);
INSERT INTO public.sale(saleno, custno, salesperson_empno, salesperson_id, saledate) VALUES
  ('S900007', 'C903', 'E904', NULL, '2026-12-02'),
  ('S900008', 'C904', NULL, (SELECT user_id FROM report_actors WHERE label = 'linked'), '2026-12-02');
INSERT INTO public.sale_detail(saleno, prodcode, quantity, unitprice)
SELECT s, p, 0.5, 0.29 FROM unnest(ARRAY['S900007','S900008']) AS sales(s)
  CROSS JOIN unnest(ARRAY['P906','P907']) AS products(p);
DO $$ BEGIN
  ASSERT (SELECT total FROM public.erp_sale_totals('S900007')) = 0.30;
  ASSERT (SELECT total FROM public.erp_sale_totals('S900008')) = 0.30;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb; report text; key text; expected jsonb;
BEGIN
  FOREACH report IN ARRAY ARRAY['top-customers','top-products','top-sales','balances-transactions','balances-customers'] LOOP
    PERFORM pg_temp.report_actor(CASE WHEN report LIKE 'balances-%' THEN 'top-sales' ELSE report END);
    r := public.erp_report_data(report, '2026-12-02', '2026-12-02', 100);
    key := CASE WHEN report IN ('top-sales','balances-transactions') THEN 'transaction' WHEN report = 'balances-customers' THEN 'customerCode' ELSE 'code' END;
    expected := CASE WHEN report IN ('top-sales','balances-transactions') THEN '["S900007","S900008"]'::jsonb
      WHEN report = 'top-products' THEN '["P906","P907"]'::jsonb ELSE '["C903","C904"]'::jsonb END;
    ASSERT (r->>'total')::integer = 2;
    ASSERT (SELECT jsonb_agg(value->key ORDER BY ord) FROM jsonb_array_elements(r->'rows') WITH ORDINALITY AS e(value, ord)) = expected,
      'Equal amounts must sort by code/transaction.';
    ASSERT (SELECT bool_and((value->>(CASE WHEN report IN ('top-customers','top-products') THEN 'revenue' ELSE 'total' END))::numeric = 0.30)
      FROM jsonb_array_elements(r->'rows')), 'Sum of individually rounded decimal lines changed.';
    IF report = 'top-products' THEN
      ASSERT (SELECT bool_and((value->>'quantity')::numeric = 1) FROM jsonb_array_elements(r->'rows'));
    ELSIF report IN ('top-sales','balances-transactions') THEN
      ASSERT r->'rows'->0->>'employeeName' = 'Dee Independent';
      ASSERT r->'rows'->1->>'employeeName' = 'Ada Report', 'Legacy salesperson_id must resolve employee, not login name/status.';
    END IF;
  END LOOP;
  PERFORM pg_temp.report_actor('products');
  FOR key IN SELECT value FROM unnest(ARRAY[
    'p_top_n => 0','p_top_n => 101','p_top_n => NULL',
    'p_page_size => 0','p_page_size => 101','p_page_size => NULL',
    'p_offset => -1','p_offset => 10000001','p_offset => NULL',
    'p_start_date => DATE ''2026-11-30'', p_end_date => DATE ''2026-11-01'''
  ]) AS invalid(value) LOOP
    PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''products'', ' || key || ')', '22023');
  END LOOP;
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_data(''unknown-report'')', '22023');
  PERFORM pg_temp.report_expect_error('SELECT DATE ''2026-02-29''', '22008');
  PERFORM pg_temp.report_expect_error('SELECT DATE ''2026-04-31''', '22008');
  PERFORM pg_temp.report_actor('employee-history');
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_employee_options(p_offset => -1)', '22023');
  PERFORM pg_temp.report_expect_error('SELECT public.erp_report_employee_options(p_limit => 101)', '22023');
END $$;
RESET ROLE;
ROLLBACK;
\echo 'PASS report SQL assertions; fixture transaction rolled back.'
