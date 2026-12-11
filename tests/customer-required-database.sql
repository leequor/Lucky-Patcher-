-- Disposable PostgreSQL only. All rows/audits are rolled back.
BEGIN;
SELECT set_config('request.jwt.claim.sub', :'catalogue_admin_id', true);
-- Model an unchanged imported fact; this trigger change rolls back with fixture.
ALTER TABLE public.customer DISABLE TRIGGER zz_catalogue_guard;
INSERT INTO public.customer(custno,custname,address,payterm) VALUES('RQLEGACY','Historical customer',NULL,NULL);
ALTER TABLE public.customer ENABLE TRIGGER zz_catalogue_guard;
SET LOCAL ROLE authenticated;
DO $$
DECLARE sample jsonb; changed integer;
BEGIN
  INSERT INTO public.customer(custno,custname,address,payterm) VALUES('RQVALID','Required fields fixture','Fixture address','COD');
  FOR sample IN SELECT value FROM jsonb_array_elements('[
    {"address":null,"payterm":"COD"},{"address":"   ","payterm":"COD"},
    {"address":"Fixture address","payterm":null},{"address":"Fixture address","payterm":"   "}
  ]'::jsonb) LOOP
    BEGIN
      INSERT INTO public.customer(custno,custname,address,payterm)
        VALUES('RQINVALID','Required fields fixture',sample->>'address',sample->>'payterm');
      RAISE EXCEPTION 'Authenticated direct INSERT accepted missing required fields.';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE public.customer SET address=sample->>'address',payterm=sample->>'payterm' WHERE custno='RQVALID';
      GET DIAGNOSTICS changed=ROW_COUNT;
      ASSERT changed=1,'Direct UPDATE fixture must reach the guarded row.';
      RAISE EXCEPTION 'Authenticated direct UPDATE accepted missing required fields.';
    EXCEPTION WHEN check_violation THEN NULL; END;
    ASSERT (SELECT address='Fixture address' AND payterm='COD' FROM public.customer WHERE custno='RQVALID');
  END LOOP;
  UPDATE public.customer SET custname=custname WHERE custno='RQLEGACY';
  PERFORM public.soft_delete_customer('RQLEGACY');
  PERFORM public.restore_customer('RQLEGACY');
  ASSERT (SELECT address IS NULL AND payterm IS NULL FROM public.customer WHERE custno='RQLEGACY'),
    'No-op/lifecycle changes must preserve historical missing fields.';
  BEGIN
    UPDATE public.customer SET custname='Edited historical customer' WHERE custno='RQLEGACY';
    RAISE EXCEPTION 'Direct edit accepted missing historical fields.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.customer SET address='Corrected address',payterm='COD' WHERE custno='RQLEGACY';
  ASSERT (SELECT address='Corrected address' AND payterm='COD' FROM public.customer WHERE custno='RQLEGACY');
END $$;
ROLLBACK;
