-- Disposable PostgreSQL only: erp_reference_parity_* on loopback, with
-- SET erp.parity_disposable='yes'. Optional erp.parity_case: counts/payment/legacy.
-- Synthetic identities, business rows and audits all roll back; no real login.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='20s';
DO $$ BEGIN
  ASSERT current_setting('erp.parity_disposable',true)='yes'
    AND current_database() LIKE 'erp_reference_parity_%'
    AND inet_server_addr()=inet '127.0.0.1', 'Use only a fresh local disposable parity database';
END $$;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  ('f0600000-0000-4000-8000-000000000001','parity-owner@example.invalid','{"name":"Parity owner"}'),
  ('f0600000-0000-4000-8000-000000000002','parity-admin@example.invalid','{"name":"Parity admin"}'),
  ('f0600000-0000-4000-8000-000000000003','parity-reader@example.invalid','{"name":"Parity reader"}');
-- Owner fixture setup only, matching the existing disposable domain harness.
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role=CASE right(id::text,1) WHEN '1' THEN 'superadmin' WHEN '2' THEN 'admin' ELSE 'user' END,
  account_status='active',password_setup_required=false,approved_at=now(),password_setup_completed_at=now()
  WHERE id IN ('f0600000-0000-4000-8000-000000000001','f0600000-0000-4000-8000-000000000002','f0600000-0000-4000-8000-000000000003');
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
UPDATE public.user_modules SET enabled=true WHERE user_id='f0600000-0000-4000-8000-000000000003';
INSERT INTO public.user_rights(user_id,right_code) VALUES
  ('f0600000-0000-4000-8000-000000000003','hr.view'),
  ('f0600000-0000-4000-8000-000000000003','sales.view'),
  ('f0600000-0000-4000-8000-000000000003','sales.detailView');
SELECT set_config('request.jwt.claim.sub','f0600000-0000-4000-8000-000000000001',true);

INSERT INTO public.department(deptcode,deptname,is_deleted) VALUES
  ('ZP01','Parity Match Alpha',false),('ZP02','Parity Match Beta',false),('ZP03','Parity Match Deleted',true),
  ('ZP04','Other department',false),('ZP05','Other deleted department',true);
INSERT INTO public.job(jobcode,jobtitle,is_deleted) VALUES
  ('ZP01','Parity Match Alpha',false),('ZP02','Parity Match Beta',false),('ZP03','Parity Match Deleted',true),
  ('ZP04','Other job',false),('ZP05','Other deleted job',true);
INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate,is_deleted) VALUES
  ('ZP01','Parity Match','Alpha','M','1980-01-01','2000-01-01',false),
  ('ZP02','Parity Match','Beta','F','1980-01-01','2000-01-01',false),
  ('ZP03','Parity Match','Deleted','O','1980-01-01','2000-01-01',true),
  ('ZP04','Other','Employee','M','1980-01-01','2000-01-01',false),
  ('ZP05','Other','Deleted employee','F','1980-01-01','2000-01-01',true);
INSERT INTO public.customer(custno,custname,address,payterm) VALUES
  ('ZP01','Parity Match Customer','Fixture address','Net 30'),('ZP02','Other customer','Fixture address','Net 30');
INSERT INTO public.sale(saleno,custno,salesperson_empno,saledate,is_deleted) VALUES
  ('ZP01','ZP01','ZP01',CURRENT_DATE,false),('ZP02','ZP01','ZP02',CURRENT_DATE,false),
  ('ZP03','ZP01','ZP01',CURRENT_DATE,true),('ZP04','ZP02','ZP04',CURRENT_DATE,false),
  ('ZP05','ZP02','ZP04',CURRENT_DATE,true);
INSERT INTO public.product(prodcode,description,unit) VALUES ('ZP01','Parity price','piece');
INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES ('ZP01',CURRENT_DATE-1,10);
SELECT public.erp_mutate_sale_detail('ZP01',NULL,'add','{"productCode":"ZP01","quantity":"2"}');
SELECT public.erp_record_sale_payment('ZP01',jsonb_build_object('paymentDate',CURRENT_DATE::text,
  'amount','1.00','method','cash','requestId','f0600000-0000-4000-8000-000000000011'));
SELECT set_config('parity.payment.metadata',(SELECT jsonb_build_object('isDeleted',is_deleted,'stamp',stamp,
  'stampAction',stamp_action,'stampActor',stamp_actor)::text FROM public.sale_payment
  WHERE request_id='f0600000-0000-4000-8000-000000000011'),true);
-- Synthetic historical row has unknown stamps; never invent import timestamps.
ALTER TABLE public.sale_payment DISABLE TRIGGER erp_sales_stamp;
INSERT INTO public.sale_payment(saleno,payment_date,amount,method,request_id,receipt_no,stamp) VALUES
  ('ZP01',CURRENT_DATE,1,'cash','f0600000-0000-4000-8000-000000000012','PARITY-HISTORIC',NULL),
  ('ZP01',CURRENT_DATE,5,'cash','f0600000-0000-4000-8000-000000000013','PARITY-DELETED',NULL);
ALTER TABLE public.sale_payment ENABLE TRIGGER erp_sales_stamp;
UPDATE public.sale_payment SET is_deleted=true WHERE request_id='f0600000-0000-4000-8000-000000000013';

-- Use the real owner-only import contract to create an unspecified-action fixture.
SELECT set_config('hope.reference_import','6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7',true),
  set_config('hope.reference_target',current_database(),true);
INSERT INTO public.jobhistory(id,empno,jobcode,deptcode,effdate,salary,action) VALUES
  ('f0600000-0000-4000-8000-000000000021','ZP01','ZP01','ZP01','2020-01-01',10,'legacy');
INSERT INTO public.jobhistory(id,empno,jobcode,deptcode,effdate,salary,action,is_deleted) VALUES
  ('f0600000-0000-4000-8000-000000000022','ZP01','ZP01','ZP01','2021-01-01',10,'initial',false),
  ('f0600000-0000-4000-8000-000000000023','ZP02','ZP01','ZP01','2020-01-01',10,'legacy',false),
  ('f0600000-0000-4000-8000-000000000024','ZP01','ZP01','ZP01','2022-01-01',10,'legacy',true);
SELECT set_config('hope.reference_import','',true);

SET LOCAL ROLE authenticated;
DO $$
DECLARE actor text; kind text; state text; r jsonb; r2 jsonb; expected integer; rows_key text;
BEGIN
  IF coalesce(current_setting('erp.parity_case',true),'all') NOT IN ('all','counts') THEN RETURN; END IF;
  FOREACH actor IN ARRAY ARRAY['f0600000-0000-4000-8000-000000000001','f0600000-0000-4000-8000-000000000002'] LOOP
    PERFORM set_config('request.jwt.claim.sub',actor,true);
    FOREACH kind IN ARRAY ARRAY['sales','employees','jobs','departments'] LOOP
      FOREACH state IN ARRAY ARRAY['active','deleted','all'] LOOP
        expected:=CASE state WHEN 'active' THEN 2 WHEN 'deleted' THEN 1 ELSE 3 END;
        r:=CASE kind WHEN 'sales' THEN public.erp_sales_list('Parity Match',state,1,1)
          WHEN 'employees' THEN public.erp_list_employees('Parity Match',state,1,1)
          ELSE public.erp_list_hr_lookups(kind,'Parity Match',state,1,1) END;
        ASSERT r->'counts'='{"active":2,"deleted":1,"all":3}'::jsonb,kind||' counts must precede status and pagination';
        ASSERT (r->>'total')::int=expected AND jsonb_array_length(r->kind)=1,kind||' selected status total/page mismatch';
        r2:=CASE kind WHEN 'sales' THEN public.erp_sales_list('Parity Match',state,9,1)
          WHEN 'employees' THEN public.erp_list_employees('Parity Match',state,9,1)
          ELSE public.erp_list_hr_lookups(kind,'Parity Match',state,9,1) END;
        ASSERT r2->'counts'=r->'counts' AND r2->>'total'=r->>'total' AND r2->kind='[]'::jsonb,
          kind||' out-of-range page lost filtered totals';
      END LOOP;
      r:=CASE kind WHEN 'sales' THEN public.erp_sales_list('No parity match exists','all',1,1)
        WHEN 'employees' THEN public.erp_list_employees('No parity match exists','all',1,1)
        ELSE public.erp_list_hr_lookups(kind,'No parity match exists','all',1,1) END;
      ASSERT r->'counts'='{"active":0,"deleted":0,"all":0}'::jsonb AND r->>'total'='0' AND r->kind='[]'::jsonb,
        kind||' empty search counts mismatch';
    END LOOP;
  END LOOP;
  RAISE NOTICE 'PASS filtered counts: two elevated roles, four lists, three statuses, empty and out-of-range pages';
END $$;

DO $$
DECLARE actor text; r jsonb; item jsonb;
BEGIN
  IF coalesce(current_setting('erp.parity_case',true),'all') NOT IN ('all','payment') THEN RETURN; END IF;
  FOREACH actor IN ARRAY ARRAY['f0600000-0000-4000-8000-000000000001','f0600000-0000-4000-8000-000000000002'] LOOP
    PERFORM set_config('request.jwt.claim.sub',actor,true);
    r:=public.erp_sale_snapshot('ZP01');
    ASSERT jsonb_array_length(r->'payments')=2 AND r->>'paid'='2.00' AND r->>'balance'='18.00', 'Deleted payment changed money/read scope';
    SELECT p INTO item FROM jsonb_array_elements(r->'payments') p WHERE p->>'receiptNumber'='PARITY-HISTORIC';
    ASSERT item ?& ARRAY['isDeleted','stamp','stampAction','stampActor'] AND item->>'isDeleted'='false'
      AND item->'stamp'='null'::jsonb AND item->'stampAction'='null'::jsonb AND item->'stampActor'='null'::jsonb,
      'Historic payment metadata must retain unknown values';
    SELECT p INTO item FROM jsonb_array_elements(r->'payments') p WHERE p->>'receiptNumber'<>'PARITY-HISTORIC';
    ASSERT (item-ARRAY['id','receiptNumber','paymentDate','amount','method','reference'])=current_setting('parity.payment.metadata')::jsonb,
      'Payment projection lost actual latest action/actor/timestamp';
  END LOOP;
  RAISE NOTICE 'PASS elevated payment metadata: exact row stamps, historical nulls, active filter and cents';
END $$;

DO $$
DECLARE r jsonb; kind text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','f0600000-0000-4000-8000-000000000003',true);
  FOREACH kind IN ARRAY ARRAY['sales','employees','jobs','departments'] LOOP
    r:=CASE kind WHEN 'sales' THEN public.erp_sales_list('Parity Match','all',1,10)
      WHEN 'employees' THEN public.erp_list_employees('Parity Match','all',1,10)
      ELSE public.erp_list_hr_lookups(kind,'Parity Match','all',1,10) END;
    ASSERT NOT r ? 'counts' AND r->>'total'='2' AND jsonb_array_length(r->kind)=2,kind||' User count/deleted leak';
    ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->kind) x WHERE x ?| ARRAY['isDeleted','is_deleted','stamp','salary']),kind||' User metadata leak';
  END LOOP;
  r:=public.erp_sale_snapshot('ZP01');
  ASSERT jsonb_array_length(r->'payments')=2 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'payments') p
    WHERE p ?| ARRAY['isDeleted','stamp','stampAction','stampActor']), 'User payment metadata leak';
  BEGIN PERFORM public.erp_sales_list('','deleted',1,10); ASSERT false,'User read deleted sales'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.erp_list_employee_history('ZP01'); ASSERT false,'User read salary history'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000021',
    '{"effectiveDate":"2020-01-01","jobCode":"ZP01","departmentCode":"ZP01","salary":"11.00","action":"legacy"}');
    ASSERT false,'View-only User edited history'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub','',true);
  BEGIN PERFORM public.erp_list_employees(); ASSERT false,'Anonymous employee list'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.erp_list_hr_lookups('jobs'); ASSERT false,'Anonymous job list'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.erp_sales_list(); ASSERT false,'Anonymous sales list'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.erp_sale_snapshot('ZP01'); ASSERT false,'Anonymous payment snapshot'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS ordinary and anonymous authorization, salary and metadata boundaries';
END $$;

RESET ROLE;
DO $$
DECLARE details jsonb:='{"effectiveDate":"2020-01-01","jobCode":"ZP01","departmentCode":"ZP01","salary":"11.00","action":"legacy"}';
  r jsonb; before_row jsonb; audit_count bigint;
BEGIN
  IF coalesce(current_setting('erp.parity_case',true),'all') NOT IN ('all','legacy') THEN RETURN; END IF;
  PERFORM set_config('request.jwt.claim.sub','f0600000-0000-4000-8000-000000000002',true);
  SET LOCAL ROLE authenticated;
  r:=public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000021',details);
  ASSERT r->>'success'='true','Existing legacy action edit failed';
  RESET ROLE;
  SELECT to_jsonb(h) INTO before_row FROM public.jobhistory h WHERE id='f0600000-0000-4000-8000-000000000021';
  ASSERT before_row->>'action'='legacy' AND (before_row->>'salary')::numeric=11,'Legacy edit reclassified source action';
  ASSERT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='employee_job_history' AND entity_id='f0600000-0000-4000-8000-000000000021'
    AND action='update' AND actor_id='f0600000-0000-4000-8000-000000000002'),'Legacy edit lacks truthful audit';
  SELECT count(*) INTO audit_count FROM public.audit_log;
  SET LOCAL ROLE authenticated;
  PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000021',details);
  BEGIN PERFORM public.save_employee_history('ZP01',NULL,details||'{"effectiveDate":"2023-01-01"}');
    ASSERT false,'New legacy action accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000022',details||'{"effectiveDate":"2021-01-01"}');
    ASSERT false,'Normal row forged as legacy'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000023',details);
    ASSERT false,'Cross-employee legacy row accepted'; EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000024',details);
    ASSERT false,'Deleted legacy row accepted'; EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000099',details);
    ASSERT false,'Missing legacy row accepted'; EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000021',details||'{"salary":"-1"}');
    ASSERT false,'Invalid salary accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.save_employee_history('ZP01','f0600000-0000-4000-8000-000000000021',details||'{"effectiveDate":"1990-01-01"}');
    ASSERT false,'Pre-employment legacy date accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
  RESET ROLE;
  ASSERT (SELECT to_jsonb(h) FROM public.jobhistory h WHERE id='f0600000-0000-4000-8000-000000000021')=before_row,'No-op/failed edits changed legacy row/stamp';
  ASSERT (SELECT count(*) FROM public.audit_log)=audit_count,'No-op/failed edits produced audit';
  SET LOCAL ROLE authenticated;
  PERFORM public.save_employee_history('ZP01',NULL,'{"effectiveDate":"2024-01-01","jobCode":"ZP01","departmentCode":"ZP01","salary":"12.00","action":"salary"}');
  RESET ROLE;
  ASSERT EXISTS(SELECT 1 FROM public.jobhistory WHERE empno='ZP01' AND effdate='2024-01-01' AND action='salary' AND salary=12),'Normal creation regressed';
  RAISE NOTICE 'PASS imported history edit: action retained, truthful audit, no-op stamp, forgery/ownership/lifecycle/input denials';
END $$;
ROLLBACK;
