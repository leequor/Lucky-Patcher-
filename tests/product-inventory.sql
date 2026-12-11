-- Disposable local database only, after the current chain through 144000.
-- psql -X -v ON_ERROR_STOP=1 -v actor_uuid=<active-admin-auth-uuid> -f tests/product-inventory.sql
-- Uses existing local actor. All fixture products, counts, movements and audits roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  ASSERT current_setting('hope.local_fixture',true)='on','Inventory fixture requires an explicitly marked disposable local database';
  ASSERT current_setting('plpgsql.check_asserts')='on','Inventory fixture requires enabled assertions';
END $$;
SELECT set_config('request.jwt.claim.sub', :'actor_uuid', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', :'actor_uuid', 'role', 'authenticated')::text, true);
DO $$ BEGIN ASSERT public.erp_catalogue_can_manage_deleted('products.edit'),'Provide a local active administrator'; END $$;

INSERT INTO public.customer(custno,custname,address,payterm) VALUES('INVQA1','Inventory QA','Synthetic local address','Net 30');
INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate)
  VALUES('INVQA1','Inventory','QA','M','1980-01-01','2000-01-01');
INSERT INTO public.product(prodcode,description,unit) VALUES('INVQA1','Counted stock QA','piece'),('INVQA2','Unknown stock QA','piece');
INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES('INVQA1',CURRENT_DATE-1,199),('INVQA2',CURRENT_DATE-1,1);

DO $$
DECLARE v_sale text; v_other text; v_line uuid; v_old uuid; v_result jsonb; v_before jsonb; v_version bigint; v_audits bigint;
  v_history jsonb; v_financial jsonb; v_audit_rows jsonb; v_report text;
BEGIN
  ASSERT (public.erp_catalogue_list('product','INVQA1')->'records'->0->'stockOnHand')='null'::jsonb,'Unknown stock became zero';
  ASSERT (public.erp_catalogue_list('product','INVQA1')->'records'->0->'stockVersion')='null'::jsonb;
  v_sale:=public.erp_create_sale(jsonb_build_object('customerCode','INVQA1','salespersonId','INVQA1','saleDate',CURRENT_DATE::text))->'sale'->>'id';
  v_other:=public.erp_create_sale(jsonb_build_object('customerCode','INVQA1','salespersonId','INVQA1','saleDate',CURRENT_DATE::text))->'sale'->>'id';
  -- Historic sales with no known count must never be retroactively deducted.
  PERFORM public.erp_mutate_sale_detail(v_other,NULL,'add','{"productCode":"INVQA1","quantity":"3"}');
  SELECT id INTO v_old FROM public.sale_detail WHERE saleno=v_other AND prodcode='INVQA1';
  ASSERT NOT EXISTS(SELECT 1 FROM public.product_stock WHERE prodcode='INVQA1');
  SELECT to_jsonb(d) INTO v_before FROM public.sale_detail d WHERE id=v_old;
  v_result:=public.erp_set_product_stock('INVQA1','5',NULL,'Opening physical count');
  ASSERT v_result->>'stockOnHand'='5'; ASSERT v_result->>'stockVersion'='1';
  ASSERT (SELECT to_jsonb(d) FROM public.sale_detail d WHERE id=v_old)=v_before,'Counting altered historical sale data';
  ASSERT NOT EXISTS(SELECT 1 FROM public.product_stock_allocation WHERE detail_id=v_old),'Counting invented historical allocation';
  ASSERT (public.erp_catalogue_list('product','INVQA1')->'records'->0->>'stockOnHand')='5';
  BEGIN
    PERFORM public.erp_set_product_stock('INVQA1','9',NULL,'Stale opening count');
    RAISE EXCEPTION 'Stale stock initialization was accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN
    PERFORM public.erp_set_product_stock('INVQA1','1.5',1,'Fractional count');
    RAISE EXCEPTION 'Fractional stock count accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=5;

  PERFORM public.erp_mutate_sale_detail(v_sale,NULL,'add','{"productCode":"INVQA1","quantity":"2"}');
  SELECT id INTO v_line FROM public.sale_detail WHERE saleno=v_sale AND prodcode='INVQA1';
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=3;
  ASSERT (SELECT quantity FROM public.product_stock_allocation WHERE detail_id=v_line)=2;
  ASSERT (SELECT total FROM public.erp_sale_totals(v_sale))=398,'Inventory changed sale money';
  SELECT version INTO v_version FROM public.product_stock WHERE prodcode='INVQA1';
  SELECT count(*) INTO v_audits FROM public.audit_log WHERE entity_type='product_stock';
  BEGIN
    PERFORM public.erp_mutate_sale_detail(v_sale,v_line,'edit','{"productCode":"INVQA1","quantity":"6"}');
    RAISE EXCEPTION 'Insufficient stock was oversold';
  EXCEPTION WHEN check_violation THEN NULL; END;
  ASSERT (SELECT quantity FROM public.sale_detail WHERE id=v_line)=2,'Insufficient edit altered sale';
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=3;
  ASSERT (SELECT version FROM public.product_stock WHERE prodcode='INVQA1')=v_version;
  ASSERT (SELECT count(*) FROM public.audit_log WHERE entity_type='product_stock')=v_audits,'Failed allocation leaked audit';
  PERFORM public.erp_mutate_sale_detail(v_sale,v_line,'edit','{"productCode":"INVQA1","quantity":"1"}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=4;
  PERFORM public.erp_mutate_sale_detail(v_sale,v_line,'delete','{}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=5;
  ASSERT (SELECT quantity=0 AND restore_quantity=1 FROM public.product_stock_allocation WHERE detail_id=v_line);
  PERFORM public.erp_mutate_sale_detail(v_sale,v_line,'restore','{}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=4;
  ASSERT (SELECT quantity FROM public.product_stock_allocation WHERE detail_id=v_line)=1;

  -- Historical line delete/restore returns and consumes no unallocated units.
  PERFORM public.erp_mutate_sale_detail(v_other,v_old,'delete','{}');
  PERFORM public.erp_mutate_sale_detail(v_other,v_old,'restore','{}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=4,'Historical restore consumed pre-count units';
  PERFORM public.erp_mutate_sale_detail(v_other,v_old,'edit','{"productCode":"INVQA1","quantity":"4"}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=3,'Historical edit failed to consume only added delta';
  ASSERT (SELECT quantity FROM public.product_stock_allocation WHERE detail_id=v_old)=1;
  PERFORM public.erp_mutate_sale_detail(v_other,v_old,'delete','{}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=4,'Historical deletion released pre-count units';
  PERFORM public.erp_mutate_sale_detail(v_other,v_old,'restore','{}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=3;

  -- Stamps/repricing must leave allocation/provenance unchanged.
  SELECT to_jsonb(a) INTO v_before FROM public.product_stock_allocation a WHERE detail_id=v_old;
  SELECT version INTO v_version FROM public.product_stock WHERE prodcode='INVQA1';
  PERFORM public.erp_update_sale(v_other,jsonb_build_object('customerCode','INVQA1','salespersonId','INVQA1','saleDate',(CURRENT_DATE-1)::text));
  ASSERT (SELECT to_jsonb(a) FROM public.product_stock_allocation a WHERE detail_id=v_old)=v_before;
  ASSERT (SELECT version FROM public.product_stock WHERE prodcode='INVQA1')=v_version;
  BEGIN
    PERFORM public.erp_set_product_stock('INVQA1','7',1,'Stale count after movements');
    RAISE EXCEPTION 'Stale count overwrote intervening sale movements';
  EXCEPTION WHEN serialization_failure THEN NULL; END;

  -- Product changes release old recorded allocation and consume the new product.
  PERFORM public.erp_mutate_sale_detail(v_sale,v_line,'edit','{"productCode":"INVQA2","quantity":"2"}');
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=4;
  ASSERT NOT EXISTS(SELECT 1 FROM public.product_stock WHERE prodcode='INVQA2');
  PERFORM public.erp_set_product_stock('INVQA2','0',NULL,'Explicit zero count');
  ASSERT (public.erp_catalogue_list('product','INVQA2')->'records'->0->>'stockOnHand')='0';
  BEGIN
    PERFORM public.erp_mutate_sale_detail(v_other,NULL,'add','{"productCode":"INVQA2","quantity":"1"}');
    RAISE EXCEPTION 'Explicit zero inventory was sold';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO public.product(prodcode,description,unit) VALUES('INVQA3','Unknown archived stock QA','piece');
  INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES('INVQA3',CURRENT_DATE-1,2);
  PERFORM public.erp_mutate_sale_detail(v_sale,NULL,'add','{"productCode":"INVQA3","quantity":"1"}');
  SELECT id INTO v_line FROM public.sale_detail WHERE saleno=v_sale AND prodcode='INVQA3';
  SELECT to_jsonb(d) INTO v_before FROM public.sale_detail d WHERE id=v_line;
  ASSERT (public.soft_delete_product('INVQA3')->>'success')::boolean;
  BEGIN
    PERFORM public.erp_mutate_sale_detail(v_sale,v_line,'edit','{"productCode":"INVQA3","quantity":"2"}');
    RAISE EXCEPTION 'Archived product with unknown stock accepted added sale units';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  ASSERT (SELECT to_jsonb(d) FROM public.sale_detail d WHERE id=v_line)=v_before,'Rejected archived quantity edit changed sale data';
  ASSERT NOT EXISTS(SELECT 1 FROM public.product_stock WHERE prodcode='INVQA3');
  PERFORM public.erp_mutate_sale_detail(v_sale,v_line,'delete','{}');

  -- Archive is reversible even with active prices and existing sale lines.
  SELECT jsonb_build_object(
    'headers',(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.saleno) FROM public.sale s WHERE s.saleno IN(v_sale,v_other)),
    'lines',(SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id) FROM public.sale_detail d WHERE d.saleno IN(v_sale,v_other)),
    'prices',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.effdate) FROM public.pricehist p WHERE p.prodcode='INVQA1'),
    'stock',(SELECT to_jsonb(s) FROM public.product_stock s WHERE s.prodcode='INVQA1'),
    'allocations',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.detail_id) FROM public.product_stock_allocation a WHERE a.prodcode='INVQA1'),
    'saleTotals',jsonb_build_array((SELECT to_jsonb(t) FROM public.erp_sale_totals(v_sale) t),(SELECT to_jsonb(t) FROM public.erp_sale_totals(v_other) t)))
    INTO v_history;
  SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) INTO v_audit_rows FROM public.audit_log a;
  v_financial:='{}'::jsonb;
  FOREACH v_report IN ARRAY ARRAY['top-customers','top-sales','balances-transactions','balances-customers'] LOOP
    v_financial:=v_financial||jsonb_build_object(v_report,public.erp_report_data(v_report)->'rows');
  END LOOP;
  ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_report_data('top-products')->'rows') r WHERE r->>'code'='INVQA1');
  SELECT to_jsonb(d) INTO v_before FROM public.sale_detail d WHERE id=v_old;
  ASSERT (public.soft_delete_product('INVQA1')->>'success')::boolean,'Product with history could not be archived';
  ASSERT (SELECT to_jsonb(d) FROM public.sale_detail d WHERE id=v_old)=v_before,'Archive rewrote sale history';
  ASSERT EXISTS(SELECT 1 FROM public.pricehist WHERE prodcode='INVQA1' AND NOT is_deleted),'Archive deleted price history';
  ASSERT jsonb_build_object(
    'headers',(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.saleno) FROM public.sale s WHERE s.saleno IN(v_sale,v_other)),
    'lines',(SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id) FROM public.sale_detail d WHERE d.saleno IN(v_sale,v_other)),
    'prices',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.effdate) FROM public.pricehist p WHERE p.prodcode='INVQA1'),
    'stock',(SELECT to_jsonb(s) FROM public.product_stock s WHERE s.prodcode='INVQA1'),
    'allocations',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.detail_id) FROM public.product_stock_allocation a WHERE a.prodcode='INVQA1'),
    'saleTotals',jsonb_build_array((SELECT to_jsonb(t) FROM public.erp_sale_totals(v_sale) t),(SELECT to_jsonb(t) FROM public.erp_sale_totals(v_other) t)))
    =v_history,'Archive changed preserved sale, price, allocation or financial data';
  ASSERT (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM public.audit_log a) @> v_audit_rows,'Archive changed existing audit history';
  ASSERT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='product' AND entity_id='INVQA1' AND action='delete'),'Archive omitted its new audit action';
  FOREACH v_report IN ARRAY ARRAY['top-customers','top-sales','balances-transactions','balances-customers'] LOOP
    ASSERT public.erp_report_data(v_report)->'rows'=v_financial->v_report,'Archive changed a historical financial report';
  END LOOP;
  -- Existing Top Products policy ranks active catalogue products only. Financial
  -- reports above retain the saved sale amounts regardless of product archive.
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_report_data('top-products')->'rows') r WHERE r->>'code'='INVQA1');
  BEGIN
    PERFORM public.erp_mutate_sale_detail(v_sale,NULL,'add','{"productCode":"INVQA1","quantity":"1"}');
    RAISE EXCEPTION 'Archived product accepted a new sale line';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_catalogue_price_write('add','INVQA1',NULL,'200',CURRENT_DATE::text);
    RAISE EXCEPTION 'Archived product accepted a new price';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  ASSERT (public.restore_product('INVQA1')->>'success')::boolean;
  ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_report_data('top-products')->'rows') r WHERE r->>'code'='INVQA1'),'Restore omitted the original product ranking';
  ASSERT (SELECT unitprice FROM public.get_product_price_as_of('INVQA1',CURRENT_DATE))=199;
  ASSERT (SELECT on_hand FROM public.product_stock WHERE prodcode='INVQA1')=4;
  ASSERT (public.erp_catalogue_list('product','INVQA1')->'records'->0->>'stamp') LIKE 'RESTORE %';
  BEGIN
    PERFORM public.soft_delete_customer('INVQA1');
    RAISE EXCEPTION 'Customer guard was relaxed with product archive';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  ASSERT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='product_stock' AND entity_id='INVQA1' AND action='count');
  ASSERT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='product_stock' AND entity_id='INVQA1' AND action='sale_allocate');
  ASSERT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='product_stock' AND entity_id='INVQA1' AND action='sale_release');
  ASSERT NOT has_table_privilege('authenticated','public.product_stock','UPDATE');
  ASSERT NOT has_table_privilege('authenticated','public.product_stock_allocation','INSERT');
  ASSERT NOT has_function_privilege('authenticated','public.erp_product_stock_move(text,bigint,uuid,text)','EXECUTE');
END;
$$;
-- The setup identity is synthetic fixture state only, restored by outer rollback.
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES('f1440000-0000-4000-8000-000000000001','inventory-reader@example.invalid','{"name":"Inventory Reader"}');
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET account_status='active',password_setup_required=false
  WHERE id='f1440000-0000-4000-8000-000000000001';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
INSERT INTO public.user_rights(user_id,right_code) VALUES
  ('f1440000-0000-4000-8000-000000000001','products.view'),('f1440000-0000-4000-8000-000000000001','products.edit');
UPDATE public.user_modules SET enabled=true WHERE user_id='f1440000-0000-4000-8000-000000000001' AND module_code='products';
SELECT set_config('request.jwt.claim.sub','f1440000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"f1440000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (public.erp_catalogue_list('product','INVQA1')->'records'->0->>'stockOnHand')='4','Ordinary product viewer cannot see safe inventory count';
  ASSERT NOT ((public.erp_catalogue_list('product','INVQA1')->'records'->0) ? 'stamp');
  BEGIN
    PERFORM public.erp_set_product_stock('INVQA1','99',NULL,'Ordinary editor attempt');
    RAISE EXCEPTION 'Ordinary product editor adjusted inventory';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- The API role can read safe count projection, never write allocation tables.
SELECT set_config('request.jwt.claim.sub', :'actor_uuid', true);
SELECT set_config('request.jwt.claims', json_build_object('sub', :'actor_uuid', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (public.erp_catalogue_list('product','INVQA1')->'records'->0->>'stockOnHand')='4';
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT set_config('request.jwt.claims','{}',true);
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_set_product_stock('INVQA1','999',NULL,'Anonymous attempt');
    RAISE EXCEPTION 'Anonymous stock adjustment accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
