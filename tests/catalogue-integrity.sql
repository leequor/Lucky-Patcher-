-- DEFERRED: run only on a disposable integrated DB, never the hosted project.
-- psql -X -v ON_ERROR_STOP=1 -v catalogue_admin_id=<active-admin-uuid> \
--   -v catalogue_user_id=<active-user-with-product-and-price-view-uuid> \
--   -f tests/catalogue-integrity.sql
-- Uses existing test identities; every fixture and audit row is rolled back.
BEGIN;
SELECT set_config('request.jwt.claim.sub', :'catalogue_admin_id', true);

DO $$
DECLARE v_result jsonb; v_count bigint; v_date text := CURRENT_DATE::text;
BEGIN
  IF NOT public.erp_catalogue_can_manage_deleted('products.view') THEN
    RAISE EXCEPTION 'Supply an active administrator test identity.';
  END IF;
  ASSERT NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.pricehist'::regclass AND conname IN ('unitp_ck','pricehist_unitprice_check')),
    'Positive-only price constraints must be replaced.';
  IF EXISTS (SELECT 1 FROM public.product WHERE prodcode = 'CATQA1')
     OR EXISTS (SELECT 1 FROM public.customer WHERE custno = 'CATQA00001') THEN
    RAISE EXCEPTION 'Reserved disposable fixture codes are already present.';
  END IF;
  INSERT INTO public.customer(custno,custname,address,payterm)
    VALUES('CATQA00001',repeat('N',100),repeat('A',200),'Net 15');
  INSERT INTO public.product(prodcode,description,unit) VALUES('CATQA1',repeat('P',200),'each');
  v_result := public.erp_catalogue_list('customer','CATQA00001','Net 15','all',1,20);
  ASSERT (v_result->>'total')::integer = 1;
  ASSERT (v_result->'counts'->>'all')::integer = 1;
  ASSERT (v_result->'counts'->>'active')::integer = 1;
  ASSERT (v_result->'counts'->>'deleted')::integer = 0;
  ASSERT jsonb_array_length(v_result->'records') = 1;
  -- A missing price has no row; a stored zero is a real current price (R02).
  ASSERT (SELECT count(*) = 0 FROM public.get_product_price_as_of('CATQA1',CURRENT_DATE));
  PERFORM public.erp_catalogue_price_write('add','CATQA1',NULL,'0',(CURRENT_DATE - 10)::text);
  ASSERT (SELECT unitprice = 0 FROM public.product_current_price WHERE prodcode = 'CATQA1');
  PERFORM public.erp_catalogue_price_write('add','CATQA1',NULL,'12.50',v_date);
  PERFORM public.erp_catalogue_price_write('add','CATQA1',NULL,'9999999999.99',(CURRENT_DATE + 10)::text);
  ASSERT (SELECT unitprice = 12.50 FROM public.get_product_price_as_of('CATQA1',CURRENT_DATE));
  ASSERT (SELECT unitprice = 0 FROM public.get_product_price_as_of('CATQA1',CURRENT_DATE - 1));
  ASSERT (SELECT unitprice = 9999999999.99 FROM public.get_product_price_as_of('CATQA1',CURRENT_DATE + 10));
  ASSERT (SELECT unitprice = 12.50 FROM public.product_current_price WHERE prodcode = 'CATQA1');
  BEGIN
    PERFORM public.erp_catalogue_price_write('add','CATQA1',NULL,'1.001',(CURRENT_DATE + 11)::text);
    RAISE EXCEPTION 'Excess decimal precision was accepted.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_catalogue_price_write('add','CATQA1',NULL,'-0.01',(CURRENT_DATE + 11)::text);
    RAISE EXCEPTION 'Negative price was accepted.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_catalogue_price_write('add','CATQA1',NULL,'1','2026-02-30');
    RAISE EXCEPTION 'Impossible calendar day was accepted.';
  EXCEPTION WHEN datetime_field_overflow THEN NULL; END;
  BEGIN
    PERFORM public.erp_catalogue_price_write('add','CATQA1',NULL,'1',v_date);
    RAISE EXCEPTION 'Duplicate day was accepted.';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  ASSERT (public.soft_delete_product('CATQA1')->>'success')::boolean,
    'Product archive must preserve existing price history without blocking';
  ASSERT EXISTS (SELECT 1 FROM public.pricehist WHERE prodcode='CATQA1' AND NOT is_deleted),
    'Archive deleted existing prices';
  ASSERT (public.restore_product('CATQA1')->>'success')::boolean;
  PERFORM public.erp_catalogue_price_write('delete','CATQA1',v_date);
  ASSERT (SELECT unitprice = 0 FROM public.get_product_price_as_of('CATQA1',CURRENT_DATE));
  v_result := public.erp_catalogue_list('price',p_status := 'deleted',p_parent := 'CATQA1');
  ASSERT jsonb_array_length(v_result->'records') = 1;
  ASSERT (v_result->'records'->0) ? 'stamp';
  PERFORM public.erp_catalogue_price_write('restore','CATQA1',v_date);
  SELECT count(*) INTO v_count FROM public.audit_log WHERE entity_type = 'product_price' AND entity_id = 'CATQA1:' || v_date;
  BEGIN
    PERFORM public.erp_catalogue_price_write('restore','CATQA1',v_date);
    RAISE EXCEPTION 'An active-day restore collision was accepted.';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  ASSERT (SELECT count(*) = v_count FROM public.audit_log WHERE entity_type = 'product_price' AND entity_id = 'CATQA1:' || v_date);
  ASSERT (SELECT unitprice = 12.50 FROM public.get_product_price_as_of('CATQA1',CURRENT_DATE));
  SELECT count(*) INTO v_count FROM public.audit_log WHERE entity_type = 'product' AND entity_id = 'CATQA1';
  UPDATE public.product SET description = description WHERE prodcode = 'CATQA1';
  ASSERT (SELECT count(*) = v_count FROM public.audit_log WHERE entity_type = 'product' AND entity_id = 'CATQA1');
  PERFORM public.erp_catalogue_price_write('delete','CATQA1',(CURRENT_DATE - 10)::text);
  PERFORM public.erp_catalogue_price_write('delete','CATQA1',v_date);
  PERFORM public.erp_catalogue_price_write('delete','CATQA1',(CURRENT_DATE + 10)::text);
  ASSERT (public.soft_delete_product('CATQA1')->>'success')::boolean;
  BEGIN
    PERFORM public.erp_catalogue_price_write('restore','CATQA1',v_date);
    RAISE EXCEPTION 'Price was restored below a deleted parent.';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  ASSERT (public.restore_product('CATQA1')->>'success')::boolean;
  PERFORM public.erp_catalogue_price_write('restore','CATQA1',v_date);
  ASSERT (public.soft_delete_customer('CATQA00001')->>'success')::boolean;
  ASSERT (public.restore_customer('CATQA00001')->>'success')::boolean;
END;
$$;

SELECT set_config('request.jwt.claim.sub', :'catalogue_user_id', true);
DO $$ DECLARE v_result jsonb; v_row jsonb;
BEGIN
  IF public.erp_catalogue_can_manage_deleted('products.view') THEN RAISE EXCEPTION 'Supply an ordinary User identity.'; END IF;
  v_result := public.erp_catalogue_list('price',p_parent := 'CATQA1');
  FOR v_row IN SELECT value FROM jsonb_array_elements(v_result->'records') LOOP
    ASSERT NOT (v_row ?| ARRAY['stamp','status','is_deleted','deleted_at']);
  END LOOP;
  ASSERT NOT (v_result->'counts' ?| ARRAY['deleted','all']);
  BEGIN PERFORM public.erp_catalogue_list('price',p_status := 'all',p_parent := 'CATQA1');
    RAISE EXCEPTION 'Ordinary User enumerated deleted history.';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT NOT has_column_privilege('authenticated','public.product','stamp','SELECT');
  ASSERT NOT has_column_privilege('authenticated','public.customer','is_deleted','SELECT');
  ASSERT NOT has_column_privilege('authenticated','public.pricehist','unitprice','UPDATE');
  ASSERT NOT has_table_privilege('authenticated','public.product','DELETE');
  ASSERT NOT has_table_privilege('authenticated','public.product','TRUNCATE');
END;
$$;
ROLLBACK;
