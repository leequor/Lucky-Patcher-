-- HR masters archive independently of their historical children. Existing RPC
-- rights, audit/stamp triggers, parent checks and physical-delete guards remain.
BEGIN;

CREATE OR REPLACE FUNCTION public.hr_employee_delete_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Use soft deletion.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.hr_lookup_parent_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Use soft deletion.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END;
$$;

-- An existing assignment keeps its historical labels when a lookup is archived.
-- Only current, nonarchived employees qualify for active employee selectors.
CREATE OR REPLACE FUNCTION public.erp_employee_current_assignment(p_employee_id text)
RETURNS TABLE(jobcode text,jobtitle text,deptcode text,deptname text,effective_date date,action text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT h.jobcode::text,j.jobtitle::text,h.deptcode::text,d.deptname::text,h.effdate,h.action
  FROM public.employee e
  LEFT JOIN LATERAL (SELECT * FROM public.jobhistory WHERE empno=e.empno AND NOT is_deleted AND effdate<=CURRENT_DATE ORDER BY effdate DESC LIMIT 1) h ON true
  LEFT JOIN public.job j ON j.jobcode=h.jobcode
  LEFT JOIN public.department d ON d.deptcode=h.deptcode
  WHERE (public.erp_has_right('employees.view') OR public.erp_has_right('sales.view')
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.activeEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.allEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.empJobHistory')))
    AND e.empno=public.hr_employee_number(p_employee_id)
    AND NOT e.is_deleted AND e.hiredate<=CURRENT_DATE AND (e.sepdate IS NULL OR e.sepdate>CURRENT_DATE)
    AND h.id IS NOT NULL;
$$;

-- Keep archived-employee history available to the existing HR administrator
-- projection. The separate salary/history right and ordinary-user scope stay.
CREATE OR REPLACE FUNCTION public.erp_list_employee_history(p_employee_id text,p_status text DEFAULT 'active')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean:=public.hr_is_admin(); v_empno text:=public.hr_employee_number(p_employee_id); v_rows jsonb;
BEGIN
  IF NOT public.erp_has_right('employees.history.view') THEN RAISE EXCEPTION 'History view right required.' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN('active','deleted','all') THEN RAISE EXCEPTION 'Invalid history status.' USING ERRCODE='23514'; END IF;
  IF NOT v_admin THEN p_status:='active'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.id,'effectiveDate',h.effdate,'jobCode',h.jobcode,'jobTitle',j.jobtitle,
    'departmentCode',h.deptcode,'departmentName',d.deptname,'action',h.action,'salary',h.salary,
    'assignmentState',CASE WHEN h.is_deleted THEN 'deleted' WHEN h.effdate>CURRENT_DATE THEN 'scheduled'
      WHEN NOT e.is_deleted AND e.hiredate<=CURRENT_DATE AND (e.sepdate IS NULL OR e.sepdate>CURRENT_DATE)
        AND h.id=(SELECT current_row.id FROM public.jobhistory current_row
          WHERE current_row.empno=e.empno AND NOT current_row.is_deleted AND current_row.effdate<=CURRENT_DATE
          ORDER BY current_row.effdate DESC LIMIT 1) THEN 'current' ELSE 'past' END)
    || CASE WHEN v_admin THEN jsonb_build_object('is_deleted',h.is_deleted,
      'stamp',public.hr_latest_stamp('employee_job_history',h.id::text,h.stamp::text)) ELSE '{}'::jsonb END ORDER BY h.effdate DESC),'[]'::jsonb)
    INTO v_rows FROM public.jobhistory h JOIN public.employee e ON e.empno=h.empno
    LEFT JOIN public.job j ON j.jobcode=h.jobcode LEFT JOIN public.department d ON d.deptcode=h.deptcode
    WHERE h.empno=v_empno AND (NOT e.is_deleted OR v_admin) AND (p_status='all' OR h.is_deleted=(p_status='deleted'));
  RETURN jsonb_build_object('history',v_rows,'isAdmin',v_admin,'sourceDate',CURRENT_DATE);
END;
$$;

-- CREATE OR REPLACE preserves existing signatures, owners and EXECUTE grants.
-- hr_master_history_guard and all write/restore RPC permission checks are intact.
COMMIT;
