-- Disposable migrated local PostgreSQL only. Run once without 150000 (red),
-- then with 150000 + 151000 (green, including historical report projections).
-- The fixture and every business/audit write roll back.
-- psql -X -v ON_ERROR_STOP=1 -c "SET erp.test_runtime='local-native-profile-rls'" -f tests/hr-reversible-archive.sql
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
  ASSERT coalesce(current_setting('erp.test_runtime',true),'') IN
    ('local-native-profile-rls','in-memory-pglite'), 'Disposable local database marker required';
END $$;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  ('f1500000-0000-4000-8000-000000000001','hr-archive-owner@example.invalid','{"name":"Archive owner"}'),
  ('f1500000-0000-4000-8000-000000000002','hr-archive-linked@example.invalid','{"name":"Archive linked"}'),
  ('f1500000-0000-4000-8000-000000000003','hr-archive-legacy@example.invalid','{"name":"Archive legacy"}'),
  ('f1500000-0000-4000-8000-000000000004','hr-archive-sales@example.invalid','{"name":"Archive sales"}'),
  ('f1500000-0000-4000-8000-000000000005','hr-archive-reader@example.invalid','{"name":"Archive reader"}');
-- Synthetic local account setup only; restore the identity guard immediately.
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role=CASE right(id::text,1) WHEN '1' THEN 'superadmin' ELSE 'user' END,
  account_status='active',approved_at=now(),password_setup_required=false,password_setup_completed_at=now()
  WHERE id::text LIKE 'f1500000-%';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
INSERT INTO public.user_rights(user_id,right_code) VALUES
  ('f1500000-0000-4000-8000-000000000002','employees.view'),
  ('f1500000-0000-4000-8000-000000000002','employees.history.view'),
  ('f1500000-0000-4000-8000-000000000005','employees.view'),
  ('f1500000-0000-4000-8000-000000000005','reports.view'),
  ('f1500000-0000-4000-8000-000000000005','reports.empJobHistory');
UPDATE public.user_modules SET enabled=true
  WHERE user_id IN('f1500000-0000-4000-8000-000000000002','f1500000-0000-4000-8000-000000000005') AND module_code IN('hr','reports');
SELECT set_config('request.jwt.claim.sub','f1500000-0000-4000-8000-000000000001',true);

DO $$ DECLARE v_code text; BEGIN
  PERFORM public.save_hr_department(NULL,'{"code":"HRA-D","name":"Historical department"}');
  PERFORM public.save_hr_department(NULL,'{"code":"HRA-Q","name":"Legacy department"}');
  PERFORM public.save_hr_department(NULL,'{"code":"HRA-Y","name":"Available department"}');
  PERFORM public.save_hr_job(NULL,'{"code":"HRA-J","title":"Historical job"}');
  PERFORM public.save_hr_job(NULL,'{"code":"HRA-K","title":"Legacy job"}');
  PERFORM public.save_hr_job(NULL,'{"code":"HRA-X","title":"Available job"}');
  FOREACH v_code IN ARRAY ARRAY['HRA-E','HRA-L','HRA-S','HRA-A','HRA-V'] LOOP
    PERFORM public.save_employee_profile(NULL,jsonb_build_object('empno',v_code,'firstname','Archive','lastname',v_code,
      'gender','O','birthdate','1980-01-01','hiredate','2000-01-01'));
  END LOOP;
  PERFORM public.save_employee_history('HRA-E',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-30)::text,
    'jobCode','HRA-J','departmentCode','HRA-D','action','initial','salary','12.34'));
  PERFORM public.save_employee_history('HRA-E',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-20)::text,
    'jobCode','HRA-J','departmentCode','HRA-D','action','salary','salary','56.78'));
  PERFORM public.save_employee_history('HRA-E',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE+20)::text,
    'jobCode','HRA-J','departmentCode','HRA-D','action','promotion','salary','90.12'));
  PERFORM public.delete_employee_history('HRA-E',(SELECT id FROM public.jobhistory WHERE empno='HRA-E' AND effdate=CURRENT_DATE-20));
  PERFORM public.change_employee_employment('HRA-L','separate',CURRENT_DATE);
END $$;
UPDATE public.users SET empno=CASE right(id::text,1) WHEN '2' THEN 'HRA-E' WHEN '3' THEN 'HRA-L' ELSE 'HRA-A' END
  WHERE id IN('f1500000-0000-4000-8000-000000000002','f1500000-0000-4000-8000-000000000003','f1500000-0000-4000-8000-000000000004');
-- Retain both copied and uncopied legacy histories, with their original ids.
INSERT INTO public.employee_job_history(id,employee_id,jobcode,deptcode,effective_date,action,salary)
  SELECT id,'f1500000-0000-4000-8000-000000000002','HRA-J','HRA-D',effdate,'initial',salary
    FROM public.jobhistory WHERE empno='HRA-E' AND effdate=CURRENT_DATE-30;
INSERT INTO public.employee_job_history(id,employee_id,jobcode,deptcode,effective_date,action,salary) VALUES
  ('f1500000-0000-4000-8000-000000000010','f1500000-0000-4000-8000-000000000003','HRA-K','HRA-Q',CURRENT_DATE-10,'initial',123.45);
INSERT INTO public.customer(custno,custname,address,payterm) VALUES('HRA-C','Archive customer','Local fixture','COD');
INSERT INTO public.product(prodcode,description,unit) VALUES('HRA-P','Archive fixture product','ea');
INSERT INTO public.pricehist(prodcode,effdate,unitprice) VALUES('HRA-P',CURRENT_DATE-1,12.34);
-- Fixed fixture numbers avoid advancing the nontransactional sale/receipt sequences.
INSERT INTO public.sale(saleno,custno,salesperson_empno,saledate) VALUES('HRA-SALE-M','HRA-C','HRA-S',CURRENT_DATE);
INSERT INTO public.sale(saleno,custno,salesperson_id,saledate) VALUES
  ('HRA-SALE-A','HRA-C','f1500000-0000-4000-8000-000000000004',CURRENT_DATE);
INSERT INTO public.sale_detail(id,saleno,prodcode,quantity,unitprice) VALUES
  ('f1500000-0000-4000-8000-000000000020','HRA-SALE-M','HRA-P',2,12.34),
  ('f1500000-0000-4000-8000-000000000021','HRA-SALE-A','HRA-P',1,12.34);
INSERT INTO public.sale_payment(id,saleno,request_id,receipt_no,payment_date,amount,method) VALUES
  ('f1500000-0000-4000-8000-000000000030','HRA-SALE-M','f1500000-0000-4000-8000-000000000031','HRA-RECEIPT',CURRENT_DATE,5.00,'cash');

CREATE FUNCTION pg_temp.hr_archive_state() RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object(
    'employees',(SELECT jsonb_agg(to_jsonb(e)-ARRAY['is_deleted','stamp'] ORDER BY empno) FROM public.employee e WHERE empno LIKE 'HRA-%'),
    'jobs',(SELECT jsonb_agg(to_jsonb(j)-ARRAY['is_deleted','stamp'] ORDER BY jobcode) FROM public.job j WHERE jobcode LIKE 'HRA-%'),
    'departments',(SELECT jsonb_agg(to_jsonb(d)-ARRAY['is_deleted','stamp'] ORDER BY deptcode) FROM public.department d WHERE deptcode LIKE 'HRA-%'),
    'history',(SELECT jsonb_agg(to_jsonb(h) ORDER BY id) FROM public.jobhistory h WHERE empno LIKE 'HRA-%'),
    'legacyHistory',(SELECT jsonb_agg(to_jsonb(h) ORDER BY id) FROM public.employee_job_history h WHERE employee_id::text LIKE 'f1500000-%'),
    'sales',(SELECT jsonb_agg(to_jsonb(s) ORDER BY saleno) FROM public.sale s WHERE custno='HRA-C'),
    'lines',(SELECT jsonb_agg(to_jsonb(d) ORDER BY id) FROM public.sale_detail d WHERE saleno LIKE 'HRA-SALE-%'),
    'payments',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.sale_payment p WHERE saleno LIKE 'HRA-SALE-%'),
    'prices',(SELECT jsonb_agg(to_jsonb(p) ORDER BY effdate) FROM public.pricehist p WHERE prodcode='HRA-P'),
    'totals',jsonb_build_array((SELECT to_jsonb(t) FROM public.erp_sale_totals('HRA-SALE-M') t),(SELECT to_jsonb(t) FROM public.erp_sale_totals('HRA-SALE-A') t)),
    'accounts',(SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM public.users u WHERE id::text LIKE 'f1500000-%'),
    'auth',(SELECT jsonb_agg(md5(to_jsonb(u)::text) ORDER BY id) FROM auth.users u WHERE id::text LIKE 'f1500000-%'),
    'rights',(SELECT jsonb_agg(to_jsonb(r) ORDER BY user_id,right_code) FROM public.user_rights r WHERE user_id::text LIKE 'f1500000-%'),
    'modules',(SELECT jsonb_agg(to_jsonb(m) ORDER BY user_id,module_code) FROM public.user_modules m WHERE user_id::text LIKE 'f1500000-%'),
    'historyReport',public.erp_report_data('employee-history',p_employee_id=>'HRA-E')->'rows',
    'financialReports',jsonb_build_array(public.erp_report_data('top-sales')->'rows',public.erp_report_data('balances-transactions')->'rows'));
$$;
CREATE TEMP TABLE hr_archive_before AS SELECT pg_temp.hr_archive_state() AS value,
  (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),'[]'::jsonb) FROM public.audit_log a) AS audits;

-- On the old chain, the first archive must fail with employee_has_job_history.
-- Under 150000, all four independent dependency cases archive successfully.
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (public.soft_delete_employee_master('HRA-E')->>'success')::boolean;
  ASSERT (public.soft_delete_employee('f1500000-0000-4000-8000-000000000003')->>'success')::boolean;
  ASSERT (public.soft_delete_employee_master('HRA-S')->>'success')::boolean;
  ASSERT (public.soft_delete_employee('f1500000-0000-4000-8000-000000000004')->>'success')::boolean;
  ASSERT (public.soft_delete_job('HRA-J')->>'success')::boolean;
  ASSERT (public.soft_delete_department('HRA-D')->>'success')::boolean;
  ASSERT (public.soft_delete_job('HRA-K')->>'success')::boolean;
  ASSERT (public.soft_delete_department('HRA-Q')->>'success')::boolean;
  ASSERT NOT (public.soft_delete_employee_master('HRA-E')->>'success')::boolean, 'Duplicate archive must not claim another change';
  ASSERT NOT EXISTS(SELECT 1 FROM public.erp_employee_active WHERE empno IN('HRA-E','HRA-L','HRA-S','HRA-A'));
  ASSERT NOT EXISTS(SELECT 1 FROM public.erp_employee_current_assignment('HRA-E'));
  ASSERT (public.erp_list_employees('HRA-E','active',1,20)->>'total')::integer=0;
  ASSERT (public.erp_list_employees('HRA-E','deleted',1,20)->>'total')::integer=1;
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_report_data('employees-active')->'rows') e WHERE e->>'employeeCode' IN('HRA-E','HRA-L','HRA-S','HRA-A'));
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_report_data('employees-all')->'rows') e WHERE e->>'employeeCode' IN('HRA-E','HRA-L','HRA-S','HRA-A')), 'Employee master report must retain its archive filter';
  ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_report_employee_options('HRA-E')->'rows') e WHERE e->>'id'='HRA-E'), 'Historical report selector lost the archived employee';
  ASSERT (public.erp_list_hr_lookups('jobs','HRA-J','active',1,10)->>'total')::integer=0;
  ASSERT (public.erp_list_hr_lookups('departments','HRA-D','active',1,10)->>'total')::integer=0;
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_hr_history_options()->'jobs') j WHERE j->>'code' IN('HRA-J','HRA-K'));
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_hr_history_options()->'departments') d WHERE d->>'code' IN('HRA-D','HRA-Q'));
  ASSERT jsonb_array_length(public.erp_list_employee_history('HRA-E','all')->'history')=3, 'Admin lost retained archived-employee history';
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.erp_list_employee_history('HRA-E','all')->'history') h WHERE h->>'assignmentState'='current');
  ASSERT (public.erp_sale_snapshot('HRA-SALE-M')->'sale'->>'salespersonName')='Archive HRA-S';
  ASSERT (public.erp_sale_snapshot('HRA-SALE-A')->'sale'->>'salespersonName')='Archive HRA-A';
  BEGIN
    PERFORM public.save_employee_history('HRA-E',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-1)::text,
      'jobCode','HRA-X','departmentCode','HRA-Y','action','salary','salary','1.00'));
    RAISE EXCEPTION 'Archived employee accepted new history';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.restore_employee_history('HRA-E',(SELECT (h->>'id')::uuid FROM jsonb_array_elements(public.erp_list_employee_history('HRA-E','all')->'history') h WHERE h->>'assignmentState'='deleted'));
    RAISE EXCEPTION 'History restore implicitly restored an employee';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='Restore employee first.'; END;
  BEGIN
    PERFORM public.save_employee_history('HRA-V',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-1)::text,
      'jobCode','HRA-J','departmentCode','HRA-Y','action','initial','salary','1.00'));
    RAISE EXCEPTION 'Archived job accepted new history';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='Job is unavailable.'; END;
  BEGIN
    PERFORM public.save_employee_history('HRA-V',NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-1)::text,
      'jobCode','HRA-X','departmentCode','HRA-D','action','initial','salary','1.00'));
    RAISE EXCEPTION 'Archived department accepted new history';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='Department is unavailable.'; END;
  BEGIN
    PERFORM public.erp_create_sale(jsonb_build_object('customerCode','HRA-C','salespersonId','HRA-S','saleDate',CURRENT_DATE::text));
    RAISE EXCEPTION 'Archived master employee accepted new sales';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_create_sale(jsonb_build_object('customerCode','HRA-C','salespersonId','f1500000-0000-4000-8000-000000000004','saleDate',CURRENT_DATE::text));
    RAISE EXCEPTION 'Linked account bypassed its archived employee';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_sale_lifecycle('HRA-SALE-M',false);
    RAISE EXCEPTION 'Archive semantics removed the paid-sale protection';
  EXCEPTION WHEN check_violation THEN ASSERT SQLERRM='A sale with recorded payments cannot be deleted or restored.'; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT pg_temp.hr_archive_state()=(SELECT value FROM hr_archive_before), 'Archive changed linked data, employment dates, account identities or privileges';
  ASSERT (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),'[]'::jsonb) FROM public.audit_log a) @> (SELECT audits FROM hr_archive_before), 'Archive changed an existing audit';
  ASSERT (SELECT count(*) FROM public.audit_log WHERE entity_type='employee' AND entity_id='HRA-E' AND action='delete')=1;
  ASSERT (SELECT count(*) FROM public.jobhistory WHERE empno='HRA-E' AND is_deleted)=1, 'Archive resurrected or deleted history';
  BEGIN DELETE FROM public.employee WHERE empno='HRA-E'; RAISE EXCEPTION 'Physical employee deletion accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM public.job WHERE jobcode='HRA-J'; RAISE EXCEPTION 'Physical job deletion accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM public.department WHERE deptcode='HRA-D'; RAISE EXCEPTION 'Physical department deletion accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SELECT set_config('request.jwt.claim.sub','f1500000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.erp_has_right('employees.view') AND public.erp_has_right('employees.history.view'), 'Archiving revoked separate login rights';
  ASSERT NOT public.hr_is_admin();
  ASSERT (public.erp_list_employees('HRA-E','all',1,20)->>'total')::integer=0, 'Ordinary list exposed archived employees';
  ASSERT jsonb_array_length(public.erp_list_employee_history('HRA-E','all')->'history')=0, 'Ordinary history bypassed archived-parent visibility';
END $$;
SELECT set_config('request.jwt.claim.sub','f1500000-0000-4000-8000-000000000005',true);
DO $$ DECLARE v_report jsonb; BEGIN
  ASSERT public.erp_has_right('reports.view') AND public.erp_has_right('reports.empJobHistory') AND NOT public.erp_has_right('employees.history.view');
  v_report:=public.erp_report_data('employee-history',p_employee_id=>'HRA-E');
  ASSERT (v_report->>'total')::integer=2, 'Archived historical report rows disappeared';
  ASSERT NOT (v_report->>'salaryVisible')::boolean;
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_report->'rows') h WHERE h ? 'salary'), 'Report right exposed a salary';
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','f1500000-0000-4000-8000-000000000001',true);

-- The original explicit UUID and text restore contracts remain independent.
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (public.restore_employee('f1500000-0000-4000-8000-000000000002')->>'success')::boolean;
  ASSERT EXISTS(SELECT 1 FROM public.erp_employee_active WHERE empno='HRA-E');
  ASSERT (SELECT jobtitle FROM public.erp_employee_current_assignment('HRA-E'))='Historical job', 'Archived lookup lost the retained assignment label';
  ASSERT (SELECT deptname FROM public.erp_employee_current_assignment('HRA-E'))='Historical department';
  BEGIN
    PERFORM public.restore_employee_history('HRA-E',(SELECT (h->>'id')::uuid FROM jsonb_array_elements(public.erp_list_employee_history('HRA-E','all')->'history') h WHERE h->>'assignmentState'='deleted'));
    RAISE EXCEPTION 'History restore implicitly restored a job';
  EXCEPTION WHEN foreign_key_violation THEN ASSERT SQLERRM='Job is unavailable.'; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT is_deleted FROM public.job WHERE jobcode='HRA-J');
  ASSERT (SELECT is_deleted FROM public.department WHERE deptcode='HRA-D');
  ASSERT pg_temp.hr_archive_state()=(SELECT value FROM hr_archive_before), 'Master restore changed a related record';
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (public.restore_job('HRA-J')->>'success')::boolean;
  ASSERT (public.restore_department('HRA-D')->>'success')::boolean;
  ASSERT (public.restore_job('HRA-K')->>'success')::boolean;
  ASSERT (public.restore_department('HRA-Q')->>'success')::boolean;
  ASSERT (public.restore_employee_master('HRA-L')->>'success')::boolean;
  ASSERT (public.restore_employee_master('HRA-S')->>'success')::boolean;
  ASSERT (public.restore_employee_master('HRA-A')->>'success')::boolean;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT pg_temp.hr_archive_state()=(SELECT value FROM hr_archive_before), 'Restore changed preserved history, amounts, dates or privileges';
END $$;

-- Existing ordinary-view, write, restore, direct-table and anonymous boundaries.
SELECT set_config('request.jwt.claim.sub','f1500000-0000-4000-8000-000000000005',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.erp_has_right('employees.view') AND NOT public.erp_has_right('employees.delete');
  BEGIN PERFORM public.soft_delete_employee_master('HRA-E'); RAISE EXCEPTION 'Employee delete right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.soft_delete_employee('f1500000-0000-4000-8000-000000000002'); RAISE EXCEPTION 'Legacy delete right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.soft_delete_job('HRA-J'); RAISE EXCEPTION 'Job delete right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.soft_delete_department('HRA-D'); RAISE EXCEPTION 'Department delete right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.restore_employee_master('HRA-E'); RAISE EXCEPTION 'Employee restore right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.restore_job('HRA-J'); RAISE EXCEPTION 'Job restore right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.restore_department('HRA-D'); RAISE EXCEPTION 'Department restore right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.erp_list_employee_history('HRA-E','all'); RAISE EXCEPTION 'History salary right bypassed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.employee SET is_deleted=true WHERE empno='HRA-E'; RAISE EXCEPTION 'Direct employee update accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT NOT has_table_privilege('authenticated','public.jobhistory','SELECT');
  ASSERT NOT has_table_privilege('authenticated','public.employee_job_history','SELECT');
  ASSERT NOT EXISTS(SELECT 1 FROM public.users WHERE id<>'f1500000-0000-4000-8000-000000000005');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM public.soft_delete_employee_master('HRA-E'); RAISE EXCEPTION 'Anonymous archive accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'HR_ARCHIVE_FIXTURE_PASSED' AS result;
ROLLBACK;
