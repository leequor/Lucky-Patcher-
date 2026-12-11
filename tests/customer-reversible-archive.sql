-- Disposable local PostgreSQL only. Apply the migration chain, then run with:
-- psql -X -v ON_ERROR_STOP=1 -f tests/customer-reversible-archive.sql
-- Synthetic records, payments and audit rows all roll back.
BEGIN;
SET LOCAL plpgsql.check_asserts=on;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $$ BEGIN
  ASSERT current_database() LIKE 'erp_archive_test%'
    AND inet_server_addr()='127.0.0.1'::inet
    AND current_setting('erp.test_runtime',true)='local-native-archives',
    'Use the isolated local archive fixture database';
END $$;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('f0700000-0000-4000-8000-000000000001','archive-owner@example.invalid','{"name":"Archive owner"}'),
 ('f0700000-0000-4000-8000-000000000002','archive-reader@example.invalid','{"name":"Archive reader"}');
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role=CASE right(id::text,1) WHEN '1' THEN 'superadmin' ELSE 'user' END,
 account_status='active',approved_at=now(),password_setup_required=false,password_setup_completed_at=now()
 WHERE id::text LIKE 'f0700000-%';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
SELECT set_config('request.jwt.claim.sub','f0700000-0000-4000-8000-000000000001',true);
INSERT INTO public.user_rights(user_id,right_code) VALUES
 ('f0700000-0000-4000-8000-000000000002','sales.view'),
 ('f0700000-0000-4000-8000-000000000002','sales.add');
UPDATE public.user_modules SET enabled=true
 WHERE user_id='f0700000-0000-4000-8000-000000000002' AND module_code='sales';
INSERT INTO public.customer(custno,custname,address,payterm)
 VALUES('ARCHC001','Archive customer','Synthetic fixture address','COD');
INSERT INTO public.product(prodcode,description,unit) VALUES('ARCHP001','Archive product','piece');
SELECT public.erp_catalogue_price_write('add','ARCHP001',NULL,'20.00',(CURRENT_DATE-10)::text);
SELECT public.save_employee_profile(NULL,'{"empno":"ARCHE001","firstname":"Archive","lastname":"Seller","gender":"O","birthdate":"1980-01-01","hiredate":"2000-01-01"}');
SELECT public.erp_set_product_stock('ARCHP001','10',NULL,'Opening physical fixture count');
CREATE TEMP TABLE archive_sale(id text PRIMARY KEY);
DO $$ DECLARE s text; BEGIN
 s:=public.erp_create_sale(jsonb_build_object('customerCode','ARCHC001','salespersonId','ARCHE001','saleDate',(CURRENT_DATE-1)::text))->'sale'->>'id';
 INSERT INTO archive_sale VALUES(s);
 PERFORM public.erp_mutate_sale_detail(s,NULL,'add','{"productCode":"ARCHP001","quantity":"2"}');
 PERFORM public.erp_record_sale_payment(s,jsonb_build_object('paymentDate',CURRENT_DATE::text,'amount','5.00',
   'method','cash','reference','ARCHIVE-FIRST','requestId','f0700000-0000-4000-8000-000000000010'));
END $$;
CREATE TEMP TABLE archive_before AS SELECT
 (SELECT to_jsonb(c)-ARRAY['is_deleted','stamp'] FROM public.customer c WHERE custno='ARCHC001') customer,
 (SELECT jsonb_agg(to_jsonb(s)) FROM public.sale s WHERE saleno IN(SELECT id FROM archive_sale)) sales,
 (SELECT jsonb_agg(to_jsonb(d)) FROM public.sale_detail d WHERE saleno IN(SELECT id FROM archive_sale)) details,
 (SELECT jsonb_agg(to_jsonb(p)) FROM public.sale_payment p WHERE saleno IN(SELECT id FROM archive_sale)) payments,
 (SELECT jsonb_agg(to_jsonb(p)) FROM public.pricehist p WHERE prodcode='ARCHP001') prices,
 (SELECT jsonb_agg(to_jsonb(s)) FROM public.product_stock s WHERE prodcode='ARCHP001') stock,
 (SELECT jsonb_agg(to_jsonb(s)) FROM public.product_stock_allocation s WHERE prodcode='ARCHP001') allocations,
 (SELECT to_jsonb(t) FROM public.erp_sale_totals((SELECT id FROM archive_sale)) t) totals,
 (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM public.audit_log a) audits,
 jsonb_build_object('top-customers',public.erp_report_data('top-customers')->'rows',
   'top-sales',public.erp_report_data('top-sales')->'rows',
   'balances-customers',public.erp_report_data('balances-customers')->'rows',
   'balances-transactions',public.erp_report_data('balances-transactions')->'rows') reports;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 ASSERT (public.soft_delete_customer('ARCHC001')->>'success')::boolean,
   'A customer with retained sales and payments must archive';
 ASSERT (public.erp_catalogue_list('customer','ARCHC001','','active',1,20)->>'total')::integer=0;
 ASSERT (public.erp_catalogue_list('customer','ARCHC001','','deleted',1,20)->>'total')::integer=1;
 BEGIN
   PERFORM public.erp_create_sale(jsonb_build_object('customerCode','ARCHC001','salespersonId','ARCHE001','saleDate',CURRENT_DATE::text));
   RAISE EXCEPTION 'Archived customer accepted a new sale';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   INSERT INTO public.customer(custno,custname,address,payterm) VALUES('ARCHC001','Replacement','Different address','COD');
   RAISE EXCEPTION 'Archived customer identity was reused';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ DECLARE b record; report text; BEGIN
 SELECT * INTO b FROM archive_before;
 ASSERT (SELECT to_jsonb(c)-ARRAY['is_deleted','stamp'] FROM public.customer c WHERE custno='ARCHC001')=b.customer;
 ASSERT (SELECT jsonb_agg(to_jsonb(s)) FROM public.sale s WHERE saleno IN(SELECT id FROM archive_sale))=b.sales;
 ASSERT (SELECT jsonb_agg(to_jsonb(d)) FROM public.sale_detail d WHERE saleno IN(SELECT id FROM archive_sale))=b.details;
 ASSERT (SELECT jsonb_agg(to_jsonb(p)) FROM public.sale_payment p WHERE saleno IN(SELECT id FROM archive_sale))=b.payments;
 ASSERT (SELECT jsonb_agg(to_jsonb(p)) FROM public.pricehist p WHERE prodcode='ARCHP001')=b.prices;
 ASSERT (SELECT jsonb_agg(to_jsonb(s)) FROM public.product_stock s WHERE prodcode='ARCHP001')=b.stock;
 ASSERT (SELECT jsonb_agg(to_jsonb(s)) FROM public.product_stock_allocation s WHERE prodcode='ARCHP001')=b.allocations;
 ASSERT (SELECT to_jsonb(t) FROM public.erp_sale_totals((SELECT id FROM archive_sale)) t)=b.totals;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.audits) a WHERE NOT EXISTS(
   SELECT 1 FROM public.audit_log current WHERE to_jsonb(current)=a)), 'Archive rewrote prior audits';
 ASSERT (SELECT count(*) FROM public.audit_log WHERE entity_type='customer' AND entity_id='ARCHC001' AND action='delete')=1;
  FOREACH report IN ARRAY ARRAY['top-customers','top-sales','balances-customers','balances-transactions'] LOOP
    ASSERT public.erp_report_data(report)->'rows'=b.reports->report,
      'Customer archive changed retained financial report rows';
  END LOOP;
  BEGIN
    INSERT INTO public.sale(saleno,custno,saledate) VALUES('ARCH-DENIED','ARCHC001',CURRENT_DATE);
    RAISE EXCEPTION 'Catalogue guard accepted a new sale for an archived customer';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='An active catalogue parent is required.'; END;
  BEGIN
    UPDATE public.sale SET saledate=saledate-1 WHERE saleno IN(SELECT id FROM archive_sale);
    RAISE EXCEPTION 'Catalogue guard accepted a header edit for an archived customer';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='An active catalogue parent is required.'; END;
END $$;
-- Existing debt remains collectible after archiving the customer; no new sale.
GRANT SELECT ON archive_sale TO authenticated;
SET LOCAL ROLE authenticated;
DO $$ DECLARE s text; p jsonb; r jsonb; BEGIN
 SELECT id INTO s FROM archive_sale;
  p:=jsonb_build_object('paymentDate',CURRENT_DATE::text,'amount','35.00','method','cash','reference','ARCHIVE-FINAL',
    'requestId','f0700000-0000-4000-8000-000000000011');
  PERFORM set_config('request.jwt.claim.sub','f0700000-0000-4000-8000-000000000002',true);
  r:=public.erp_record_sale_payment(s,p);
  ASSERT (r->>'success')::boolean, 'An archived customer prevented collection of existing debt';
  ASSERT public.erp_record_sale_payment(s,p)->>'receiptNumber'=r->>'receiptNumber', 'Payment retry changed its receipt';
  ASSERT (public.erp_record_sale_payment(s,p)->>'replayed')::boolean;
  BEGIN
    PERFORM public.erp_record_sale_payment(s,p||jsonb_build_object('amount','34.00'));
    RAISE EXCEPTION 'Changed payment values reused the original request ID';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_record_sale_payment(s,p||jsonb_build_object('amount','0.01','requestId','f0700000-0000-4000-8000-000000000012'));
    RAISE EXCEPTION 'Overpayment was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','f0700000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.erp_sale_lifecycle(s,false); RAISE EXCEPTION 'Paid sale protection was removed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  ASSERT (public.restore_customer('ARCHC001')->>'success')::boolean;
  ASSERT (public.erp_catalogue_list('customer','ARCHC001','','active',1,20)->>'total')::integer=1;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.sale_payment WHERE saleno IN(SELECT id FROM archive_sale))=2;
  ASSERT (SELECT stamp_actor FROM public.sale_payment WHERE request_id='f0700000-0000-4000-8000-000000000011')='f0700000-0000-4000-8000-000000000002'::uuid,
    'Existing debt must be collectible by a different authorized cashier';
 ASSERT (SELECT balance FROM public.erp_sale_totals((SELECT id FROM archive_sale)))=0;
 ASSERT (SELECT to_jsonb(c)-ARRAY['is_deleted','stamp'] FROM public.customer c WHERE custno='ARCHC001')=(SELECT customer FROM archive_before);
 ASSERT NOT (SELECT is_deleted FROM public.customer WHERE custno='ARCHC001');
END $$;
-- Actual database privileges and rights still protect both lifecycle actions.
SELECT set_config('request.jwt.claim.sub','f0700000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM public.soft_delete_customer('ARCHC001'); RAISE EXCEPTION 'Missing archive right accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.restore_customer('ARCHC001'); RAISE EXCEPTION 'Missing restore right accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.customer WHERE custno='ARCHC001'; RAISE EXCEPTION 'Physical deletion accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
