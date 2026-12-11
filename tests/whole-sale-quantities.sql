-- Disposable local PostgreSQL only. Synthetic rows and all mutations roll back.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
DO $$ BEGIN
  ASSERT coalesce(current_setting('erp.test_runtime',true),'') IN
    ('local-native-profile-rls','in-memory-pglite'), 'Disposable local database marker required';
END $$;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  ('f0400000-0000-4000-8000-000000000001','whole-quantity@example.invalid','{"name":"Quantity fixture"}');
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role='superadmin',account_status='active',approved_at=now(),
  password_setup_required=false,password_setup_completed_at=now()
  WHERE id='f0400000-0000-4000-8000-000000000001';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
SELECT set_config('request.jwt.claim.sub','f0400000-0000-4000-8000-000000000001',true);
INSERT INTO public.customer(custno,custname,address,payterm) VALUES('WHOLE-C','Quantity customer','Fixture address','COD');
INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate)
  VALUES('WHOLE-E','Quantity','Employee','O','1980-01-01','2000-01-01');
INSERT INTO public.product(prodcode,description,unit) VALUES('WHOLE-P','Counted laptop','each');
INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES('WHOLE-P',CURRENT_DATE-10,199);

DO $$ DECLARE s text; d uuid; q text; r jsonb; n bigint; before_row jsonb; BEGIN
  r:=public.erp_create_sale(jsonb_build_object('customerCode','WHOLE-C','salespersonId','WHOLE-E','saleDate',CURRENT_DATE::text));
  s:=r->'sale'->>'id';
  FOREACH q IN ARRAY ARRAY['1.2','1.00001','0.000009','0.5'] LOOP
    BEGIN
      PERFORM public.erp_mutate_sale_detail(s,NULL,'add',jsonb_build_object('productCode','WHOLE-P','quantity',q));
      RAISE EXCEPTION 'Fractional quantity was accepted: %',q;
    EXCEPTION WHEN invalid_parameter_value THEN
      ASSERT SQLERRM LIKE '%whole-number%', 'Expected whole-quantity guard';
    END;
    ASSERT NOT EXISTS(SELECT 1 FROM public.sale_detail WHERE saleno=s);
  END LOOP;
  r:=public.erp_mutate_sale_detail(s,NULL,'add','{"productCode":"WHOLE-P","quantity":"2"}');
  SELECT id,to_jsonb(x) INTO d,before_row FROM public.sale_detail x WHERE saleno=s;
  SELECT count(*) INTO n FROM public.audit_log;
  BEGIN
    PERFORM public.erp_mutate_sale_detail(s,d,'edit','{"productCode":"WHOLE-P","quantity":"1.2"}');
    RAISE EXCEPTION 'Fractional edit was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ASSERT (SELECT to_jsonb(x) FROM public.sale_detail x WHERE id=d)=before_row;
  ASSERT (SELECT count(*) FROM public.audit_log)=n, 'Rejected edit left an audit';
  ASSERT (SELECT total FROM public.erp_sale_totals(s))=398;
  -- Sole owner-only fixture setup simulates a pre-migration fractional row.
  -- No production importer bypass or application setting is introduced.
  ALTER TABLE public.sale_detail DISABLE TRIGGER erp_whole_sale_quantity;
  UPDATE public.sale_detail SET quantity=1.2 WHERE id=d;
  ALTER TABLE public.sale_detail ENABLE TRIGGER erp_whole_sale_quantity;
  SELECT to_jsonb(x) INTO before_row FROM public.sale_detail x WHERE id=d;
  PERFORM public.erp_mutate_sale_detail(s,d,'delete','{}');
  PERFORM public.erp_mutate_sale_detail(s,d,'restore','{}');
  ASSERT (SELECT quantity FROM public.sale_detail WHERE id=d)=1.2, 'Historical quantity was rewritten';
  ASSERT (SELECT unitprice FROM public.sale_detail WHERE id=d)=(before_row->>'unitprice')::numeric;
  ASSERT (SELECT total FROM public.erp_sale_totals(s))=238.80, 'Historical arithmetic changed';
END $$;
ROLLBACK;
