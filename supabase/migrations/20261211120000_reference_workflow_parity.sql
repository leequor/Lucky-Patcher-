-- Additive reference workflow corrections; preserve existing rows, guards,
-- function identities and grants. Counts describe search matches before status/page.
BEGIN;

CREATE OR REPLACE FUNCTION public.erp_sales_list(
  p_search text DEFAULT '', p_status text DEFAULT 'active', p_page integer DEFAULT 1, p_page_size integer DEFAULT 20
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb; v_admin boolean;
BEGIN
  PERFORM public.erp_sales_require('sales.view');
  IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 21474836 OR p_page_size IS NULL
     OR p_page_size NOT BETWEEN 1 AND 100 OR p_search IS NULL OR length(p_search) > 100
     OR p_status IS NULL OR p_status NOT IN ('active', 'deleted', 'all') THEN
    RAISE EXCEPTION 'Invalid sales filters.' USING ERRCODE = '22023';
  END IF;
  v_admin := public.erp_sales_is_admin();
  IF NOT v_admin THEN
    IF p_status = 'deleted' THEN RAISE EXCEPTION 'Deleted sales require an administrator.' USING ERRCODE = '42501'; END IF;
    p_status := 'active';
  END IF;
  WITH searched AS (
    SELECT s.saleno, s.stamp, s.is_deleted FROM public.sale s
    LEFT JOIN public.customer c ON c.custno = s.custno
    LEFT JOIN public.users u ON u.id = s.salesperson_id
    LEFT JOIN public.employee e ON e.empno = coalesce(s.salesperson_empno, u.empno)
    WHERE (v_admin OR NOT s.is_deleted)
      AND (p_search = '' OR strpos(lower(concat_ws(' ', s.saleno, s.custno, c.custname,
           s.salesperson_id::text, s.salesperson_empno, u.name, u.empno, e.firstname, e.lastname)), lower(btrim(p_search))) > 0)
  ), matching AS (
    SELECT * FROM searched WHERE p_status = 'all' OR is_deleted = (p_status = 'deleted')
  ), paged AS (
    SELECT * FROM matching ORDER BY stamp DESC, saleno DESC
    LIMIT p_page_size OFFSET (p_page::bigint - 1) * p_page_size
  ) SELECT jsonb_build_object(
    'sales', coalesce((SELECT jsonb_agg(public.erp_sale_json(saleno) ORDER BY stamp DESC, saleno DESC) FROM paged), '[]'::jsonb),
    'total', (SELECT count(*) FROM matching), 'page', p_page, 'pageSize', p_page_size
  ) || CASE WHEN v_admin THEN jsonb_build_object('counts',(SELECT jsonb_build_object(
    'active',count(*) FILTER (WHERE NOT is_deleted),'deleted',count(*) FILTER (WHERE is_deleted),'all',count(*)) FROM searched))
    ELSE '{}'::jsonb END INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_list_employees(p_search text DEFAULT '',p_status text DEFAULT 'active',p_page integer DEFAULT 1,p_page_size integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean; v_status text; v_rows jsonb; v_total bigint; v_counts jsonb;
BEGIN
  IF NOT public.erp_has_right('employees.view') THEN RAISE EXCEPTION 'Employee view right required.' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN('active','deleted','all') OR p_page IS NULL OR p_page<1
    OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 100 OR p_search IS NULL OR length(p_search)>100 THEN
    RAISE EXCEPTION 'Invalid filters.' USING ERRCODE='23514'; END IF;
  v_admin:=public.hr_is_admin(); v_status:=CASE WHEN v_admin THEN p_status ELSE 'active' END;
  WITH searched AS(SELECT * FROM public.employee e WHERE (v_admin OR NOT e.is_deleted)
    AND (p_search='' OR position(lower(p_search) IN lower(e.empno||' '||coalesce(e.firstname,'')||' '||coalesce(e.lastname,'')))>0)),
  filtered AS(SELECT * FROM searched WHERE v_status='all' OR is_deleted=(v_status='deleted')),
  page_rows AS(SELECT * FROM filtered ORDER BY lastname,firstname,empno LIMIT p_page_size OFFSET (p_page::bigint-1)*p_page_size)
  SELECT (SELECT count(*) FROM filtered),coalesce(jsonb_agg(jsonb_build_object(
    'id',e.empno,'empno',e.empno,'name',concat_ws(' ',e.firstname,e.lastname),'firstname',e.firstname,'lastname',e.lastname,
    'first_name',e.firstname,'last_name',e.lastname,'gender',public.hr_gender_code(e.gender::text),'birthdate',e.birthdate,'birth_date',e.birthdate,
    'hiredate',e.hiredate,'service_date',e.hiredate,'sepdate',e.sepdate,'separation_date',e.sepdate,
    'current_job',(SELECT to_jsonb(a) FROM public.erp_employee_current_assignment(e.empno) a),
    'employment_status',CASE WHEN e.hiredate>CURRENT_DATE THEN 'future' WHEN e.sepdate<=CURRENT_DATE THEN 'separated' ELSE 'employed' END)
    || CASE WHEN v_admin THEN jsonb_build_object('is_deleted',e.is_deleted,
      'stamp',public.hr_latest_stamp('employee',e.empno,e.stamp::text)) ELSE '{}'::jsonb END
    ORDER BY e.lastname,e.firstname,e.empno),'[]'::jsonb),
    CASE WHEN v_admin THEN (SELECT jsonb_build_object('active',count(*) FILTER (WHERE NOT is_deleted),
      'deleted',count(*) FILTER (WHERE is_deleted),'all',count(*)) FROM searched) END
    INTO v_total,v_rows,v_counts FROM page_rows e;
  RETURN jsonb_build_object('employees',v_rows,'total',v_total,'isAdmin',v_admin)
    || CASE WHEN v_admin THEN jsonb_build_object('counts',v_counts) ELSE '{}'::jsonb END;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_list_hr_lookups(p_kind text,p_search text DEFAULT '',p_status text DEFAULT 'active',p_page integer DEFAULT 1,p_page_size integer DEFAULT 10)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean:=public.hr_is_admin(); v_rows jsonb; v_total bigint; v_counts jsonb;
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
  ), searched AS(SELECT * FROM all_rows WHERE (v_admin OR NOT is_deleted)
    AND (p_search='' OR position(lower(p_search) IN lower(code||' '||label||' '||coalesce(description,'')))>0)),
  filtered AS(SELECT * FROM searched WHERE p_status='all' OR is_deleted=(p_status='deleted')),
  page_rows AS(SELECT * FROM filtered ORDER BY label,code LIMIT p_page_size OFFSET (p_page::bigint-1)*p_page_size)
  SELECT (SELECT count(*) FROM filtered),coalesce(jsonb_agg(jsonb_build_object('id',code,'code',code,'description',description)
    || jsonb_build_object(CASE WHEN p_kind='jobs' THEN 'title' ELSE 'name' END,label)
    || CASE WHEN v_admin THEN jsonb_build_object('is_deleted',is_deleted,
      'stamp',public.hr_latest_stamp(CASE p_kind WHEN 'jobs' THEN 'job' ELSE 'department' END,code,stamp)) ELSE '{}'::jsonb END ORDER BY label,code),'[]'::jsonb),
    CASE WHEN v_admin THEN (SELECT jsonb_build_object('active',count(*) FILTER (WHERE NOT is_deleted),
      'deleted',count(*) FILTER (WHERE is_deleted),'all',count(*)) FROM searched) END
    INTO v_total,v_rows,v_counts FROM page_rows;
  RETURN jsonb_build_object(p_kind,v_rows,'total',v_total,'isAdmin',v_admin)
    || CASE WHEN v_admin THEN jsonb_build_object('counts',v_counts) ELSE '{}'::jsonb END;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sale_snapshot(p_saleno text, p_detail_status text DEFAULT 'active')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sale public.sale; v_admin boolean; v_details jsonb := '[]'; v_payments jsonb;
BEGIN
  PERFORM public.erp_sales_require('sales.view');
  v_admin := public.erp_sales_is_admin();
  SELECT * INTO v_sale FROM public.sale WHERE saleno = p_saleno AND (NOT is_deleted OR v_admin);
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale was not found.' USING ERRCODE = 'P0002'; END IF;
  IF p_detail_status IS NULL OR p_detail_status NOT IN ('active', 'deleted', 'all') THEN
    RAISE EXCEPTION 'Invalid line-item status.' USING ERRCODE = '22023';
  END IF;
  IF NOT v_admin THEN
    IF p_detail_status = 'deleted' THEN RAISE EXCEPTION 'Deleted lines require an administrator.' USING ERRCODE = '42501'; END IF;
    p_detail_status := 'active';
  END IF;
  IF public.erp_has_right('sales.detailView') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'productCode', d.prodcode, 'productDescription', p.description, 'productUnit', p.unit,
      'quantity', d.quantity::text, 'unitPrice', d.unitprice::text,
      'lineTotal', round(d.quantity * d.unitprice, 2)::numeric(24,2)::text
    ) || CASE WHEN v_admin THEN jsonb_build_object('isDeleted', d.is_deleted, 'stamp', d.stamp, 'stampAction', d.stamp_action, 'stampActor', d.stamp_actor) ELSE '{}'::jsonb END
      ORDER BY d.stamp, d.id), '[]'::jsonb) INTO v_details
    FROM public.sale_detail d LEFT JOIN public.product p ON p.prodcode = d.prodcode
    WHERE d.saleno = p_saleno AND (p_detail_status = 'all' OR d.is_deleted = (p_detail_status = 'deleted'));
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'receiptNumber', receipt_no, 'paymentDate', payment_date,
    'amount', amount::text, 'method', method, 'reference', reference
  ) || CASE WHEN v_admin THEN jsonb_build_object('isDeleted',is_deleted,'stamp',stamp,
    'stampAction',stamp_action,'stampActor',stamp_actor) ELSE '{}'::jsonb END
    ORDER BY payment_date DESC, stamp DESC, id), '[]'::jsonb) INTO v_payments
  FROM public.sale_payment WHERE saleno = p_saleno AND NOT is_deleted;
  RETURN jsonb_build_object('sale', public.erp_sale_json(p_saleno), 'details', v_details, 'payments', v_payments,
    'saleDate', v_sale.saledate) || (SELECT jsonb_build_object('total', round(total, 2)::numeric(24,2)::text,
    'paid', round(paid, 2)::numeric(24,2)::text, 'balance', round(balance, 2)::numeric(24,2)::text,
    'locked', paid > 0) FROM public.erp_sale_totals(p_saleno));
END;
$$;

CREATE OR REPLACE FUNCTION public.save_employee_history(p_employee_id text,p_history_id uuid,p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_empno text:=public.hr_employee_number(p_employee_id); v_salary text:=p_details->>'salary'; v_history public.jobhistory;
BEGIN
  IF NOT public.erp_has_right(CASE WHEN p_history_id IS NULL THEN 'employees.history.add' ELSE 'employees.history.edit' END) THEN
    RAISE EXCEPTION 'History right required.' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.employee WHERE empno=v_empno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee unavailable.' USING ERRCODE='P0002'; END IF;
  IF p_history_id IS NOT NULL THEN
    SELECT * INTO v_history FROM public.jobhistory WHERE id=p_history_id AND empno=v_empno AND NOT is_deleted FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'History not found.' USING ERRCODE='P0002'; END IF;
  END IF;
  IF v_salary IS NULL OR v_salary !~ '^[0-9]{1,8}([.][0-9]{1,2})?$'
     OR coalesce(p_details->>'effectiveDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     OR jsonb_typeof(p_details->'action') IS DISTINCT FROM 'string'
     OR p_details->>'action' NOT IN ('initial','promotion','transfer','salary','legacy')
     OR (p_details->>'action'='legacy' AND (p_history_id IS NULL OR v_history.action IS DISTINCT FROM 'legacy')) THEN
    RAISE EXCEPTION 'Invalid salary, history date or action.' USING ERRCODE='23514';
  END IF;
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
END $$;

-- Require reference fields at the database boundary while retaining imported
-- facts on unchanged updates and separate delete/restore operations.
CREATE OR REPLACE FUNCTION public.erp_catalogue_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_before jsonb; v_after jsonb; v_right text; v_action text;
  v_active boolean; v_was_active boolean; v_stamp_type text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Use soft deletion for catalogue records.' USING ERRCODE = '42501';
  END IF;
  v_after := to_jsonb(NEW);
  v_active := public.erp_catalogue_row_active(v_after);
  IF TG_OP = 'INSERT' THEN
    v_action := 'CREATED'; v_right := TG_ARGV[0] || '.add';
    IF NOT v_active THEN RAISE EXCEPTION 'New records must be active.' USING ERRCODE = '23514'; END IF;
  ELSE
    v_before := to_jsonb(OLD);
    v_was_active := public.erp_catalogue_row_active(v_before);
    IF v_before->>TG_ARGV[1] IS DISTINCT FROM v_after->>TG_ARGV[1] THEN
      RAISE EXCEPTION 'Catalogue identities cannot be changed.' USING ERRCODE = '23514';
    END IF;
    IF v_was_active IS DISTINCT FROM v_active THEN
      IF (v_before - ARRAY['is_deleted','deleted_at','stamp']) IS DISTINCT FROM
         (v_after - ARRAY['is_deleted','deleted_at','stamp']) THEN
        RAISE EXCEPTION 'Change lifecycle state separately from record details.' USING ERRCODE = '23514';
      END IF;
      IF v_active THEN
        v_action := 'RESTORED';
        v_right := CASE WHEN TG_ARGV[0] = 'products.price' THEN 'products.price.edit' ELSE TG_ARGV[0] || '.restore' END;
        IF NOT public.erp_catalogue_can_manage_deleted(v_right) THEN
          RAISE EXCEPTION 'Only active administrators can restore catalogue records.' USING ERRCODE = '42501';
        END IF;
      ELSE
        v_action := 'DELETED'; v_right := TG_ARGV[0] || '.delete';
        IF TG_ARGV[0] <> 'products.price' AND public.erp_catalogue_has_children(TG_RELID, v_before) THEN
          RAISE EXCEPTION 'active_children: active related records still exist.' USING ERRCODE = '23503';
        END IF;
      END IF;
    ELSE
      IF NOT v_active THEN RAISE EXCEPTION 'Restore the deleted record before editing it.' USING ERRCODE = '23514'; END IF;
      v_action := 'EDITED'; v_right := TG_ARGV[0] || '.edit';
    END IF;
  END IF;
  IF NOT COALESCE(public.erp_has_right(v_right), false)
     OR NOT COALESCE(public.erp_has_right(CASE WHEN TG_ARGV[0] = 'products.price' THEN 'products.view' ELSE TG_ARGV[0] || '.view' END), false) THEN
    RAISE EXCEPTION 'The catalogue action is not permitted.' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND (v_before - 'stamp') = (v_after - 'stamp') THEN RETURN OLD; END IF;

  IF TG_ARGV[0] = 'customers' THEN
    IF v_action IN ('CREATED','EDITED') AND
       (btrim(COALESCE(v_after->>'address','')) = '' OR btrim(COALESCE(v_after->>'payterm',v_after->>'pay_terms','')) = '') THEN
      RAISE EXCEPTION 'Customer address and payment terms are required.' USING ERRCODE = '23514';
    END IF;
    IF length(btrim(COALESCE(v_after->>'custno', v_after->>'code', ''))) NOT BETWEEN 1 AND 10
       OR length(btrim(COALESCE(v_after->>'custname', v_after->>'name', ''))) NOT BETWEEN 1 AND 100
       OR length(COALESCE(v_after->>'address', '')) > 200 THEN
      RAISE EXCEPTION 'Invalid customer fields.' USING ERRCODE = '23514';
    END IF;
    IF COALESCE(v_after->>'payterm',v_after->>'pay_terms') IS NOT NULL
       AND public.erp_catalogue_term(COALESCE(v_after->>'payterm',v_after->>'pay_terms')) NOT IN ('Net 15','Net 30','Net 45','COD','Prepaid') THEN
      RAISE EXCEPTION 'Invalid customer payment terms.' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_ARGV[0] = 'products' THEN
    IF length(btrim(COALESCE(v_after->>'prodcode', v_after->>'code', ''))) NOT BETWEEN 1 AND 20
       OR length(btrim(COALESCE(v_after->>'description', ''))) NOT BETWEEN 1 AND 200
       OR public.erp_catalogue_unit(COALESCE(v_after->>'unit', '')) NOT IN ('each','piece','box','pack','set','pair','kg','g','liter','meter','roll') THEN
      RAISE EXCEPTION 'Invalid product fields.' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF COALESCE(v_after->>'unitprice', v_after->>'amount') IS NULL
       OR COALESCE(v_after->>'effdate', v_after->>'effective_date') IS NULL
       OR (COALESCE(v_after->>'unitprice', v_after->>'amount'))::numeric NOT BETWEEN 0 AND 9999999999.99
       OR round((COALESCE(v_after->>'unitprice', v_after->>'amount'))::numeric,2) <> (COALESCE(v_after->>'unitprice', v_after->>'amount'))::numeric
       OR NOT isfinite((COALESCE(v_after->>'effdate', v_after->>'effective_date'))::date)
       OR (COALESCE(v_after->>'effdate', v_after->>'effective_date'))::date NOT BETWEEN DATE '0001-01-01' AND DATE '9999-12-31' THEN
      RAISE EXCEPTION 'Invalid product price.' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT typ.typname INTO v_stamp_type FROM pg_catalog.pg_attribute col
    JOIN pg_catalog.pg_type typ ON typ.oid = col.atttypid
    WHERE col.attrelid = TG_RELID AND col.attname = 'stamp' AND NOT col.attisdropped;
  IF v_stamp_type IS NOT NULL THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object('stamp',
      CASE WHEN v_stamp_type IN ('timestamp','timestamptz','date') THEN clock_timestamp()::text
      ELSE v_action || ' ' || auth.uid()::text || ' ' || to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') || ' UTC' END));
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
