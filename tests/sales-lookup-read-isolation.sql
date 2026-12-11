-- ISOLATED LOCAL DATABASE ONLY, with the ERP migration chain applied.
-- psql -X -w -h 127.0.0.1 -p <disposable-port> -d <disposable-db> -v ON_ERROR_STOP=1 -c "SET erp.test_runtime='local-native-sales-lookups'" -f tests/sales-lookup-read-isolation.sql
-- Synthetic Auth/business/audit rows roll back; no credentials, mail or payments.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='10s';
SET LOCAL plpgsql.check_asserts=on;
DO $$ BEGIN
  ASSERT coalesce(current_setting('erp.test_runtime',true),'') IN ('local-native-sales-lookups','in-memory-pglite'),
    'Run only in an explicitly marked disposable local database';
END $$;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  ('f0400000-0000-4000-8000-000000000001','lookup-owner@example.invalid','{"name":"Lookup owner"}'),
  ('f0400000-0000-4000-8000-000000000002','lookup-reader@example.invalid','{"name":"Lookup reader"}');
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role=CASE WHEN id='f0400000-0000-4000-8000-000000000001' THEN 'superadmin' ELSE 'user' END,
  account_status='active',approved_at=now(),password_setup_required=false,password_setup_completed_at=now()
  WHERE id::text LIKE 'f0400000-%';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
SELECT set_config('request.jwt.claim.sub','f0400000-0000-4000-8000-000000000001',true);
INSERT INTO public.customer(custno,custname,address,payterm) VALUES ('LOOKUP-C','Lookup customer','Synthetic lookup address','COD');
INSERT INTO public.product(prodcode,description,unit) VALUES ('LOOKUP-P','Lookup product','piece');
INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES
  ('LOOKUP-P',CURRENT_DATE-10,12.34),('LOOKUP-P',CURRENT_DATE,23.45),('LOOKUP-P',CURRENT_DATE+10,99.99);
SELECT public.save_hr_department(NULL,'{"code":"LKD","name":"Lookup department"}');
SELECT public.save_hr_job(NULL,'{"code":"LKJ","title":"Lookup job"}');
SELECT public.save_employee_profile(NULL,'{"empno":"LOOKUP-E","firstname":"Lookup","lastname":"Employee","gender":"O","birthdate":"1980-01-01","hiredate":"2000-01-01"}');
SELECT public.save_employee_history('LOOKUP-E',NULL,'{"effectiveDate":"2000-01-01","jobCode":"LKJ","departmentCode":"LKD","action":"initial","salary":"25.00"}');
UPDATE public.user_modules SET enabled=true WHERE user_id='f0400000-0000-4000-8000-000000000002';

-- PostgREST's actual role executes the raw SELECT/view/RPC assertions. Mutating
-- the fixture grants happens as owner, never through an application write grant.
DO $$ DECLARE grant_code text; BEGIN
  FOREACH grant_code IN ARRAY ARRAY['sales.add','sales.edit','sales.delete','sales.detailView','sales.detailAdd','sales.detailEdit',
    'sales.detailDelete','sales.details.view','sales.details.add','sales.details.edit'] LOOP
    INSERT INTO public.user_rights(user_id,right_code) VALUES ('f0400000-0000-4000-8000-000000000002',grant_code);
    PERFORM set_config('request.jwt.claim.sub','f0400000-0000-4000-8000-000000000002',true);
    SET LOCAL ROLE authenticated;
    ASSERT current_user='authenticated', 'RLS must use the application role';
    ASSERT public.erp_has_right(grant_code) AND NOT public.erp_has_right('sales.view'), 'Action-only fixture is invalid';
    ASSERT NOT EXISTS (SELECT custno FROM public.customer WHERE custno='LOOKUP-C'), 'sales action without sales.view exposes raw customer';
    ASSERT NOT EXISTS (SELECT prodcode FROM public.product WHERE prodcode='LOOKUP-P'), 'sales action without sales.view exposes raw product';
    BEGIN
      ASSERT NOT EXISTS (SELECT prodcode FROM public.pricehist WHERE prodcode='LOOKUP-P'), 'sales action without sales.view exposes raw price history';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    ASSERT NOT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C'), 'sales action without sales.view exposes customer view';
    ASSERT NOT EXISTS (SELECT prodcode FROM public.product_active WHERE prodcode='LOOKUP-P'), 'sales action without sales.view exposes product view';
    ASSERT NOT EXISTS (SELECT 1 FROM public.product_current_price WHERE prodcode='LOOKUP-P'), 'sales action without sales.view exposes current price';
    ASSERT NOT EXISTS (SELECT 1 FROM public.get_product_price_as_of('LOOKUP-P',CURRENT_DATE)), 'sales action without sales.view exposes price RPC';
    ASSERT NOT EXISTS (SELECT 1 FROM public.erp_employee_active WHERE empno='LOOKUP-E'), 'sales action without sales.view exposes employee selector';
    ASSERT NOT EXISTS (SELECT 1 FROM public.erp_employee_current_job WHERE empno='LOOKUP-E'), 'sales action without sales.view exposes employee job view';
    ASSERT NOT EXISTS (SELECT 1 FROM public.erp_employee_current_assignment('LOOKUP-E')), 'sales action without sales.view exposes employee assignment RPC';
    BEGIN
      PERFORM public.erp_sales_options(CURRENT_DATE);
      RAISE EXCEPTION 'sales action without sales.view exposes Sales options';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RESET ROLE;
    DELETE FROM public.user_rights WHERE user_id='f0400000-0000-4000-8000-000000000002';
  END LOOP;
END $$;

-- View-only Sales readers retain the same lookups as complete action workflows.
INSERT INTO public.user_rights(user_id,right_code) VALUES
  ('f0400000-0000-4000-8000-000000000002','sales.view'),
  ('f0400000-0000-4000-8000-000000000002','sales.add'),
  ('f0400000-0000-4000-8000-000000000002','sales.detailAdd');
SET LOCAL ROLE authenticated;
DO $$ DECLARE result jsonb; BEGIN
  ASSERT public.erp_has_right('sales.view') AND public.erp_has_right('sales.add') AND public.erp_has_right('sales.detailAdd');
  ASSERT EXISTS (SELECT custno FROM public.customer WHERE custno='LOOKUP-C'), 'Complete Sales lost raw customer lookup';
  ASSERT EXISTS (SELECT prodcode FROM public.product WHERE prodcode='LOOKUP-P'), 'Complete Sales lost raw product lookup';
  ASSERT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C'), 'Complete Sales lost customer view';
  ASSERT EXISTS (SELECT prodcode FROM public.product_active WHERE prodcode='LOOKUP-P'), 'Complete Sales lost product view';
  ASSERT (SELECT unitprice FROM public.get_product_price_as_of('LOOKUP-P',CURRENT_DATE-1))=12.34, 'As-of historical Sales price changed';
  ASSERT (SELECT unitprice FROM public.product_current_price WHERE prodcode='LOOKUP-P')=23.45, 'Current Sales price changed';
  ASSERT EXISTS (SELECT 1 FROM public.erp_employee_active WHERE empno='LOOKUP-E'), 'Complete Sales lost employee selector';
  ASSERT (SELECT jobcode FROM public.erp_employee_current_job WHERE empno='LOOKUP-E')='LKJ', 'Complete Sales lost employee job join';
  ASSERT (SELECT jobcode FROM public.erp_employee_current_assignment('LOOKUP-E'))='LKJ', 'Complete Sales lost employee assignment RPC';
  result:=public.erp_sales_options(CURRENT_DATE);
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(result->'customers') c WHERE c->>'code'='LOOKUP-C'), 'Sales options lost customer';
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(result->'products') p WHERE p->>'code'='LOOKUP-P' AND (p->>'unitPrice')::numeric=23.45),
    'Sales options lost effective product price';
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(result->'salespersons') e WHERE e->>'id'='LOOKUP-E'), 'Sales options lost employee';
END $$;
RESET ROLE;
DELETE FROM public.user_rights WHERE user_id='f0400000-0000-4000-8000-000000000002' AND right_code<>'sales.view';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C'), 'Sales view-only customer access changed';
  ASSERT EXISTS (SELECT prodcode FROM public.product_active WHERE prodcode='LOOKUP-P'), 'Sales view-only product access changed';
  ASSERT EXISTS (SELECT 1 FROM public.get_product_price_as_of('LOOKUP-P',CURRENT_DATE)), 'Sales view-only price access changed';
  ASSERT (SELECT jobcode FROM public.erp_employee_current_assignment('LOOKUP-E'))='LKJ', 'Sales view-only employee access changed';
END $$;
RESET ROLE;

-- Module-disabled and revoked view grants cannot keep the cross-module reads.
UPDATE public.user_modules SET enabled=false WHERE user_id='f0400000-0000-4000-8000-000000000002' AND module_code='sales';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT public.erp_has_right('sales.view');
  ASSERT NOT EXISTS (SELECT custno FROM public.customer WHERE custno='LOOKUP-C'), 'Disabled Sales module leaks customer';
  ASSERT NOT EXISTS (SELECT prodcode FROM public.product_active WHERE prodcode='LOOKUP-P'), 'Disabled Sales module leaks product';
  ASSERT NOT EXISTS (SELECT 1 FROM public.get_product_price_as_of('LOOKUP-P',CURRENT_DATE)), 'Disabled Sales module leaks price';
  ASSERT NOT EXISTS (SELECT 1 FROM public.erp_employee_active WHERE empno='LOOKUP-E'), 'Disabled Sales module leaks employee';
END $$;
RESET ROLE;
UPDATE public.user_modules SET enabled=true WHERE user_id='f0400000-0000-4000-8000-000000000002' AND module_code='sales';
UPDATE public.user_rights SET is_deleted=true WHERE user_id='f0400000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT public.erp_has_right('sales.view');
  ASSERT NOT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C'), 'Revoked Sales view leaks customer';
  ASSERT NOT EXISTS (SELECT prodcode FROM public.product WHERE prodcode='LOOKUP-P'), 'Revoked Sales view leaks product';
  ASSERT NOT EXISTS (SELECT 1 FROM public.product_current_price WHERE prodcode='LOOKUP-P'), 'Revoked Sales view leaks price';
  ASSERT NOT EXISTS (SELECT 1 FROM public.erp_employee_current_assignment('LOOKUP-E')), 'Revoked Sales view leaks employee job';
END $$;
RESET ROLE;
DELETE FROM public.user_rights WHERE user_id='f0400000-0000-4000-8000-000000000002';

-- Independent catalogue grants still work without any Sales right.
INSERT INTO public.user_rights(user_id,right_code) VALUES ('f0400000-0000-4000-8000-000000000002','customers.view');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT EXISTS (SELECT custno FROM public.customer WHERE custno='LOOKUP-C');
  ASSERT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C');
  ASSERT NOT EXISTS (SELECT prodcode FROM public.product_active WHERE prodcode='LOOKUP-P');
END $$;
RESET ROLE;
DELETE FROM public.user_rights WHERE user_id='f0400000-0000-4000-8000-000000000002';
INSERT INTO public.user_rights(user_id,right_code) VALUES ('f0400000-0000-4000-8000-000000000002','products.view');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT EXISTS (SELECT prodcode FROM public.product WHERE prodcode='LOOKUP-P');
  ASSERT EXISTS (SELECT prodcode FROM public.product_active WHERE prodcode='LOOKUP-P');
  ASSERT (public.erp_catalogue_list('price',p_parent=>'LOOKUP-P')->>'total')::integer=3,
    'Independent product reader lost the authorized price-history projection';
  ASSERT (SELECT unitprice FROM public.product_current_price WHERE prodcode='LOOKUP-P')=23.45;
  ASSERT (SELECT unitprice FROM public.get_product_price_as_of('LOOKUP-P',CURRENT_DATE-1))=12.34;
  ASSERT NOT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C');
END $$;
RESET ROLE;
DELETE FROM public.user_rights WHERE user_id='f0400000-0000-4000-8000-000000000002';

-- Product-master report access remains current-date only through the price API;
-- it does not open the underlying catalogue or historical-price request.
INSERT INTO public.user_rights(user_id,right_code) VALUES
  ('f0400000-0000-4000-8000-000000000002','reports.view'),
  ('f0400000-0000-4000-8000-000000000002','reports.productMaster');
SET LOCAL ROLE authenticated;
DO $$ DECLARE result jsonb; BEGIN
  ASSERT NOT EXISTS (SELECT prodcode FROM public.product WHERE prodcode='LOOKUP-P'), 'Report grants open the raw catalogue';
  ASSERT NOT EXISTS (SELECT 1 FROM public.get_product_price_as_of('LOOKUP-P',CURRENT_DATE-1)), 'Report grants open historical prices';
  ASSERT (SELECT unitprice FROM public.product_current_price WHERE prodcode='LOOKUP-P')=23.45;
  ASSERT (SELECT unitprice FROM public.get_product_price_as_of('LOOKUP-P',CURRENT_DATE))=23.45;
  result:=public.erp_report_data('products');
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(result->'rows') p WHERE p->>'code'='LOOKUP-P' AND (p->>'unitPrice')::numeric=23.45),
    'Product-master report lost its independent price projection';
END $$;
RESET ROLE;

-- Independent HR and employee-report readers retain the salary-free employee
-- selector and current-assignment joins without opening customer/product data.
DELETE FROM public.user_rights WHERE user_id='f0400000-0000-4000-8000-000000000002';
INSERT INTO public.user_rights(user_id,right_code) VALUES ('f0400000-0000-4000-8000-000000000002','employees.view');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT public.erp_has_right('sales.view');
  ASSERT EXISTS (SELECT 1 FROM public.erp_employee_active WHERE empno='LOOKUP-E');
  ASSERT (SELECT jobcode FROM public.erp_employee_current_job WHERE empno='LOOKUP-E')='LKJ';
  ASSERT (SELECT jobcode FROM public.erp_employee_current_assignment('LOOKUP-E'))='LKJ';
  ASSERT NOT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C');
  ASSERT NOT EXISTS (SELECT 1 FROM public.product_current_price WHERE prodcode='LOOKUP-P');
END $$;
RESET ROLE;
DELETE FROM public.user_rights WHERE user_id='f0400000-0000-4000-8000-000000000002';
INSERT INTO public.user_rights(user_id,right_code) VALUES
  ('f0400000-0000-4000-8000-000000000002','reports.view'),
  ('f0400000-0000-4000-8000-000000000002','reports.activeEmployees');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT NOT public.erp_has_right('sales.view');
  ASSERT EXISTS (SELECT 1 FROM public.erp_employee_active WHERE empno='LOOKUP-E');
  ASSERT (SELECT jobcode FROM public.erp_employee_current_job WHERE empno='LOOKUP-E')='LKJ';
  ASSERT (SELECT jobcode FROM public.erp_employee_current_assignment('LOOKUP-E'))='LKJ';
  ASSERT NOT EXISTS (SELECT custno FROM public.customer_active WHERE custno='LOOKUP-C');
  ASSERT NOT EXISTS (SELECT 1 FROM public.product_current_price WHERE prodcode='LOOKUP-P');
END $$;
RESET ROLE;
ROLLBACK;
