-- Run ONLY in the primary's disposable PostgreSQL integration database after
-- access/HR/catalogue/sales migrations. This file was not executed by the sales
-- subagent. Supply -v actor_uuid=<existing active admin/superadmin Auth UUID>.
-- Connect as the database owner (fixture Auth inserts and SET ROLE authenticated).
-- psql "$env:DISPOSABLE_DATABASE_URL" -v 'actor_uuid=<UUID>' -f tests/sale-integration.sql
-- All fixture data rolls back. Sequence gaps are expected and harmless.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('request.jwt.claim.sub', :'actor_uuid', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', :'actor_uuid', 'role', 'authenticated')::text, true);
DO $$ BEGIN
  ASSERT public.erp_sales_is_admin(), 'Provide an existing active admin actor';
END $$;

INSERT INTO public.customer(custno,custname,address,payterm) VALUES ('ZS0001','Sales Test','Test only','Net 30');
INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate)
VALUES ('ZS0001','Unlinked','Salesperson','M',DATE '1980-01-01',DATE '2000-01-01');
INSERT INTO public.product(prodcode,description,unit) VALUES
  ('ZS0001','Sales decimal test','piece'),('ZS0002','No dated price','piece'),('ZS0003','Second decimal test','piece');
INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES
  ('ZS0001',CURRENT_DATE-60,0.10),('ZS0001',CURRENT_DATE-30,0.29),('ZS0001',CURRENT_DATE+30,0.90),
  ('ZS0003',CURRENT_DATE-30,0.29);
INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES ('ZS0001',CURRENT_DATE-10,0.99);
UPDATE public.pricehist SET is_deleted=true WHERE prodcode='ZS0001' AND effdate=CURRENT_DATE-10;

DO $$
DECLARE h jsonb; s text; d uuid; p jsonb; r jsonb; v_date text := (CURRENT_DATE-20)::text;
  v_before jsonb; v_count bigint;
BEGIN
  -- Unlinked employee FK; auto-numbering; price at exact/past/future/deleted dates.
  h := public.erp_create_sale(jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',v_date));
  s := h->'sale'->>'id';
  ASSERT s IS NOT NULL;
  ASSERT (h->'sale'->>'stampAction') = 'add';
  ASSERT (h->'sale'->>'stampActor') = auth.uid()::text;
ASSERT EXISTS(SELECT 1 FROM public.sale WHERE saleno=s AND salesperson_empno='ZS0001' AND salesperson_id IS NULL);
  ASSERT (SELECT empno FROM public.sale WHERE saleno=s) = 'ZS0001', 'Report employee alias';
  SELECT to_jsonb(x) INTO v_before FROM public.sale x WHERE saleno=s;
  SELECT count(*) INTO v_count FROM public.audit_log;
  PERFORM public.erp_update_sale(s,jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',v_date));
  ASSERT (SELECT to_jsonb(x) FROM public.sale x WHERE saleno=s)=v_before, 'Unchanged header changed its stamp';
  ASSERT (SELECT count(*) FROM public.audit_log)=v_count, 'Unchanged header produced an audit';
  ASSERT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='sale' AND entity_id=s AND action='insert');
  PERFORM public.erp_mutate_sale_detail(s,NULL,'add','{"productCode":"ZS0001","quantity":"3"}');
  SELECT id INTO d FROM public.sale_detail WHERE saleno=s AND NOT is_deleted;
  ASSERT (SELECT unitprice FROM public.sale_detail WHERE id=d) = 0.29;
  ASSERT (SELECT total FROM public.erp_sale_totals(s)) = 0.87;
  -- Quantity-only edits retain the originally saved dated price.
  PERFORM public.erp_mutate_sale_detail(s,d,'edit','{"productCode":"ZS0001","quantity":"4"}');
  ASSERT (SELECT unitprice FROM public.sale_detail WHERE id=d) = 0.29;
  ASSERT (SELECT total FROM public.erp_sale_totals(s)) = 1.16;
  SELECT jsonb_build_object('detail',to_jsonb(x),'parent',to_jsonb(y)) INTO v_before
    FROM public.sale_detail x JOIN public.sale y ON y.saleno=x.saleno WHERE x.id=d;
  SELECT count(*) INTO v_count FROM public.audit_log;
  PERFORM public.erp_mutate_sale_detail(s,d,'edit','{"productCode":"ZS0001","quantity":"4.0"}');
  ASSERT (SELECT jsonb_build_object('detail',to_jsonb(x),'parent',to_jsonb(y)) FROM public.sale_detail x
    JOIN public.sale y ON y.saleno=x.saleno WHERE x.id=d)=v_before, 'Equivalent quantity changed stamps';
  ASSERT (SELECT count(*) FROM public.audit_log)=v_count, 'Equivalent quantity produced an audit';
  -- Current counted-item policy rejects fractional quantity changes atomically.
  BEGIN
    PERFORM public.erp_mutate_sale_detail(s,d,'edit','{"productCode":"ZS0001","quantity":"0.5"}');
    RAISE EXCEPTION 'Fractional counted item was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ASSERT (SELECT total FROM public.erp_sale_totals(s)) = 1.16;
  PERFORM public.erp_mutate_sale_detail(s,d,'edit','{"productCode":"ZS0001","quantity":"3"}');
  ASSERT (SELECT total FROM public.erp_sale_totals(s)) = 0.87;
  BEGIN
    PERFORM public.erp_mutate_sale_detail(s,NULL,'add','{"productCode":"ZS0001","quantity":"1"}');
    RAISE EXCEPTION 'Duplicate active product was accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_sale_lifecycle(s,false);
    RAISE EXCEPTION 'Header with active detail was deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_update_sale(s,jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',(CURRENT_DATE-90)::text));
    RAISE EXCEPTION 'Date with no price was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  ASSERT (SELECT saledate FROM public.sale WHERE saleno=s) = v_date::date, 'Failed reprice must roll back header';
  ASSERT (SELECT unitprice FROM public.sale_detail WHERE id=d) = 0.29, 'Failed reprice must roll back lines';
  PERFORM public.erp_update_sale(s,jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',(CURRENT_DATE-60)::text));
  ASSERT (SELECT unitprice FROM public.sale_detail WHERE id=d) = 0.10, 'Exact-date price';
  PERFORM public.erp_update_sale(s,jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',v_date));
  BEGIN
    PERFORM public.erp_mutate_sale_detail(s,NULL,'add','{"productCode":"ZS0002","quantity":"1"}');
    RAISE EXCEPTION 'Missing price was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.sale_detail WHERE saleno=s) = 1;
  BEGIN
    PERFORM public.erp_mutate_sale_detail(s,d,'edit','{"productCode":"ZS0001","quantity":"1","unitPrice":"0.01"}');
    RAISE EXCEPTION 'Forged price was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  p := jsonb_build_object('paymentDate',v_date,'amount','0.29','method','cash','reference','TEST-OR-1','requestId',gen_random_uuid());
  r := public.erp_record_sale_payment(s,p);
  ASSERT r->>'receiptNumber' LIKE 'OR-%';
  ASSERT public.erp_record_sale_payment(s,p)->>'receiptNumber' = r->>'receiptNumber';
  ASSERT (SELECT count(*) FROM public.sale_payment WHERE saleno=s) = 1, 'Retry double-charged';
  ASSERT (SELECT balance FROM public.erp_sale_totals(s)) = 0.58;
  BEGIN
    PERFORM public.erp_record_sale_payment(s,p || jsonb_build_object('amount','0.28'));
    RAISE EXCEPTION 'Changed retry was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_record_sale_payment(s,p || jsonb_build_object('requestId',gen_random_uuid()));
    RAISE EXCEPTION 'Duplicate reference was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_record_sale_payment(s,p || jsonb_build_object('amount','0.59','requestId',gen_random_uuid(),'reference','TEST-OR-2'));
    RAISE EXCEPTION 'Overpayment was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_mutate_sale_detail(s,d,'delete','{}');
    RAISE EXCEPTION 'Paid detail was deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_update_sale(s,jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',v_date));
    RAISE EXCEPTION 'Paid header was edited';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_sale_lifecycle(s,false);
    RAISE EXCEPTION 'Paid header was deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM public.erp_record_sale_payment(s,p || jsonb_build_object('amount','0.58','requestId',gen_random_uuid(),'reference','TEST-OR-2'));
  ASSERT (SELECT paid FROM public.erp_sale_totals(s)) = 0.87;
  ASSERT (SELECT balance FROM public.erp_sale_totals(s)) = 0;
  ASSERT (SELECT count(DISTINCT receipt_no) FROM public.sale_payment WHERE saleno=s) = 2;
  ASSERT (public.erp_sale_snapshot(s)->>'total') = '0.87';

  -- A separate unpaid sale can delete its lines, then its header. Restoring only
  -- the header does not reactivate individually deleted lines.
  h := public.erp_create_sale(jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',v_date));
  s := h->'sale'->>'id';
  PERFORM public.erp_mutate_sale_detail(s,NULL,'add','{"productCode":"ZS0001","quantity":"1"}');
  SELECT id INTO d FROM public.sale_detail WHERE saleno=s AND NOT is_deleted;
  PERFORM public.erp_mutate_sale_detail(s,d,'delete','{}');
  PERFORM public.erp_sale_lifecycle(s,false);
  BEGIN
    PERFORM public.erp_mutate_sale_detail(s,d,'restore','{}');
    RAISE EXCEPTION 'Child restored under a deleted parent';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  PERFORM public.erp_sale_lifecycle(s,true);
  ASSERT public.erp_sale_json(s)->>'stampAction' = 'restore';
  ASSERT (SELECT is_deleted FROM public.sale_detail WHERE id=d);
  PERFORM public.erp_mutate_sale_detail(s,d,'restore','{}');
  ASSERT (SELECT balance FROM public.erp_sale_totals(s)) = 0.29;
  PERFORM set_config('sales.test.saleno',s,true);
END;
$$;

DO $$
DECLARE
  h jsonb; s text; archived text; d uuid; active_detail uuid; u uuid; e text; employee_state text; p jsonb; r jsonb;
  actor_before jsonb; profile_before jsonb; v_date date := CURRENT_DATE-20;
BEGIN
  SELECT to_jsonb(actor) INTO actor_before FROM public.users actor WHERE id=auth.uid();
  FOREACH employee_state IN ARRAY ARRAY['separated','deleted'] LOOP
    e := CASE employee_state WHEN 'separated' THEN 'ZS0002' ELSE 'ZS0003' END;
    INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate)
    VALUES(e,'Linked','Legacy salesperson','M',DATE '1980-01-01',DATE '2000-01-01');
    u := gen_random_uuid();
    INSERT INTO auth.users(id,email,raw_user_meta_data)
    VALUES(u,u::text||'@example.test','{"name":"Legacy sales fixture"}');
    UPDATE public.users SET empno=e,service_date=DATE '2000-01-01',separation_date=NULL WHERE id=u;
    SELECT to_jsonb(profile) INTO profile_before FROM public.users profile WHERE id=u;
    ASSERT public.erp_sales_employee_number(u::text) = e, 'Legacy UUID did not resolve to its employee';
    PERFORM public.erp_sales_header_guard('ZS0001',u::text,v_date);
    IF employee_state = 'separated' THEN
      PERFORM public.change_employee_employment(e,'separate',CURRENT_DATE);
      ASSERT (SELECT sepdate FROM public.employee WHERE empno=e) = CURRENT_DATE;
    ELSE
      PERFORM public.soft_delete_employee_master(e);
      ASSERT (SELECT is_deleted FROM public.employee WHERE empno=e);
    END IF;

    -- Seed historic UUID-only rows after the HR transition: the delete guard
    -- correctly forbids deleting employees with current sales. No guard is disabled.
    s := public.next_sale_number(); archived := public.next_sale_number();
    INSERT INTO public.sale(saleno,custno,salesperson_id,saledate,is_deleted)
    VALUES(s,'ZS0001',u,v_date,false),(archived,'ZS0001',u,v_date,true);
    INSERT INTO public.sale_detail(saleno,prodcode,quantity,unitprice)
    VALUES(s,'ZS0001',1,0.29) RETURNING id INTO active_detail;
    INSERT INTO public.sale_detail(saleno,prodcode,quantity,unitprice,is_deleted)
    VALUES(s,'ZS0003',1,0.29,true) RETURNING id INTO d;
    BEGIN
      PERFORM public.erp_mutate_sale_detail(s,NULL,'add','{"productCode":"ZS0003","quantity":"1"}');
      RAISE EXCEPTION '% employee allowed a legacy sale detail mutation',employee_state;
    EXCEPTION WHEN check_violation THEN
      ASSERT SQLERRM = 'Choose an active employee employed on the sale date.', 'Wrong detail rejection';
    END;
    BEGIN
      PERFORM public.erp_mutate_sale_detail(s,active_detail,'edit','{"productCode":"ZS0001","quantity":"2"}');
      RAISE EXCEPTION '% employee allowed a legacy sale detail edit',employee_state;
    EXCEPTION WHEN check_violation THEN
      ASSERT SQLERRM = 'Choose an active employee employed on the sale date.', 'Wrong detail edit rejection';
    END;
    BEGIN
      PERFORM public.erp_mutate_sale_detail(s,d,'restore','{}');
      RAISE EXCEPTION '% employee allowed a legacy detail restore',employee_state;
    EXCEPTION WHEN check_violation THEN
      ASSERT SQLERRM = 'Choose an active employee employed on the sale date.', 'Wrong detail restore rejection';
    END;
    BEGIN
      PERFORM public.erp_sale_lifecycle(archived,true);
      RAISE EXCEPTION '% employee allowed a legacy sale restore',employee_state;
    EXCEPTION WHEN check_violation THEN
      ASSERT SQLERRM = 'Choose an active employee employed on the sale date.', 'Wrong sale restore rejection';
    END;
    -- Existing debt can be collected after the salesperson leaves. Retrying a
    -- fully paid debt returns the same receipt without adding another payment.
    p := jsonb_build_object('paymentDate',v_date,'amount','0.29','method','cash','requestId',gen_random_uuid());
    r := public.erp_record_sale_payment(s,p);
    ASSERT r->>'receiptNumber' LIKE 'OR-%';
    ASSERT (SELECT balance FROM public.erp_sale_totals(s)) = 0;
    h := public.erp_record_sale_payment(s,p);
    ASSERT h->>'receiptNumber' = r->>'receiptNumber', 'Debt collection retry changed the receipt';
    ASSERT (h->>'replayed')::boolean, 'Debt collection retry was not identified';
    ASSERT (SELECT count(*) FROM public.sale_payment WHERE saleno=s) = 1, 'Debt collection retry double-charged';
    ASSERT (SELECT to_jsonb(profile) FROM public.users profile WHERE id=u) IS NOT DISTINCT FROM profile_before,
      'HR lifecycle changed the linked account profile';
  END LOOP;

  -- Standalone employee numbers still work. Historical fractional quantities
  -- retain cent-exact calculations; only this marked local owner fixture seeds
  -- pre-policy rows by temporarily disabling the one new quantity trigger.
  ASSERT NOT EXISTS(SELECT 1 FROM public.users WHERE empno='ZS0001');
  h := public.erp_create_sale(jsonb_build_object('customerCode','ZS0001','salespersonId','ZS0001','saleDate',v_date));
  s := h->'sale'->>'id';
  ASSERT coalesce(current_setting('erp.test_runtime',true),'') IN ('in-memory-pglite','local-native-profile-rls'),
    'Historical quantity fixture requires an explicitly marked local database';
  ALTER TABLE public.sale_detail DISABLE TRIGGER erp_whole_sale_quantity;
  INSERT INTO public.sale_detail(saleno,prodcode,quantity,unitprice)
    VALUES(s,'ZS0001',0.5,0.29),(s,'ZS0003',0.5,0.29);
  ALTER TABLE public.sale_detail ENABLE TRIGGER erp_whole_sale_quantity;
  ASSERT (SELECT count(DISTINCT prodcode) FROM public.sale_detail WHERE saleno=s AND NOT is_deleted) = 2;
  ASSERT (SELECT total FROM public.erp_sale_totals(s)) = 0.30, 'Round each 0.145 line to 0.15 before summing';
  h := public.erp_sale_snapshot(s);
  ASSERT h->>'total' = '0.30';
  ASSERT (SELECT count(*) FROM jsonb_array_elements(h->'details') line WHERE line->>'lineTotal' = '0.15') = 2;
  ASSERT (SELECT to_jsonb(actor) FROM public.users actor WHERE id=auth.uid()) IS NOT DISTINCT FROM actor_before,
    'Sales fixtures changed the current actor';
END;
$$;

SET LOCAL ROLE authenticated;
DO $$ BEGIN
  -- Even an administrator JWT cannot bypass the RPC via direct PostgREST writes.
  BEGIN
    INSERT INTO public.sale_payment(saleno,payment_date,amount,method,request_id,receipt_no)
    VALUES(current_setting('sales.test.saleno'),CURRENT_DATE,0.01,'cash',gen_random_uuid(),'FORGED');
    RAISE EXCEPTION 'Direct payment insert was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.sale_detail SET unitprice=0.01 WHERE saleno=current_setting('sales.test.saleno');
    RAISE EXCEPTION 'Direct price forgery was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_sale_totals(current_setting('sales.test.saleno'));
    RAISE EXCEPTION 'Private totals helper was exposed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM stamp FROM public.sale LIMIT 1;
    RAISE EXCEPTION 'Direct stamp read was exposed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
