-- NOT RUN by the HR agent. Run only on a disposable, migrated database.
-- psql -v ON_ERROR_STOP=1 -v actor_id=<existing active superadmin UUID> -f tests/hr-database-regression.sql
-- Fixtures and audit records roll back. No auth/user accounts are created.
\if :{?actor_id}
\else
  \echo 'Supply actor_id for an existing active superadmin on the disposable database.'
  \quit 1
\endif
BEGIN;
SELECT set_config('request.jwt.claim.sub', :'actor_id', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  e text; j text; j2 text; d text; h uuid; h2 uuid; r jsonb; actor_before jsonb; actor_after jsonb;
BEGIN
  IF NOT public.erp_has_right('audit.view') THEN RAISE EXCEPTION 'Fixture requires an active superadmin.'; END IF;
  SELECT jsonb_build_object('id',id,'name',name,'email',email,'role',role,'account_status',account_status,
    'service_date',service_date,'separation_date',separation_date,'is_deleted',is_deleted,'empno',empno)
    INTO actor_before FROM public.users WHERE id=auth.uid();
  e:='Z'||substr(md5(random()::text),1,4);
  j:='Z'||upper(substr(md5(random()::text),1,3)); j2:='Y'||upper(substr(md5(random()::text),1,3));
  d:='Z'||upper(substr(md5(random()::text),1,2));
  PERFORM public.save_hr_department(NULL,jsonb_build_object('code',d,'name','HR verification'));
  PERFORM public.save_hr_job(NULL,jsonb_build_object('code',j,'title','HR initial verification'));
  PERFORM public.save_hr_job(NULL,jsonb_build_object('code',j2,'title','HR future verification'));
  PERFORM public.save_employee_profile(NULL,jsonb_build_object('empno',e,'firstname','Standalone','lastname','Fixture',
    'gender','O','birthdate','1990-01-01','hiredate',(CURRENT_DATE-100)::text));
  IF NOT EXISTS(SELECT 1 FROM public.erp_employee_active WHERE empno=e) THEN RAISE EXCEPTION 'Standalone current employee missing.'; END IF;
  r:=public.erp_list_employees(e,'active',1,20);
  IF (r->'employees'->0->>'gender') IS DISTINCT FROM 'O' THEN RAISE EXCEPTION 'Other gender lost.'; END IF;
  IF (r->'employees'->0 ? 'salary') OR (r->'employees'->0->'current_job' ? 'salary') THEN RAISE EXCEPTION 'Salary leaked through employee list.'; END IF;
  BEGIN
    PERFORM public.save_employee_profile(NULL,jsonb_build_object('empno',e,'firstname','X','lastname','X','gender','F','birthdate','2026-02-31','hiredate','2026-12-01'));
    RAISE EXCEPTION 'Impossible date accepted';
  EXCEPTION WHEN datetime_field_overflow THEN NULL; END;
  PERFORM public.save_employee_history(e,NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-75)::text,'jobCode',j,'departmentCode',d,'action','initial','salary','5.00'));
  PERFORM public.save_employee_history(e,NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-50)::text,'jobCode',j,'departmentCode',d,'action','promotion','salary','10.00'));
  PERFORM public.save_employee_history(e,NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE+50)::text,'jobCode',j2,'departmentCode',d,'action','salary','salary','20.00'));
  r:=public.erp_list_employee_history(e,'all');
  SELECT (x->>'id')::uuid INTO h FROM jsonb_array_elements(r->'history') x WHERE x->>'effectiveDate'=(CURRENT_DATE-50)::text;
  SELECT (x->>'id')::uuid INTO h2 FROM jsonb_array_elements(r->'history') x WHERE x->>'jobCode'=j2;
  ASSERT r->>'sourceDate'=CURRENT_DATE::text, 'History states need the database source date';
  ASSERT (SELECT x->>'assignmentState' FROM jsonb_array_elements(r->'history') x WHERE x->>'id'=h::text)='current';
  ASSERT (SELECT x->>'assignmentState' FROM jsonb_array_elements(r->'history') x WHERE x->>'id'=h2::text)='scheduled';
  ASSERT (SELECT x->>'assignmentState' FROM jsonb_array_elements(r->'history') x WHERE x->>'effectiveDate'=(CURRENT_DATE-75)::text)='past';
  IF (SELECT jobcode FROM public.erp_employee_current_assignment(e)) IS DISTINCT FROM j THEN RAISE EXCEPTION 'Future row replaced current assignment.'; END IF;
  ASSERT (public.soft_delete_job(j)->>'success')::boolean, 'Job with history must archive';
  ASSERT (public.soft_delete_department(d)->>'success')::boolean, 'Department with history must archive';
  ASSERT (public.soft_delete_employee_master(e)->>'success')::boolean, 'Employee with history must archive';
  ASSERT jsonb_array_length(public.erp_list_employee_history(e,'all')->'history')=3, 'Archive lost retained history';
  ASSERT (public.restore_employee_master(e)->>'success')::boolean;
  ASSERT (public.restore_job(j)->>'success')::boolean;
  ASSERT (public.restore_department(d)->>'success')::boolean;
  BEGIN
    PERFORM public.save_employee_history(e,NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-50)::text,'jobCode',j2,'departmentCode',d,'action','transfer','salary','25.00'));
    RAISE EXCEPTION 'Duplicate effective date accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  PERFORM public.delete_employee_history(e,h);
  ASSERT (SELECT effective_date FROM public.erp_employee_current_assignment(e))=CURRENT_DATE-75, 'Delete must fall back to the previous active assignment';
  r:=public.erp_list_employee_history(e,'all');
  ASSERT (SELECT x->>'assignmentState' FROM jsonb_array_elements(r->'history') x WHERE x->>'id'=h::text)='deleted';
  ASSERT (SELECT x->>'stamp' FROM jsonb_array_elements(r->'history') x WHERE x->>'id'=h::text) LIKE 'DELETE '||auth.uid()::text||' % UTC';
  PERFORM public.restore_employee_history(e,h);
  IF (SELECT jobcode FROM public.erp_employee_current_assignment(e)) IS DISTINCT FROM j THEN RAISE EXCEPTION 'Restore lost current assignment.'; END IF;
  r:=public.erp_list_employee_history(e,'all');
  ASSERT (SELECT x->>'stamp' FROM jsonb_array_elements(r->'history') x WHERE x->>'id'=h::text) LIKE 'RESTORE '||auth.uid()::text||' % UTC';
  PERFORM public.delete_employee_history(e,h);
  PERFORM public.save_employee_history(e,NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-50)::text,'jobCode',j2,'departmentCode',d,'action','transfer','salary','30.00'));
  BEGIN PERFORM public.restore_employee_history(e,h); RAISE EXCEPTION 'Restore date collision accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
  r:=public.erp_list_employee_history(e,'active');
  FOR h IN SELECT (x->>'id')::uuid FROM jsonb_array_elements(r->'history') x LOOP PERFORM public.delete_employee_history(e,h); END LOOP;
  PERFORM public.change_employee_employment(e,'separate',CURRENT_DATE);
  IF EXISTS(SELECT 1 FROM public.erp_employee_active WHERE empno=e) THEN RAISE EXCEPTION 'Separated employee is active.'; END IF;
  PERFORM public.soft_delete_employee_master(e);
  PERFORM public.restore_employee_master(e);
  r:=public.erp_list_employees(e,'active',1,20);
  IF (r->'employees'->0->>'sepdate') IS DISTINCT FROM CURRENT_DATE::text THEN RAISE EXCEPTION 'Delete/restore changed separation.'; END IF;
  IF (r->'employees'->0->>'birthdate') IS DISTINCT FROM '1990-01-01' OR (r->'employees'->0->>'hiredate') IS DISTINCT FROM (CURRENT_DATE-100)::text THEN
    RAISE EXCEPTION 'Delete/restore lost employee dates.'; END IF;
  PERFORM public.change_employee_employment(e,'reinstate',NULL);
  IF NOT EXISTS(SELECT 1 FROM public.erp_employee_active WHERE empno=e) THEN RAISE EXCEPTION 'Reinstatement failed.'; END IF;
  IF has_table_privilege('authenticated','public.jobhistory','SELECT') OR has_table_privilege('authenticated','public.employee_job_history','SELECT') THEN
    RAISE EXCEPTION 'Direct salary table SELECT still granted.'; END IF;
  SELECT jsonb_build_object('id',id,'name',name,'email',email,'role',role,'account_status',account_status,
    'service_date',service_date,'separation_date',separation_date,'is_deleted',is_deleted,'empno',empno)
    INTO actor_after FROM public.users WHERE id=auth.uid();
  IF actor_before IS DISTINCT FROM actor_after THEN RAISE EXCEPTION 'HR changed authentication profile.'; END IF;
END;
$$;

-- Owner-only observations of raw stamps; the RPCs still require the same real
-- authenticated actor. Never grant base-table access just to run assertions.
RESET ROLE;
DO $$
DECLARE e text; j text; d text; h uuid; c record; before_row jsonb; after_row jsonb;
  audit_count bigint; r jsonb; display_stamp text;
BEGIN
  ASSERT public.erp_has_right('audit.view'), 'Stamp fixture requires the active superadmin actor';
  e:='S'||substr(md5(random()::text),1,4); j:='S'||upper(substr(md5(random()::text),1,3)); d:='S'||upper(substr(md5(random()::text),1,2));
  PERFORM public.save_hr_department(NULL,jsonb_build_object('code',d,'name','Stamp department'));
  PERFORM public.save_hr_job(NULL,jsonb_build_object('code',j,'title','Stamp job'));
  PERFORM public.save_employee_profile(NULL,jsonb_build_object('empno',e,'firstname','Stamp','lastname','Fixture',
    'gender','F','birthdate','1990-01-01','hiredate',(CURRENT_DATE-100)::text));
  PERFORM public.save_employee_history(e,NULL,jsonb_build_object('effectiveDate',(CURRENT_DATE-50)::text,
    'jobCode',j,'departmentCode',d,'action','initial','salary','10.00'));
  SELECT id INTO h FROM public.jobhistory WHERE empno=e;
  FOR c IN SELECT * FROM (VALUES ('employee','empno',e,'employee'),('job','jobcode',j,'job'),
    ('department','deptcode',d,'department'),('jobhistory','id',h::text,'employee_job_history'))
    AS cases(table_name,key_name,record_key,entity_type)
  LOOP
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE %I::text=$1',c.table_name,c.key_name) INTO before_row USING c.record_key;
    SELECT count(*) INTO audit_count FROM public.audit_log WHERE entity_type=c.entity_type AND entity_id=c.record_key;
    -- A stamp-only write must also be a no-op, even if an older stamp trigger ran.
    EXECUTE format('UPDATE public.%I SET stamp=''2000-01-01 00:00:00+00'' WHERE %I::text=$1',c.table_name,c.key_name) USING c.record_key;
    CASE c.table_name
      WHEN 'employee' THEN PERFORM public.save_employee_profile(e,jsonb_build_object('empno',e,'firstname','Stamp','lastname','Fixture',
        'gender','F','birthdate','1990-01-01','hiredate',(CURRENT_DATE-100)::text));
      WHEN 'job' THEN PERFORM public.save_hr_job(j,jsonb_build_object('code',j,'title','Stamp job'));
      WHEN 'department' THEN PERFORM public.save_hr_department(d,jsonb_build_object('code',d,'name','Stamp department'));
      ELSE PERFORM public.save_employee_history(e,h,jsonb_build_object('effectiveDate',(CURRENT_DATE-50)::text,
        'jobCode',j,'departmentCode',d,'action','initial','salary','10.00'));
    END CASE;
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE %I::text=$1',c.table_name,c.key_name) INTO after_row USING c.record_key;
    ASSERT after_row IS NOT DISTINCT FROM before_row, c.table_name||' no-op changed the raw stamp/business fields';
    ASSERT (SELECT count(*) FROM public.audit_log WHERE entity_type=c.entity_type AND entity_id=c.record_key)=audit_count,
      c.table_name||' no-op created a false audit entry';
    CASE c.table_name
      WHEN 'employee' THEN PERFORM public.save_employee_profile(e,jsonb_build_object('empno',e,'firstname','Changed','lastname','Fixture',
        'gender','F','birthdate','1990-01-01','hiredate',(CURRENT_DATE-100)::text));
      WHEN 'job' THEN PERFORM public.save_hr_job(j,jsonb_build_object('code',j,'title','Changed job'));
      WHEN 'department' THEN PERFORM public.save_hr_department(d,jsonb_build_object('code',d,'name','Changed department'));
      ELSE PERFORM public.save_employee_history(e,h,jsonb_build_object('effectiveDate',(CURRENT_DATE-50)::text,
        'jobCode',j,'departmentCode',d,'action','initial','salary','11.00'));
    END CASE;
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE %I::text=$1',c.table_name,c.key_name) INTO after_row USING c.record_key;
    ASSERT after_row->'stamp' IS DISTINCT FROM before_row->'stamp', c.table_name||' real edit did not stamp';
    ASSERT (SELECT count(*) FROM public.audit_log WHERE entity_type=c.entity_type AND entity_id=c.record_key)=audit_count+1,
      c.table_name||' real edit needs exactly one audit entry';
    r:=CASE c.table_name WHEN 'employee' THEN public.erp_list_employees(e,'all',1,20)
      WHEN 'job' THEN public.erp_list_hr_lookups('jobs',j,'all',1,10)
      WHEN 'department' THEN public.erp_list_hr_lookups('departments',d,'all',1,10)
      ELSE public.erp_list_employee_history(e,'all') END;
    SELECT x->>'stamp' INTO display_stamp FROM jsonb_array_elements(r->CASE c.table_name
      WHEN 'employee' THEN 'employees' WHEN 'job' THEN 'jobs' WHEN 'department' THEN 'departments' ELSE 'history' END) x
      WHERE x->>'id'=c.record_key;
    ASSERT display_stamp LIKE 'EDIT '||auth.uid()::text||' % UTC', c.table_name||' admin projection lost action/actor/time';
  END LOOP;
END;
$$;
ROLLBACK;
