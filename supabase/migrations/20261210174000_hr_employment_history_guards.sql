-- Reference HR masters are prerequisites; account identities remain separate.
BEGIN;

DO $$ BEGIN
  IF to_regprocedure('public.erp_has_right(text)') IS NULL THEN
    RAISE EXCEPTION 'Apply the access migration providing erp_has_right(text) before HR.' USING ERRCODE='42883';
  END IF;
END $$;

ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS stamp timestamptz NOT NULL DEFAULT now();
DO $$ DECLARE v_constraint record; BEGIN
  FOR v_constraint IN SELECT conname FROM pg_constraint
    WHERE conrelid='public.employee'::regclass AND contype='c' AND pg_get_constraintdef(oid) ~* '\mgender\M'
  LOOP EXECUTE format('ALTER TABLE public.employee DROP CONSTRAINT %I',v_constraint.conname); END LOOP;
END $$;
-- Preserve stored source labels; API writes use M/F/O and read projections
-- normalize known labels without an unauthenticated bulk data rewrite.
ALTER TABLE public.employee ADD CONSTRAINT hr_employee_gender
  CHECK(upper(btrim(gender::text)) IN('M','F','O','MALE','FEMALE','OTHER')) NOT VALID;
-- The portable prerequisites create employee/job/department, but not the
-- legacy assignment table. Its original composite values remain the business
-- identity; the UUID allows editing/restoring deleted date collisions safely.
CREATE TABLE IF NOT EXISTS public.jobhistory (
  empno varchar(20) NOT NULL REFERENCES public.employee(empno),
  jobcode text NOT NULL REFERENCES public.job(jobcode),
  effdate date NOT NULL,
  salary numeric(12,2) NOT NULL CHECK(salary>=0),
  deptcode text REFERENCES public.department(deptcode)
);
ALTER TABLE public.jobhistory ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE public.jobhistory ADD COLUMN IF NOT EXISTS action text NOT NULL DEFAULT 'initial';
ALTER TABLE public.jobhistory ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.jobhistory ADD COLUMN IF NOT EXISTS stamp timestamptz NOT NULL DEFAULT now();
DO $$ DECLARE v_constraint record; BEGIN
  FOR v_constraint IN SELECT conname FROM pg_constraint
    WHERE conrelid='public.jobhistory'::regclass AND contype='c' AND pg_get_constraintdef(oid) ~* '\maction\M'
  LOOP EXECUTE format('ALTER TABLE public.jobhistory DROP CONSTRAINT %I',v_constraint.conname); END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS hr_history_id ON public.jobhistory(id);
DO $$ DECLARE v_pk record; BEGIN
  SELECT conname,pg_get_constraintdef(oid) AS definition INTO v_pk FROM pg_constraint
    WHERE conrelid='public.jobhistory'::regclass AND contype='p';
  IF v_pk.conname IS NOT NULL AND v_pk.definition <> 'PRIMARY KEY (id)' THEN
    EXECUTE format('ALTER TABLE public.jobhistory DROP CONSTRAINT %I',v_pk.conname);
    ALTER TABLE public.jobhistory ADD CONSTRAINT hr_history_pkey PRIMARY KEY(id);
  ELSIF v_pk.conname IS NULL THEN
    ALTER TABLE public.jobhistory ADD CONSTRAINT hr_history_pkey PRIMARY KEY(id);
  END IF;
END $$;
-- Abort on ambiguous legacy duplicate dates; do not delete history to hide it.
CREATE UNIQUE INDEX IF NOT EXISTS hr_history_employee_date ON public.jobhistory(empno,effdate) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS hr_history_current ON public.jobhistory(empno,effdate DESC) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS hr_employee_names ON public.employee(lastname,firstname,empno) WHERE NOT is_deleted;

ALTER TABLE public.employee ADD CONSTRAINT hr_employee_dates CHECK (
  hiredate IS NOT NULL AND birthdate IS NOT NULL AND firstname IS NOT NULL AND lastname IS NOT NULL AND gender IS NOT NULL
  AND length(btrim(firstname)) BETWEEN 1 AND 100 AND length(btrim(lastname)) BETWEEN 1 AND 100
  AND hiredate BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
  AND birthdate BETWEEN DATE '0001-01-01' AND DATE '9999-12-31' AND birthdate < hiredate
  AND (sepdate IS NULL OR (sepdate >= hiredate AND sepdate <= DATE '9999-12-31'))
) NOT VALID;
ALTER TABLE public.jobhistory ADD CONSTRAINT hr_history_values CHECK (
  empno IS NOT NULL AND jobcode IS NOT NULL AND salary IS NOT NULL AND salary >= 0
  AND effdate IS NOT NULL AND effdate BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
  AND action IS NOT NULL AND action IN ('initial','promotion','transfer','salary')
) NOT VALID;

CREATE OR REPLACE FUNCTION public.hr_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role IN ('admin','superadmin'))
    AND (public.erp_has_right('employees.view') OR public.erp_has_right('employees.restore')
      OR public.erp_has_right('jobs.view') OR public.erp_has_right('jobs.restore')
      OR public.erp_has_right('departments.view') OR public.erp_has_right('departments.restore'));
$$;

-- Match catalogue stamps without changing a deployed text/timestamp column or
-- exposing the private audit log. Imported rows retain their original fallback.
CREATE OR REPLACE FUNCTION public.hr_latest_stamp(p_entity text,p_id text,p_fallback text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT COALESCE((SELECT
    (CASE action WHEN 'insert' THEN 'ADD' WHEN 'update' THEN 'EDIT' ELSE upper(action) END)
      || ' ' || actor_id::text || ' ' || to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS') || ' UTC'
    FROM public.audit_log WHERE entity_type=p_entity AND entity_id=p_id
    ORDER BY created_at DESC,id DESC LIMIT 1),p_fallback);
$$;
REVOKE ALL ON FUNCTION public.hr_latest_stamp(text,text,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.hr_gender_code(p_gender text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT CASE upper(btrim(p_gender)) WHEN 'MALE' THEN 'M' WHEN 'FEMALE' THEN 'F' WHEN 'OTHER' THEN 'O' ELSE upper(btrim(p_gender)) END;
$$;
REVOKE ALL ON FUNCTION public.hr_gender_code(text) FROM PUBLIC,anon,authenticated;

-- Compatibility only for explicit account links. Master creation never depends
-- on auth.users and UUIDs are not silently turned into employee numbers.
CREATE OR REPLACE FUNCTION public.hr_employee_number(p_id text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT empno::text FROM public.employee WHERE empno = p_id
  UNION ALL SELECT empno::text FROM public.users WHERE id::text = p_id AND empno IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.employee WHERE empno = p_id)
  LIMIT 1;
$$;

-- Copy only history whose account has a known employee master; unmatched rows
-- remain in their original table for explicit reconciliation by an administrator.
-- A reused UUID with different data is ambiguous. A second active row on the
-- same employee/date also fails the partial unique index; neither is discarded.
DO $$ DECLARE v_unlinked bigint; BEGIN
  IF EXISTS(SELECT 1 FROM public.employee_job_history h JOIN public.users u ON u.id=h.employee_id
    JOIN public.employee e ON e.empno=u.empno JOIN public.jobhistory j ON j.id=h.id
    WHERE ROW(j.empno,j.jobcode,j.effdate,j.salary,j.deptcode,j.action,j.is_deleted)
      IS DISTINCT FROM ROW(u.empno,h.jobcode,h.effective_date,h.salary,h.deptcode,h.action,h.is_deleted)) THEN
    RAISE EXCEPTION 'Conflicting history UUIDs require reconciliation before HR migration.' USING ERRCODE='23505';
  END IF;
  SELECT count(*) INTO v_unlinked FROM public.employee_job_history h JOIN public.users u ON u.id=h.employee_id
    WHERE NOT EXISTS(SELECT 1 FROM public.employee e WHERE e.empno=u.empno);
  IF v_unlinked>0 THEN RAISE WARNING '% unlinked legacy history rows retained in employee_job_history; reconcile explicit employee links.',v_unlinked; END IF;
END $$;
INSERT INTO public.jobhistory(id,empno,jobcode,effdate,salary,deptcode,action,is_deleted,stamp)
  SELECT h.id,u.empno,h.jobcode,h.effective_date,h.salary,h.deptcode,h.action,h.is_deleted,h.created_at
  FROM public.employee_job_history h JOIN public.users u ON u.id = h.employee_id
  JOIN public.employee e ON e.empno = u.empno
  WHERE NOT EXISTS (SELECT 1 FROM public.jobhistory j WHERE j.id = h.id);

-- Check both existing and copied rows. Preserve ambiguous data by stopping the
-- migration; an operator must reconcile it rather than silently dropping rows.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM public.jobhistory h
    LEFT JOIN public.employee e ON e.empno=h.empno
    LEFT JOIN public.job j ON j.jobcode=h.jobcode
    LEFT JOIN public.department d ON d.deptcode=h.deptcode
    WHERE NOT h.is_deleted AND (
      e.empno IS NULL OR e.is_deleted OR e.hiredate IS NULL OR h.effdate IS NULL
      OR h.effdate<e.hiredate OR (e.sepdate IS NOT NULL AND h.effdate>=e.sepdate)
      OR j.jobcode IS NULL OR j.is_deleted
      OR (h.deptcode IS NOT NULL AND (d.deptcode IS NULL OR d.is_deleted))
    )
  ) THEN
    RAISE EXCEPTION 'Active job history references unavailable records or dates outside employment; reconcile before HR migration.' USING ERRCODE='23514';
  END IF;
END $$;

ALTER TABLE public.employee ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobhistory ENABLE ROW LEVEL SECURITY;
-- Read RPCs below provide role-specific projections; direct REST cannot request
-- the hidden stamp/deletion fields or salaries through embedded relationships.
REVOKE ALL ON public.employee,public.jobhistory,public.employee_job_history FROM PUBLIC,anon,authenticated;
CREATE POLICY hr_master_read ON public.employee FOR SELECT TO authenticated
  USING (public.erp_has_right('employees.view'));
CREATE POLICY hr_master_read_gate ON public.employee AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.erp_has_right('employees.view') AND (NOT is_deleted OR public.hr_is_admin()));
CREATE POLICY hr_master_history_read ON public.jobhistory FOR SELECT TO authenticated
  USING (public.erp_has_right('employees.history.view'));
CREATE POLICY hr_master_history_gate ON public.jobhistory AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.erp_has_right('employees.history.view') AND (NOT is_deleted OR public.hr_is_admin())
    AND EXISTS (SELECT 1 FROM public.employee e WHERE e.empno = jobhistory.empno AND (NOT e.is_deleted OR public.hr_is_admin())));
CREATE POLICY hr_profile_history_gate ON public.employee_job_history AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.erp_has_right('employees.history.view') AND NOT is_deleted);

CREATE OR REPLACE FUNCTION public.hr_master_dates_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.hiredate IS DISTINCT FROM OLD.hiredate OR NEW.sepdate IS DISTINCT FROM OLD.sepdate)
    AND EXISTS (SELECT 1 FROM public.jobhistory h WHERE h.empno = NEW.empno AND NOT h.is_deleted
      AND (h.effdate < NEW.hiredate OR (NEW.sepdate IS NOT NULL AND h.effdate >= NEW.sepdate))) THEN
    RAISE EXCEPTION 'Correct history before changing employment dates.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hr_master_dates_guard BEFORE UPDATE OF hiredate,sepdate ON public.employee
  FOR EACH ROW EXECUTE FUNCTION public.hr_master_dates_guard();

CREATE OR REPLACE FUNCTION public.hr_master_history_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e public.employee;
BEGIN
  IF NEW.is_deleted THEN RETURN NEW; END IF;
  SELECT * INTO e FROM public.employee WHERE empno = NEW.empno FOR UPDATE;
  IF NOT FOUND OR e.is_deleted THEN RAISE EXCEPTION 'Employee is unavailable.' USING ERRCODE = '23503'; END IF;
  IF e.hiredate IS NULL OR NEW.effdate IS NULL OR NEW.effdate < e.hiredate OR (e.sepdate IS NOT NULL AND NEW.effdate >= e.sepdate) THEN
    RAISE EXCEPTION 'History date must fall within employment.' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.job WHERE jobcode = NEW.jobcode AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job is unavailable.' USING ERRCODE = '23503'; END IF;
  PERFORM 1 FROM public.department WHERE deptcode = NEW.deptcode AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Department is unavailable.' USING ERRCODE = '23503'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hr_master_history_guard BEFORE INSERT OR UPDATE ON public.jobhistory
  FOR EACH ROW EXECUTE FUNCTION public.hr_master_history_guard();

CREATE OR REPLACE FUNCTION public.save_employee_profile(p_employee_id text,p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_empno text := btrim(p_details->>'empno'); v_existing text; v_sep date := nullif(p_details->>'sepdate','')::date;
BEGIN
  IF NOT public.erp_has_right(CASE WHEN p_employee_id IS NULL THEN 'employees.add' ELSE 'employees.edit' END) THEN
    RAISE EXCEPTION 'Employee right required.' USING ERRCODE = '42501';
  END IF;
  IF v_empno IS NULL OR v_empno !~ '^[A-Za-z0-9_-]{1,20}$'
    OR length(btrim(coalesce(p_details->>'firstname',''))) NOT BETWEEN 1 AND 100
    OR length(btrim(coalesce(p_details->>'lastname',''))) NOT BETWEEN 1 AND 100
    OR p_details->>'gender' IS NULL OR p_details->>'gender' NOT IN ('M','F','O')
    OR coalesce(p_details->>'birthdate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    OR coalesce(p_details->>'hiredate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Complete the required employee fields.' USING ERRCODE = '23514';
  END IF;
  IF p_employee_id IS NULL THEN
    INSERT INTO public.employee(empno,firstname,lastname,gender,birthdate,hiredate,sepdate)
      VALUES(v_empno,btrim(p_details->>'firstname'),btrim(p_details->>'lastname'),p_details->>'gender',
        (p_details->>'birthdate')::date,(p_details->>'hiredate')::date,v_sep);
  ELSE
    v_existing := public.hr_employee_number(p_employee_id);
    IF v_existing IS NULL THEN RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002'; END IF;
    IF v_existing <> v_empno THEN RAISE EXCEPTION 'Employee number is immutable.' USING ERRCODE = '23514'; END IF;
    IF EXISTS(SELECT 1 FROM public.employee WHERE empno=v_existing AND sepdate IS DISTINCT FROM v_sep) THEN
      RAISE EXCEPTION 'Use the separate or reinstate action to change separation.' USING ERRCODE='23514';
    END IF;
    UPDATE public.employee SET firstname=btrim(p_details->>'firstname'),lastname=btrim(p_details->>'lastname'),
      gender=p_details->>'gender',birthdate=(p_details->>'birthdate')::date,hiredate=(p_details->>'hiredate')::date,stamp=now()
      WHERE empno=v_existing AND NOT is_deleted;
    IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN jsonb_build_object('success',true,'empno',v_empno);
END;
$$;

CREATE OR REPLACE FUNCTION public.change_employee_employment(p_employee_id text,p_action text,p_separation_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_empno text := public.hr_employee_number(p_employee_id); e public.employee;
BEGIN
  IF NOT public.erp_has_right('employees.edit') THEN RAISE EXCEPTION 'Employee edit right required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO e FROM public.employee WHERE empno=v_empno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee unavailable.' USING ERRCODE = 'P0002'; END IF;
  IF p_action='separate' AND p_separation_date IS NOT NULL THEN
    UPDATE public.employee SET sepdate=p_separation_date,stamp=now() WHERE empno=v_empno;
  ELSIF p_action='reinstate' AND p_separation_date IS NULL AND e.sepdate IS NOT NULL THEN
    UPDATE public.employee SET sepdate=NULL,stamp=now() WHERE empno=v_empno;
  ELSE RAISE EXCEPTION 'Invalid employment action.' USING ERRCODE = '23514'; END IF;
  RETURN jsonb_build_object('success',true);
END;
$$;

CREATE OR REPLACE FUNCTION public.hr_employee_delete_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_has_sales boolean;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Use soft deletion.' USING ERRCODE='42501'; END IF;
  IF NEW.is_deleted AND NOT OLD.is_deleted THEN
    IF EXISTS(SELECT 1 FROM public.jobhistory WHERE empno=OLD.empno AND NOT is_deleted)
      OR EXISTS(SELECT 1 FROM public.employee_job_history h JOIN public.users u ON u.id=h.employee_id
        WHERE u.empno=OLD.empno AND NOT h.is_deleted AND NOT EXISTS(SELECT 1 FROM public.jobhistory j WHERE j.id=h.id))
      OR EXISTS(SELECT 1 FROM public.sale s JOIN public.users u ON u.id=s.salesperson_id WHERE u.empno=OLD.empno AND NOT s.is_deleted) THEN
      RAISE EXCEPTION 'Employee has nondeleted history or sales.' USING ERRCODE='23503';
    END IF;
    IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sale' AND column_name='salesperson_empno') THEN
      IF EXISTS(SELECT 1 FROM public.sale WHERE salesperson_empno=OLD.empno AND NOT is_deleted) THEN
        RAISE EXCEPTION 'Employee has sales.' USING ERRCODE='23503';
      END IF;
    END IF;
    IF to_regclass('public.sales') IS NOT NULL
      AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales' AND column_name='empno')
      AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales' AND column_name='is_deleted') THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.sales WHERE empno=$1 AND NOT is_deleted)' INTO v_has_sales USING OLD.empno;
      IF v_has_sales THEN RAISE EXCEPTION 'Employee has legacy sales.' USING ERRCODE='23503'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hr_employee_delete_guard BEFORE UPDATE OF is_deleted OR DELETE ON public.employee
  FOR EACH ROW EXECUTE FUNCTION public.hr_employee_delete_guard();

CREATE OR REPLACE FUNCTION public.soft_delete_employee_master(p_employee_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.erp_has_right('employees.delete') THEN RAISE EXCEPTION 'Employee delete right required.' USING ERRCODE='42501'; END IF;
  UPDATE public.employee SET is_deleted=true,stamp=now() WHERE empno=public.hr_employee_number(p_employee_id) AND NOT is_deleted;
  RETURN jsonb_build_object('success',FOUND);
END;
$$;
CREATE OR REPLACE FUNCTION public.restore_employee_master(p_employee_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.hr_is_admin() OR NOT public.erp_has_right('employees.restore') THEN RAISE EXCEPTION 'Admin restore right required.' USING ERRCODE='42501'; END IF;
  UPDATE public.employee SET is_deleted=false,stamp=now() WHERE empno=public.hr_employee_number(p_employee_id) AND is_deleted;
  RETURN jsonb_build_object('success',FOUND);
END;
$$;
-- Disable old auth-profile lifecycle overloads; they conflated account deletion
-- with employment. UUID API compatibility resolves the optional link instead.
REVOKE ALL ON FUNCTION public.soft_delete_employee(uuid),public.restore_employee(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.soft_delete_employee(p_employee_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  SELECT public.soft_delete_employee_master(p_employee_id::text);
$$;
CREATE OR REPLACE FUNCTION public.restore_employee(p_employee_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  SELECT public.restore_employee_master(p_employee_id::text);
$$;
GRANT EXECUTE ON FUNCTION public.soft_delete_employee(uuid),public.restore_employee(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_employee_history(p_employee_id text,p_history_id uuid,p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_empno text := public.hr_employee_number(p_employee_id); v_salary text := p_details->>'salary';
BEGIN
  IF NOT public.erp_has_right(CASE WHEN p_history_id IS NULL THEN 'employees.history.add' ELSE 'employees.history.edit' END) THEN
    RAISE EXCEPTION 'History right required.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.employee WHERE empno=v_empno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee unavailable.' USING ERRCODE='P0002'; END IF;
  IF v_salary IS NULL OR v_salary !~ '^[0-9]{1,8}([.][0-9]{1,2})?$'
    OR coalesce(p_details->>'effectiveDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Invalid salary or history date.' USING ERRCODE='23514'; END IF;
  IF p_history_id IS NULL THEN
    INSERT INTO public.jobhistory(empno,jobcode,effdate,salary,deptcode,action)
      VALUES(v_empno,p_details->>'jobCode',(p_details->>'effectiveDate')::date,v_salary::numeric,p_details->>'departmentCode',p_details->>'action');
  ELSE
    UPDATE public.jobhistory SET jobcode=p_details->>'jobCode',effdate=(p_details->>'effectiveDate')::date,stamp=now(),
      salary=v_salary::numeric,deptcode=p_details->>'departmentCode',action=p_details->>'action'
      WHERE id=p_history_id AND empno=v_empno AND NOT is_deleted;
    IF NOT FOUND THEN RAISE EXCEPTION 'History not found.' USING ERRCODE='P0002'; END IF;
  END IF;
  RETURN jsonb_build_object('success',true);
END;
$$;
CREATE OR REPLACE FUNCTION public.delete_employee_history(p_employee_id text,p_history_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.erp_has_right('employees.history.delete') THEN RAISE EXCEPTION 'History delete right required.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.employee WHERE empno=public.hr_employee_number(p_employee_id) AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee unavailable.' USING ERRCODE='P0002'; END IF;
  UPDATE public.jobhistory SET is_deleted=true,stamp=now() WHERE id=p_history_id AND empno=public.hr_employee_number(p_employee_id) AND NOT is_deleted;
  IF NOT FOUND THEN RAISE EXCEPTION 'History not found.' USING ERRCODE='P0002'; END IF;
  RETURN jsonb_build_object('success',true);
END;
$$;
CREATE OR REPLACE FUNCTION public.restore_employee_history(p_employee_id text,p_history_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.hr_is_admin() OR NOT public.erp_has_right('employees.restore') THEN RAISE EXCEPTION 'Admin history restore required.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.employee WHERE empno=public.hr_employee_number(p_employee_id) AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restore employee first.' USING ERRCODE='23503'; END IF;
  UPDATE public.jobhistory SET is_deleted=false,stamp=now() WHERE id=p_history_id AND empno=public.hr_employee_number(p_employee_id) AND is_deleted;
  IF NOT FOUND THEN RAISE EXCEPTION 'History not found.' USING ERRCODE='P0002'; END IF;
  RETURN jsonb_build_object('success',true);
END;
$$;

CREATE OR REPLACE VIEW public.erp_employee_active WITH(security_barrier=true) AS
  SELECT empno::text AS id,empno,concat_ws(' ',firstname,lastname) AS name,hiredate,sepdate,
    hiredate AS service_date,sepdate AS separation_date
  FROM public.employee WHERE NOT is_deleted AND hiredate<=CURRENT_DATE AND (sepdate IS NULL OR sepdate>CURRENT_DATE)
    AND (public.erp_has_right('employees.view') OR public.erp_has_right('sales.view') OR public.erp_has_right('sales.add') OR public.erp_has_right('sales.edit')
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.activeEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.allEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.empJobHistory')));
CREATE OR REPLACE FUNCTION public.erp_employee_current_assignment(p_employee_id text)
RETURNS TABLE(jobcode text,jobtitle text,deptcode text,deptname text,effective_date date,action text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT h.jobcode::text,j.jobtitle::text,h.deptcode::text,d.deptname::text,h.effdate,h.action
  FROM public.employee e
  LEFT JOIN LATERAL (SELECT * FROM public.jobhistory WHERE empno=e.empno AND NOT is_deleted AND effdate<=CURRENT_DATE ORDER BY effdate DESC LIMIT 1) h ON true
  LEFT JOIN public.job j ON j.jobcode=h.jobcode AND NOT j.is_deleted
  LEFT JOIN public.department d ON d.deptcode=h.deptcode AND NOT d.is_deleted
     WHERE (public.erp_has_right('employees.view') OR public.erp_has_right('sales.view') OR public.erp_has_right('sales.add') OR public.erp_has_right('sales.edit')
        OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.activeEmployees'))
        OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.allEmployees'))
        OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.empJobHistory')))
     AND e.empno=public.hr_employee_number(p_employee_id)
    AND NOT e.is_deleted AND e.hiredate<=CURRENT_DATE AND (e.sepdate IS NULL OR e.sepdate>CURRENT_DATE)
    AND h.id IS NOT NULL;
$$;
CREATE OR REPLACE VIEW public.erp_employee_current_job WITH(security_barrier=true) AS
  SELECT e.*,h.jobcode,h.jobtitle,h.deptcode,h.deptname,h.effective_date,h.action
  FROM public.erp_employee_active e LEFT JOIN LATERAL public.erp_employee_current_assignment(e.id) h ON true;
GRANT SELECT ON public.erp_employee_active,public.erp_employee_current_job TO authenticated;

-- Legacy selector/view contracts retain UUID ids, but only explicitly linked,
-- currently employed master records qualify. New consumers use empno views.
CREATE OR REPLACE VIEW public.employee_active WITH(security_invoker=true) AS
  SELECT u.id,u.name,u.email,u.role,u.created_at,e.hiredate AS service_date,e.sepdate AS separation_date,u.is_deleted,u.empno
  FROM public.users u JOIN public.erp_employee_active e ON e.empno=u.empno WHERE NOT u.is_deleted;
-- Preserve the already-installed view column types (legacy varchar vs text)
-- so existing dependent reports survive CREATE OR REPLACE unchanged.
DO $$ DECLARE v_columns text; BEGIN
  SELECT string_agg(format('s.%I::%s AS %I',attname,format_type(atttypid,atttypmod),attname),',' ORDER BY attnum)
    INTO v_columns FROM pg_attribute WHERE attrelid='public.employee_current_job'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE 'CREATE OR REPLACE VIEW public.employee_current_job WITH(security_invoker=true) AS SELECT '||v_columns||
    ' FROM (SELECT u.id AS employee_id,u.name AS employee_name,u.email,u.role,u.service_date,u.separation_date,'||
    'h.jobcode,h.jobtitle,h.deptcode,h.deptname,h.effective_date,h.action FROM public.employee_active u '||
    'LEFT JOIN LATERAL public.erp_employee_current_assignment(u.empno) h ON true) s';
END $$;

DROP FUNCTION IF EXISTS public.erp_list_employees(text,text,text,integer,integer);
CREATE OR REPLACE FUNCTION public.erp_list_employees(p_search text DEFAULT '',p_status text DEFAULT 'active',p_page integer DEFAULT 1,p_page_size integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean; v_status text; v_rows jsonb; v_total bigint;
BEGIN
  IF NOT public.erp_has_right('employees.view') THEN RAISE EXCEPTION 'Employee view right required.' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN('active','deleted','all') OR p_page IS NULL OR p_page<1
    OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 100 OR p_search IS NULL OR length(p_search)>100 THEN
    RAISE EXCEPTION 'Invalid filters.' USING ERRCODE='23514'; END IF;
  v_admin:=public.hr_is_admin(); v_status:=CASE WHEN v_admin THEN p_status ELSE 'active' END;
  WITH filtered AS(SELECT * FROM public.employee e WHERE (v_status='all' OR e.is_deleted=(v_status='deleted'))
    AND (p_search='' OR position(lower(p_search) IN lower(e.empno||' '||coalesce(e.firstname,'')||' '||coalesce(e.lastname,'')))>0)),
  page_rows AS(SELECT * FROM filtered ORDER BY lastname,firstname,empno LIMIT p_page_size OFFSET (p_page::bigint-1)*p_page_size)
  SELECT (SELECT count(*) FROM filtered),coalesce(jsonb_agg(jsonb_build_object(
    'id',e.empno,'empno',e.empno,'name',concat_ws(' ',e.firstname,e.lastname),'firstname',e.firstname,'lastname',e.lastname,
    'first_name',e.firstname,'last_name',e.lastname,'gender',public.hr_gender_code(e.gender::text),'birthdate',e.birthdate,'birth_date',e.birthdate,
    'hiredate',e.hiredate,'service_date',e.hiredate,'sepdate',e.sepdate,'separation_date',e.sepdate,
    'current_job',(SELECT to_jsonb(a) FROM public.erp_employee_current_assignment(e.empno) a),
    'employment_status',CASE WHEN e.hiredate>CURRENT_DATE THEN 'future' WHEN e.sepdate<=CURRENT_DATE THEN 'separated' ELSE 'employed' END)
    || CASE WHEN v_admin THEN jsonb_build_object('is_deleted',e.is_deleted,
      'stamp',public.hr_latest_stamp('employee',e.empno,e.stamp::text)) ELSE '{}'::jsonb END
    ORDER BY e.lastname,e.firstname,e.empno),'[]'::jsonb) INTO v_total,v_rows FROM page_rows e;
  RETURN jsonb_build_object('employees',v_rows,'total',v_total,'isAdmin',v_admin);
END;
$$;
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
      WHEN e.hiredate<=CURRENT_DATE AND (e.sepdate IS NULL OR e.sepdate>CURRENT_DATE)
        AND h.id=(SELECT current_row.id FROM public.jobhistory current_row
          WHERE current_row.empno=e.empno AND NOT current_row.is_deleted AND current_row.effdate<=CURRENT_DATE
          ORDER BY current_row.effdate DESC LIMIT 1) THEN 'current' ELSE 'past' END)
    || CASE WHEN v_admin THEN jsonb_build_object('is_deleted',h.is_deleted,
      'stamp',public.hr_latest_stamp('employee_job_history',h.id::text,h.stamp::text)) ELSE '{}'::jsonb END ORDER BY h.effdate DESC),'[]'::jsonb)
    INTO v_rows FROM public.jobhistory h JOIN public.employee e ON e.empno=h.empno
    LEFT JOIN public.job j ON j.jobcode=h.jobcode LEFT JOIN public.department d ON d.deptcode=h.deptcode
    WHERE h.empno=v_empno AND NOT e.is_deleted AND (p_status='all' OR h.is_deleted=(p_status='deleted'));
  RETURN jsonb_build_object('history',v_rows,'isAdmin',v_admin,'sourceDate',CURRENT_DATE);
END;
$$;

-- Run after other BEFORE triggers so a stamp-only/no-op save keeps the original
-- stamp. Generated compatibility aliases (jobdesc) are populated after BEFORE
-- triggers; exclude them when comparing the actual writable business fields.
CREATE OR REPLACE FUNCTION public.hr_stamp_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_ignored text[]; v_stamp_type text; v_action text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated actor required.' USING ERRCODE='42501'; END IF;
  SELECT COALESCE(array_agg(a.attname::text) FILTER (WHERE a.attgenerated<>''),ARRAY[]::text[]) || ARRAY['stamp'],
    max(t.typname::text) FILTER (WHERE a.attname='stamp') INTO v_ignored,v_stamp_type
    FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
    WHERE a.attrelid=TG_RELID AND a.attnum>0 AND NOT a.attisdropped;
  IF TG_OP='UPDATE' AND (to_jsonb(OLD)-v_ignored) IS NOT DISTINCT FROM (to_jsonb(NEW)-v_ignored) THEN RETURN OLD; END IF;
  v_action:=CASE WHEN TG_OP='INSERT' THEN 'ADD' WHEN NOT OLD.is_deleted AND NEW.is_deleted THEN 'DELETE'
    WHEN OLD.is_deleted AND NOT NEW.is_deleted THEN 'RESTORE' ELSE 'EDIT' END;
  NEW:=jsonb_populate_record(NEW,jsonb_build_object('stamp',
    CASE WHEN v_stamp_type IN('timestamp','timestamptz','date') THEN clock_timestamp()::text
      ELSE v_action||' '||auth.uid()::text||' '||to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')||' UTC' END));
  RETURN NEW;
END;
$$;
CREATE TRIGGER zz_hr_stamp BEFORE INSERT OR UPDATE ON public.employee FOR EACH ROW EXECUTE FUNCTION public.hr_stamp_change();
CREATE TRIGGER zz_hr_stamp BEFORE INSERT OR UPDATE ON public.jobhistory FOR EACH ROW EXECUTE FUNCTION public.hr_stamp_change();

-- All four HR entities share no-op suppression and authenticated audit stamps.
CREATE OR REPLACE FUNCTION public.hr_audit_master_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_before jsonb; v_after jsonb:=to_jsonb(NEW); v_action text:='insert';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated actor required.' USING ERRCODE='42501'; END IF;
  IF TG_OP='UPDATE' THEN
    v_before:=to_jsonb(OLD);
    IF (v_before-'stamp') IS NOT DISTINCT FROM (v_after-'stamp') THEN RETURN NEW; END IF;
    v_action:=CASE WHEN NOT OLD.is_deleted AND NEW.is_deleted THEN 'delete'
      WHEN OLD.is_deleted AND NOT NEW.is_deleted THEN 'restore' ELSE 'update' END;
  END IF;
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details,created_at)
    VALUES(CASE WHEN TG_TABLE_NAME='jobhistory' THEN 'employee_job_history' ELSE TG_TABLE_NAME END,
      CASE TG_TABLE_NAME WHEN 'employee' THEN v_after->>'empno' WHEN 'jobhistory' THEN v_after->>'id'
        WHEN 'job' THEN v_after->>'jobcode' ELSE v_after->>'deptcode' END,
      v_action,auth.uid(),jsonb_build_object('before',v_before,'after',v_after),clock_timestamp());
  RETURN NEW;
END;
$$;
CREATE TRIGGER hr_master_audit AFTER INSERT OR UPDATE ON public.employee FOR EACH ROW EXECUTE FUNCTION public.hr_audit_master_change();
CREATE TRIGGER hr_history_audit AFTER INSERT OR UPDATE ON public.jobhistory FOR EACH ROW EXECUTE FUNCTION public.hr_audit_master_change();

REVOKE ALL ON FUNCTION public.hr_stamp_change(),public.hr_master_dates_guard(),public.hr_master_history_guard(),public.hr_employee_delete_guard(),public.hr_audit_master_change(),public.hr_employee_number(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hr_is_admin(),public.save_employee_profile(text,jsonb),public.change_employee_employment(text,text,date),public.soft_delete_employee_master(text),public.restore_employee_master(text),public.save_employee_history(text,uuid,jsonb),public.delete_employee_history(text,uuid),public.restore_employee_history(text,uuid),public.erp_employee_current_assignment(text),public.erp_list_employees(text,text,integer,integer),public.erp_list_employee_history(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hr_is_admin(),public.save_employee_profile(text,jsonb),public.change_employee_employment(text,text,date),public.soft_delete_employee_master(text),public.restore_employee_master(text),public.save_employee_history(text,uuid,jsonb),public.delete_employee_history(text,uuid),public.restore_employee_history(text,uuid),public.erp_employee_current_assignment(text),public.erp_list_employees(text,text,integer,integer),public.erp_list_employee_history(text,text) TO authenticated;
COMMIT;
