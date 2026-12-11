-- Disposable migrated local PostgreSQL only; synthetic data and audit roll back.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
  ASSERT coalesce(current_setting('erp.test_runtime',true),'') IN
    ('local-native-profile-rls','in-memory-pglite'), 'Disposable local database marker required';
END $$;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  ('f0600000-0000-4000-8000-000000000001','hr-delete-owner@example.invalid','{"name":"HR delete owner"}'),
  ('f0600000-0000-4000-8000-000000000002','hr-delete-linked@example.invalid','{"name":"HR linked account"}'),
  ('f0600000-0000-4000-8000-000000000003','hr-delete-legacy@example.invalid','{"name":"HR legacy account"}'),
  ('f0600000-0000-4000-8000-000000000004','hr-delete-sales@example.invalid','{"name":"HR sales account"}');
-- Owner-only synthetic account setup, not an application privilege change.
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role=CASE right(id::text,1) WHEN '1' THEN 'superadmin' ELSE 'user' END,
  account_status='active',approved_at=now(),password_setup_required=false,password_setup_completed_at=now()
  WHERE id::text LIKE 'f0600000-%';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
SELECT set_config('request.jwt.claim.sub','f0600000-0000-4000-8000-000000000001',true);

DO $$ DECLARE e text; BEGIN
  PERFORM public.save_hr_department(NULL,'{"code":"HD-D","name":"Deletion fixture department"}');
  PERFORM public.save_hr_job(NULL,'{"code":"HD-J","title":"Deletion fixture job"}');
  FOREACH e IN ARRAY ARRAY['HD-E','HD-L','HD-S'] LOOP
    PERFORM public.save_employee_profile(NULL,jsonb_build_object('empno',e,'firstname','Deletion','lastname',e,
      'gender','O','birthdate','1980-01-01','hiredate','2000-01-01'));
  END LOOP;
  PERFORM public.save_employee_history('HD-E',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-60)::text,
    'jobCode','HD-J','departmentCode','HD-D','action','initial','salary','25.00'));
  PERFORM public.save_employee_history('HD-E',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-30)::text,
    'jobCode','HD-J','departmentCode','HD-D','action','promotion','salary','50.00'));
  -- Reproduce the screenshot's independently reinstated employee/current job.
  PERFORM public.change_employee_employment('HD-E','separate',CURRENT_DATE);
  PERFORM public.change_employee_employment('HD-E','reinstate',NULL);
END $$;
UPDATE public.users SET empno=CASE right(id::text,1) WHEN '2' THEN 'HD-E' WHEN '3' THEN 'HD-L' ELSE 'HD-S' END
  WHERE id IN ('f0600000-0000-4000-8000-000000000002','f0600000-0000-4000-8000-000000000003','f0600000-0000-4000-8000-000000000004');
CREATE TEMP TABLE hr_delete_accounts_before AS SELECT id,name,email,role,account_status,empno,
  service_date,separation_date,is_deleted FROM public.users WHERE id::text LIKE 'f0600000-%';
CREATE TEMP TABLE hr_delete_employee_before AS SELECT to_jsonb(e)-ARRAY['is_deleted','stamp'] AS value
  FROM public.employee e WHERE empno='HD-E';
CREATE TEMP TABLE hr_delete_history_before AS SELECT id,to_jsonb(h)-ARRAY['is_deleted','stamp'] AS value
  FROM public.jobhistory h WHERE empno='HD-E';

SET LOCAL ROLE authenticated;
DO $$ DECLARE n bigint; BEGIN
  ASSERT EXISTS(SELECT 1 FROM public.erp_employee_current_assignment('HD-E'));
  BEGIN
    PERFORM public.soft_delete_employee_master('HD-E');
    RAISE EXCEPTION 'Employee with retained job history was deleted';
  EXCEPTION WHEN foreign_key_violation THEN
    ASSERT SQLERRM='employee_has_job_history', 'Delete must name job history, not an unavailable parent';
  END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT NOT (SELECT is_deleted FROM public.employee WHERE empno='HD-E');
  ASSERT (SELECT to_jsonb(e)-ARRAY['is_deleted','stamp'] FROM public.employee e WHERE empno='HD-E')=
    (SELECT value FROM hr_delete_employee_before), 'Rejected deletion changed employment';
  ASSERT NOT EXISTS(SELECT 1 FROM public.jobhistory h JOIN hr_delete_history_before b USING(id)
    WHERE h.is_deleted OR to_jsonb(h)-ARRAY['is_deleted','stamp']<>b.value), 'Rejected deletion changed history';
  ASSERT NOT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_type='employee' AND entity_id='HD-E' AND action='delete'),
    'Rejected deletion left a delete audit';
END $$;

-- Deleting history is reversible. Deleted lookups never require auto-restoration
-- to archive the employee after its active dependencies have been resolved.
SET LOCAL ROLE authenticated;
DO $$ DECLARE h jsonb; BEGIN
  FOR h IN SELECT value FROM jsonb_array_elements(public.erp_list_employee_history('HD-E','active')->'history') LOOP
    PERFORM public.delete_employee_history('HD-E',(h->>'id')::uuid);
  END LOOP;
  PERFORM public.soft_delete_job('HD-J');
  PERFORM public.soft_delete_department('HD-D');
  ASSERT (public.soft_delete_employee_master('HD-E')->>'success')::boolean;
  ASSERT NOT EXISTS(SELECT 1 FROM public.erp_employee_active WHERE empno='HD-E');
  ASSERT NOT EXISTS(SELECT 1 FROM public.erp_employee_current_assignment('HD-E'));
  ASSERT (public.erp_list_employees('HD-E','active',1,20)->>'total')::integer=0;
  ASSERT (public.erp_list_employees('HD-E','deleted',1,20)->>'total')::integer=1;
  BEGIN
    PERFORM public.save_employee_history('HD-E',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-1)::text,
      'jobCode','HD-J','departmentCode','HD-D','action','initial','salary','1.00'));
    RAISE EXCEPTION 'Deleted employee accepted new history';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  ASSERT (public.restore_employee_master('HD-E')->>'success')::boolean;
END $$;
RESET ROLE;
DO $$ DECLARE v_history_id uuid; BEGIN
  ASSERT (SELECT to_jsonb(e)-ARRAY['is_deleted','stamp'] FROM public.employee e WHERE empno='HD-E')=
    (SELECT value FROM hr_delete_employee_before), 'Archive/restore changed original dates';
  ASSERT (SELECT count(*) FROM public.jobhistory WHERE empno='HD-E' AND is_deleted)=2;
  ASSERT NOT EXISTS(SELECT 1 FROM public.jobhistory h JOIN hr_delete_history_before b USING(id)
    WHERE to_jsonb(h)-ARRAY['is_deleted','stamp']<>b.value), 'Archive lost original history values';
  ASSERT (SELECT is_deleted FROM public.job WHERE jobcode='HD-J');
  ASSERT (SELECT is_deleted FROM public.department WHERE deptcode='HD-D');
  SELECT id INTO v_history_id FROM public.jobhistory WHERE empno='HD-E' ORDER BY effdate LIMIT 1;
  BEGIN
    PERFORM public.restore_employee_history('HD-E',v_history_id);
    RAISE EXCEPTION 'History restored a deleted job implicitly';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='Job is unavailable.'; END;
  PERFORM public.restore_job('HD-J');
  BEGIN
    PERFORM public.restore_employee_history('HD-E',v_history_id);
    RAISE EXCEPTION 'History restored a deleted department implicitly';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='Department is unavailable.'; END;
  PERFORM public.restore_department('HD-D');
  PERFORM public.restore_employee_history('HD-E',v_history_id);
  ASSERT (SELECT salary FROM public.jobhistory WHERE id=v_history_id)=25;
  PERFORM public.delete_employee_history('HD-E',v_history_id);
  PERFORM public.change_employee_employment('HD-E','separate',CURRENT_DATE);
  PERFORM public.soft_delete_employee_master('HD-E');
  PERFORM public.restore_employee_master('HD-E');
  ASSERT (SELECT sepdate FROM public.employee WHERE empno='HD-E')=CURRENT_DATE,
    'Delete/restore must preserve separation independently';
END $$;

-- Uncopied legacy history blocks deletion; a copied row's canonical status is
-- authoritative, so its retained source copy must not permanently block it.
INSERT INTO public.employee_job_history(id,employee_id,jobcode,deptcode,effective_date,action,salary)
  VALUES('f0600000-0000-4000-8000-000000000010','f0600000-0000-4000-8000-000000000003',
    'HD-J','HD-D',CURRENT_DATE-20,'initial',75);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.soft_delete_employee_master('HD-L');
    RAISE EXCEPTION 'Uncopied legacy history lost its guard';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='employee_has_legacy_job_history'; END;
END $$;
RESET ROLE;
INSERT INTO public.jobhistory(id,empno,jobcode,deptcode,effdate,action,salary)
  SELECT id,'HD-L',jobcode,deptcode,effective_date,action,salary FROM public.employee_job_history
    WHERE id='f0600000-0000-4000-8000-000000000010';
SET LOCAL ROLE authenticated;
SELECT public.delete_employee_history('HD-L','f0600000-0000-4000-8000-000000000010');
SELECT public.soft_delete_employee_master('HD-L');
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT is_deleted FROM public.employee WHERE empno='HD-L');
  ASSERT NOT (SELECT is_deleted FROM public.employee_job_history WHERE id='f0600000-0000-4000-8000-000000000010');
END $$;

INSERT INTO public.customer(custno,custname,address,payterm) VALUES('HD-C','HR deletion customer','Synthetic address','COD');
SET LOCAL ROLE authenticated;
DO $$ DECLARE s text; r jsonb; BEGIN
  r:=public.erp_create_sale(jsonb_build_object('customerCode','HD-C','salespersonId','HD-S','saleDate',CURRENT_DATE::text));
  s:=r->'sale'->>'id';
  BEGIN
    PERFORM public.soft_delete_employee_master('HD-S');
    RAISE EXCEPTION 'Employee with active master-linked sales was deleted';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='employee_has_sales'; END;
  PERFORM public.erp_sale_lifecycle(s,false);
END $$;
RESET ROLE;
INSERT INTO public.sale(saleno,custno,salesperson_id,saledate)
  VALUES('HD-LEGACY-SALE','HD-C','f0600000-0000-4000-8000-000000000004',CURRENT_DATE);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.soft_delete_employee_master('HD-S');
    RAISE EXCEPTION 'Employee with active account-linked sales was deleted';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='employee_has_sales'; END;
  PERFORM public.erp_sale_lifecycle('HD-LEGACY-SALE',false);
  ASSERT (public.soft_delete_employee_master('HD-S')->>'success')::boolean;
  BEGIN
    PERFORM public.erp_create_sale(jsonb_build_object('customerCode','HD-C','salespersonId','HD-S','saleDate',CURRENT_DATE::text));
    RAISE EXCEPTION 'Deleted employee accepted a new sale';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_sale_lifecycle('HD-LEGACY-SALE',true);
    RAISE EXCEPTION 'Sale restored with deleted employee';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.sale WHERE custno='HD-C' AND is_deleted)=2, 'Historical sales were removed';
  ASSERT NOT EXISTS(SELECT 1 FROM hr_delete_accounts_before b JOIN public.users u USING(id)
    WHERE ROW(u.id,u.name,u.email,u.role,u.account_status,u.empno,u.service_date,u.separation_date,u.is_deleted)
      IS DISTINCT FROM ROW(b.id,b.name,b.email,b.role,b.account_status,b.empno,b.service_date,b.separation_date,b.is_deleted)),
    'HR lifecycle changed the separate login account';
  BEGIN DELETE FROM public.employee WHERE empno='HD-E'; RAISE EXCEPTION 'Physical employee deletion was allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- An active ordinary account without employees.delete cannot bypass the API.
SELECT set_config('request.jwt.claim.sub','f0600000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM public.soft_delete_employee_master('HD-E'); RAISE EXCEPTION 'Missing delete right accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
