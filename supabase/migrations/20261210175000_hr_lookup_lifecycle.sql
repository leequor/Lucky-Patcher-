BEGIN;

-- Prevent bypassing lifecycle guards with a direct update of is_deleted or a
-- hard DELETE. Whitelisted RPCs below perform exact individual-right checks.
REVOKE ALL ON public.department, public.job FROM PUBLIC, anon, authenticated;

-- The old audit functions log every UPDATE. Use the shared HR stamp/audit
-- triggers so unchanged lookup saves preserve both stamp and audit history.
DROP TRIGGER IF EXISTS job_audit_changes ON public.job;
DROP TRIGGER IF EXISTS department_audit_changes ON public.department;
CREATE TRIGGER zz_hr_stamp BEFORE INSERT OR UPDATE ON public.job FOR EACH ROW EXECUTE FUNCTION public.hr_stamp_change();
CREATE TRIGGER zz_hr_stamp BEFORE INSERT OR UPDATE ON public.department FOR EACH ROW EXECUTE FUNCTION public.hr_stamp_change();
CREATE TRIGGER hr_job_audit AFTER INSERT OR UPDATE ON public.job FOR EACH ROW EXECUTE FUNCTION public.hr_audit_master_change();
CREATE TRIGGER hr_department_audit AFTER INSERT OR UPDATE ON public.department FOR EACH ROW EXECUTE FUNCTION public.hr_audit_master_change();

CREATE OR REPLACE FUNCTION public.hr_lookup_parent_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NOT NEW.is_deleted OR OLD.is_deleted) THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Use soft deletion.' USING ERRCODE = '42501'; END IF;
  IF TG_TABLE_NAME = 'job' THEN
    IF EXISTS (SELECT 1 FROM public.employee_job_history h WHERE jobcode = OLD.jobcode AND NOT is_deleted
      AND NOT EXISTS(SELECT 1 FROM public.jobhistory j WHERE j.id=h.id))
      OR EXISTS (SELECT 1 FROM public.jobhistory WHERE jobcode = OLD.jobcode AND NOT is_deleted) THEN
      RAISE EXCEPTION 'job_has_children' USING ERRCODE = '23503';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM public.employee_job_history h WHERE deptcode = OLD.deptcode AND NOT is_deleted
      AND NOT EXISTS(SELECT 1 FROM public.jobhistory j WHERE j.id=h.id))
      OR EXISTS (SELECT 1 FROM public.jobhistory WHERE deptcode = OLD.deptcode AND NOT is_deleted) THEN
      RAISE EXCEPTION 'department_has_children' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hr_department_parent_guard BEFORE UPDATE OF is_deleted OR DELETE ON public.department
  FOR EACH ROW EXECUTE FUNCTION public.hr_lookup_parent_guard();
CREATE TRIGGER hr_job_parent_guard BEFORE UPDATE OF is_deleted OR DELETE ON public.job
  FOR EACH ROW EXECUTE FUNCTION public.hr_lookup_parent_guard();

CREATE OR REPLACE FUNCTION public.soft_delete_department(p_department_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.erp_has_right('departments.delete') THEN RAISE EXCEPTION 'Department delete right required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.department SET is_deleted = true, stamp = now() WHERE deptcode = p_department_id AND NOT is_deleted;
  RETURN jsonb_build_object('success', FOUND);
END;
$$;
CREATE OR REPLACE FUNCTION public.restore_department(p_department_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.erp_has_right('departments.restore') OR NOT public.hr_is_admin() THEN RAISE EXCEPTION 'Admin department restore right required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.department SET is_deleted = false, stamp = now() WHERE deptcode = p_department_id AND is_deleted;
  RETURN jsonb_build_object('success', FOUND);
END;
$$;
CREATE OR REPLACE FUNCTION public.soft_delete_job(p_job_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.erp_has_right('jobs.delete') THEN RAISE EXCEPTION 'Job delete right required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.job SET is_deleted = true, stamp = now() WHERE jobcode = p_job_id AND NOT is_deleted;
  RETURN jsonb_build_object('success', FOUND);
END;
$$;
CREATE OR REPLACE FUNCTION public.restore_job(p_job_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.erp_has_right('jobs.restore') OR NOT public.hr_is_admin() THEN RAISE EXCEPTION 'Admin job restore right required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.job SET is_deleted = false, stamp = now() WHERE jobcode = p_job_id AND is_deleted;
  RETURN jsonb_build_object('success', FOUND);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_hr_department(p_id text, p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_code text := upper(btrim(p_details->>'code')); v_name text := btrim(p_details->>'name');
BEGIN
  IF NOT public.erp_has_right(CASE WHEN p_id IS NULL THEN 'departments.add' ELSE 'departments.edit' END) THEN
    RAISE EXCEPTION 'Department right required.' USING ERRCODE = '42501';
  END IF;
  IF v_code IS NULL OR length(v_code) NOT BETWEEN 1 AND 20 OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 100
    OR length(coalesce(p_details->>'description', '')) > 500 THEN RAISE EXCEPTION 'Invalid department.' USING ERRCODE = '23514'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.department(deptcode, deptname, description) VALUES (v_code, v_name, nullif(btrim(p_details->>'description'), ''));
  ELSE
    -- Codes remain immutable so dependent records keep the same identity.
    IF v_code IS DISTINCT FROM p_id THEN RAISE EXCEPTION 'Department code is immutable.' USING ERRCODE = '23514'; END IF;
    UPDATE public.department SET deptname = v_name, description = nullif(btrim(p_details->>'description'), ''), stamp = now() WHERE deptcode = p_id AND NOT is_deleted;
    IF NOT FOUND THEN RAISE EXCEPTION 'Department not found.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN jsonb_build_object('success', true);
END;
$$;
CREATE OR REPLACE FUNCTION public.save_hr_job(p_id text, p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_code text := upper(btrim(p_details->>'code')); v_title text := btrim(p_details->>'title');
BEGIN
  IF NOT public.erp_has_right(CASE WHEN p_id IS NULL THEN 'jobs.add' ELSE 'jobs.edit' END) THEN
    RAISE EXCEPTION 'Job right required.' USING ERRCODE = '42501';
  END IF;
  IF v_code IS NULL OR length(v_code) NOT BETWEEN 1 AND 20 OR v_title IS NULL OR length(v_title) NOT BETWEEN 1 AND 100
    OR length(coalesce(p_details->>'description', '')) > 500 THEN RAISE EXCEPTION 'Invalid job.' USING ERRCODE = '23514'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.job(jobcode, jobtitle, description) VALUES (v_code, v_title, nullif(btrim(p_details->>'description'), ''));
  ELSE
    IF v_code IS DISTINCT FROM p_id THEN RAISE EXCEPTION 'Job code is immutable.' USING ERRCODE = '23514'; END IF;
    UPDATE public.job SET jobtitle = v_title, description = nullif(btrim(p_details->>'description'), ''), stamp = now() WHERE jobcode = p_id AND NOT is_deleted;
    IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_hr_history_options()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (public.erp_has_right('employees.history.add') OR public.erp_has_right('employees.history.edit')) THEN
    RAISE EXCEPTION 'History write right required.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'jobs', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', jobcode, 'code', jobcode, 'title', jobtitle) ORDER BY jobcode), '[]'::jsonb) FROM public.job WHERE NOT is_deleted),
    'departments', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', deptcode, 'code', deptcode, 'name', deptname) ORDER BY deptcode), '[]'::jsonb) FROM public.department WHERE NOT is_deleted)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_list_hr_lookups(p_kind text,p_search text DEFAULT '',p_status text DEFAULT 'active',p_page integer DEFAULT 1,p_page_size integer DEFAULT 10)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean:=public.hr_is_admin(); v_rows jsonb; v_total bigint;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN('jobs','departments') OR NOT public.erp_has_right(p_kind||'.view') THEN
    RAISE EXCEPTION 'Lookup view right required.' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN('active','deleted','all') OR p_page IS NULL OR p_page<1
    OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 100 OR p_search IS NULL OR length(p_search)>100 THEN
    RAISE EXCEPTION 'Invalid filters.' USING ERRCODE='23514'; END IF;
  IF NOT v_admin THEN p_status:='active'; END IF;
  WITH all_rows AS(
    SELECT jobcode::text AS code,jobtitle::text AS label,description,is_deleted,stamp::text AS stamp FROM public.job WHERE p_kind='jobs'
    UNION ALL SELECT deptcode::text,deptname::text,description,is_deleted,stamp::text FROM public.department WHERE p_kind='departments'
  ), filtered AS(SELECT * FROM all_rows WHERE (p_status='all' OR is_deleted=(p_status='deleted'))
    AND (p_search='' OR position(lower(p_search) IN lower(code||' '||label||' '||coalesce(description,'')))>0)),
  page_rows AS(SELECT * FROM filtered ORDER BY label,code LIMIT p_page_size OFFSET (p_page::bigint-1)*p_page_size)
  SELECT (SELECT count(*) FROM filtered),coalesce(jsonb_agg(jsonb_build_object('id',code,'code',code,'description',description)
    || jsonb_build_object(CASE WHEN p_kind='jobs' THEN 'title' ELSE 'name' END,label)
    || CASE WHEN v_admin THEN jsonb_build_object('is_deleted',is_deleted,
      'stamp',public.hr_latest_stamp(CASE p_kind WHEN 'jobs' THEN 'job' ELSE 'department' END,code,stamp)) ELSE '{}'::jsonb END ORDER BY label,code),'[]'::jsonb)
    INTO v_total,v_rows FROM page_rows;
  RETURN jsonb_build_object(p_kind,v_rows,'total',v_total,'isAdmin',v_admin);
END;
$$;

-- Restrictive policies apply to old permissive read policies too.
CREATE POLICY hr_department_read_gate ON public.department AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.erp_has_right('departments.view') AND (NOT is_deleted OR public.hr_is_admin()));
CREATE POLICY hr_job_read_gate ON public.job AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.erp_has_right('jobs.view') AND (NOT is_deleted OR public.hr_is_admin()));

REVOKE ALL ON FUNCTION public.hr_lookup_parent_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_hr_department(text,jsonb), public.save_hr_job(text,jsonb), public.erp_hr_history_options(), public.erp_list_hr_lookups(text,text,text,integer,integer), public.soft_delete_department(text), public.restore_department(text), public.soft_delete_job(text), public.restore_job(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_hr_department(text,jsonb), public.save_hr_job(text,jsonb), public.erp_hr_history_options(), public.erp_list_hr_lookups(text,text,text,integer,integer), public.soft_delete_department(text), public.restore_department(text), public.soft_delete_job(text), public.restore_job(text) TO authenticated;

COMMIT;
