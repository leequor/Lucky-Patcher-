-- Archives remove master records from new selections without erasing history.
BEGIN;

CREATE OR REPLACE FUNCTION public.erp_catalogue_has_children(p_table regclass,p_row jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_fk record; v_exists boolean;
BEGIN
  IF p_table IN ('public.product'::regclass,'public.customer'::regclass) THEN RETURN false; END IF;
  FOR v_fk IN
    SELECT ns.nspname AS schema_name,cl.relname AS table_name,
      string_agg(format('to_jsonb(ch)->>%L = $1->>%L',ca.attname,pa.attname),' AND ' ORDER BY keys.ord) AS predicate
    FROM pg_catalog.pg_constraint fk JOIN pg_catalog.pg_class cl ON cl.oid=fk.conrelid
    JOIN pg_catalog.pg_namespace ns ON ns.oid=cl.relnamespace
    CROSS JOIN LATERAL unnest(fk.conkey,fk.confkey) WITH ORDINALITY AS keys(child_key,parent_key,ord)
    JOIN pg_catalog.pg_attribute ca ON ca.attrelid=fk.conrelid AND ca.attnum=keys.child_key
    JOIN pg_catalog.pg_attribute pa ON pa.attrelid=fk.confrelid AND pa.attnum=keys.parent_key
    WHERE fk.contype='f' AND fk.confrelid=p_table GROUP BY fk.oid,ns.nspname,cl.relname
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I ch WHERE %s AND public.erp_catalogue_row_active(to_jsonb(ch)))',v_fk.schema_name,v_fk.table_name,v_fk.predicate)
      INTO v_exists USING p_row;
    IF v_exists THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END;
$$;

-- Collecting existing debt only refreshes the sale stamp. The unchanged
-- relationship remains historical; inserts, header edits and restores still
-- require an active customer, as do every other catalogue child mutation.
CREATE OR REPLACE FUNCTION public.erp_catalogue_parent_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_parent jsonb; v_predicate text;
BEGIN
  IF NOT public.erp_catalogue_row_active(to_jsonb(NEW)) THEN RETURN NEW; END IF;
  -- The earlier sales trigger refreshes audit metadata. Stored generated empno
  -- is unavailable in a BEFORE trigger; its source salesperson_empno is checked.
  IF TG_OP='UPDATE' AND TG_RELID='public.sale'::regclass
     AND TG_ARGV[1]='public' AND TG_ARGV[2]='customer'
     AND (to_jsonb(NEW)-ARRAY['stamp','stamp_actor','stamp_action','empno'])=
         (to_jsonb(OLD)-ARRAY['stamp','stamp_actor','stamp_action','empno']) THEN RETURN NEW; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint fk
    CROSS JOIN LATERAL unnest(fk.conkey) AS keys(child_key)
    JOIN pg_catalog.pg_attribute ca ON ca.attrelid = fk.conrelid AND ca.attnum = keys.child_key
    WHERE fk.oid = TG_ARGV[0]::oid AND to_jsonb(NEW)->>ca.attname IS NULL
  ) THEN RETURN NEW; END IF;
  SELECT string_agg(format('to_jsonb(p)->>%L = $1->>%L', pa.attname, ca.attname), ' AND ' ORDER BY keys.ord)
    INTO v_predicate
    FROM pg_catalog.pg_constraint fk
    CROSS JOIN LATERAL unnest(fk.conkey, fk.confkey) WITH ORDINALITY keys(child_key, parent_key, ord)
    JOIN pg_catalog.pg_attribute ca ON ca.attrelid = fk.conrelid AND ca.attnum = keys.child_key
    JOIN pg_catalog.pg_attribute pa ON pa.attrelid = fk.confrelid AND pa.attnum = keys.parent_key
    WHERE fk.oid = TG_ARGV[0]::oid;
  IF v_predicate IS NULL THEN RAISE EXCEPTION 'Catalogue parent constraint is missing.' USING ERRCODE = '23503'; END IF;
  EXECUTE format('SELECT to_jsonb(p) FROM %I.%I p WHERE %s FOR UPDATE', TG_ARGV[1], TG_ARGV[2], v_predicate)
    INTO v_parent USING to_jsonb(NEW);
  IF v_parent IS NULL OR NOT public.erp_catalogue_row_active(v_parent) THEN
    RAISE EXCEPTION 'An active catalogue parent is required.' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

-- Keep collection of existing debt available. New sales still require an active
-- customer through the unchanged erp_sales_header_guard.
CREATE OR REPLACE FUNCTION public.erp_record_sale_payment(p_saleno text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sale public.sale; v_request uuid; v_existing public.sale_payment; v_amount numeric;
  v_date date; v_method text; v_reference text; v_balance numeric; v_total numeric; v_next text; v_receipt text;
BEGIN
  PERFORM public.erp_sales_require('sales.add');
  PERFORM public.erp_sales_input(p_input, ARRAY['paymentDate', 'amount', 'method', 'reference', 'requestId']);
  IF coalesce(p_input->>'amount', '') !~ '^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$'
     OR coalesce(p_input->>'paymentDate', '') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
     OR jsonb_typeof(p_input->'requestId') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_input->'method') IS DISTINCT FROM 'string'
     OR (p_input->>'reference' IS NOT NULL AND jsonb_typeof(p_input->'reference') <> 'string') THEN
    RAISE EXCEPTION 'Submit a valid payment with a request ID and at most two decimal places.' USING ERRCODE = '22023';
  END IF;
  v_amount := (p_input->>'amount')::numeric; v_date := (p_input->>'paymentDate')::date;
  v_request := (p_input->>'requestId')::uuid; v_method := p_input->>'method';
  v_reference := nullif(btrim(p_input->>'reference'), '');
  IF v_amount <= 0 OR v_amount > 9999999999.99 OR v_date > CURRENT_DATE
     OR v_method NOT IN ('cash', 'card', 'bank_transfer', 'check', 'other') OR length(v_reference) > 100 THEN
    RAISE EXCEPTION 'Check the payment amount, date, method and reference.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_sale FROM public.sale WHERE saleno = p_saleno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active sale was not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_existing FROM public.sale_payment WHERE request_id = v_request;
  IF FOUND THEN
    IF v_existing.saleno <> p_saleno OR v_existing.amount <> v_amount OR v_existing.payment_date <> v_date
       OR v_existing.method <> v_method OR v_existing.reference IS DISTINCT FROM v_reference OR v_existing.is_deleted THEN
      RAISE EXCEPTION 'This payment request ID was already used with different values.' USING ERRCODE = '23514';
    END IF;
    RETURN jsonb_build_object('success', true, 'receiptNumber', v_existing.receipt_no, 'replayed', true,
      'sale', public.erp_sale_json(p_saleno));
  END IF;
  IF v_sale.saledate IS NULL OR v_sale.saledate > CURRENT_DATE OR v_sale.saledate < DATE '1000-01-01'
     OR v_sale.custno IS NULL OR length(v_sale.custno) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Choose a customer and valid sale date (not in the future).' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.customer WHERE custno = v_sale.custno FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The sale customer is unavailable.' USING ERRCODE = '23514'; END IF;
  IF v_date < v_sale.saledate THEN RAISE EXCEPTION 'Payment date cannot be before the sale date.' USING ERRCODE = '22023'; END IF;
  SELECT total, balance INTO v_total, v_balance FROM public.erp_sale_totals(p_saleno);
  IF v_total <= 0 THEN RAISE EXCEPTION 'Add a priced line item before recording payment.' USING ERRCODE = '23514'; END IF;
  IF v_amount > v_balance THEN RAISE EXCEPTION 'Payment exceeds the remaining balance of %.', v_balance USING ERRCODE = '23514'; END IF;
  IF v_reference IS NOT NULL AND EXISTS(SELECT 1 FROM public.sale_payment
    WHERE saleno = p_saleno AND NOT is_deleted AND lower(btrim(reference)) = lower(v_reference)) THEN
    RAISE EXCEPTION 'This payment reference is already recorded on this sale.' USING ERRCODE = '23514';
  END IF;
  LOOP
    v_next := nextval('public.sale_receipt_number_seq')::text;
    v_receipt := 'OR-' || lpad(v_next, greatest(6, length(v_next)), '0');
    EXIT WHEN NOT EXISTS(SELECT 1 FROM public.sale_payment WHERE receipt_no = v_receipt);
  END LOOP;
  INSERT INTO public.sale_payment(saleno, payment_date, amount, method, reference, request_id, receipt_no, stamp)
    VALUES(p_saleno, v_date, v_amount, v_method, v_reference, v_request, v_receipt, clock_timestamp());
  UPDATE public.sale SET stamp = clock_timestamp() WHERE saleno = p_saleno;
  RETURN jsonb_build_object('success', true, 'receiptNumber', v_receipt, 'sale', public.erp_sale_json(p_saleno));
END;
$$;

-- History reports retain historical names and archived employees. Existing
-- report rights and salary masking apply; active master lists keep their scope.
CREATE OR REPLACE FUNCTION public.erp_report_employee_options(
    p_search TEXT DEFAULT '', p_offset INTEGER DEFAULT 0, p_limit INTEGER DEFAULT 50
)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_result JSONB;
BEGIN
    IF auth.uid() IS NULL
       OR NOT COALESCE(public.erp_has_right('reports.view'), false)
       OR NOT COALESCE(public.erp_has_right('reports.empJobHistory'), false) THEN
        RAISE EXCEPTION 'Report permission required.' USING ERRCODE = '42501';
    END IF;
    IF p_search IS NULL OR length(p_search) > 100 OR p_search ~ '[[:cntrl:]]'
       OR p_offset IS NULL OR p_offset < 0 OR p_offset > 10000000
       OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
        RAISE EXCEPTION 'Invalid employee filter.' USING ERRCODE = '22023';
    END IF;
    WITH filtered AS (
        SELECT e.empno::text AS id, e.empno::text AS employee_code,
          COALESCE(NULLIF(concat_ws(' ', e.firstname, e.lastname), ''), e.empno::text) AS name
        FROM public.employee AS e
        WHERE p_search = '' OR position(lower(p_search) IN lower(e.empno || ' ' || concat_ws(' ',e.firstname,e.lastname))) > 0
    ), page AS (
        SELECT f.id, f.employee_code, f.name FROM filtered AS f
        ORDER BY f.employee_code, f.id LIMIT p_limit OFFSET p_offset
    )
    SELECT jsonb_build_object(
        'rows', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'code', p.employee_code, 'name', p.name)
            ORDER BY p.employee_code, p.id) FROM page AS p), '[]'::jsonb),
        'total', (SELECT count(*) FROM filtered)
    ) INTO v_result;
    RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_report_data(
    p_report TEXT,
    p_start_date DATE DEFAULT NULL, p_end_date DATE DEFAULT NULL,
    p_top_n INTEGER DEFAULT 10, p_employee_id TEXT DEFAULT NULL,
    p_offset INTEGER DEFAULT 0, p_page_size INTEGER DEFAULT 100
)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
    v_code TEXT; v_rows JSONB := '[]'::jsonb; v_total BIGINT := 0;
    v_salary_visible BOOLEAN := false;
    v_employee public.erp_report_employee_records%ROWTYPE;
BEGIN
    v_code := CASE p_report
        WHEN 'top-customers' THEN 'reports.topCustomers'
        WHEN 'products' THEN 'reports.productMaster'
        WHEN 'top-products' THEN 'reports.topProducts'
        WHEN 'employees-active' THEN 'reports.activeEmployees'
        WHEN 'employees-all' THEN 'reports.allEmployees'
        WHEN 'employee-history' THEN 'reports.empJobHistory'
        WHEN 'top-sales' THEN 'reports.topSales'
        WHEN 'balances-transactions' THEN 'reports.topSales'
        WHEN 'balances-customers' THEN 'reports.topSales'
    END;
    IF v_code IS NULL THEN RAISE EXCEPTION 'Choose a valid report.' USING ERRCODE = '22023'; END IF;
    IF auth.uid() IS NULL
       OR NOT COALESCE(public.erp_has_right('reports.view'), false)
       OR NOT COALESCE(public.erp_has_right(v_code), false) THEN
        RAISE EXCEPTION 'Report permission required.' USING ERRCODE = '42501';
    END IF;
    IF p_top_n IS NULL OR p_top_n < 1 OR p_top_n > 100
       OR p_page_size IS NULL OR p_page_size < 1 OR p_page_size > 100
       OR p_offset IS NULL OR p_offset < 0 OR p_offset > 10000000
       OR (p_start_date IS NOT NULL AND (NOT isfinite(p_start_date) OR p_start_date < DATE '0001-01-01' OR p_start_date > DATE '9999-12-31'))
       OR (p_end_date IS NOT NULL AND (NOT isfinite(p_end_date) OR p_end_date < DATE '0001-01-01' OR p_end_date > DATE '9999-12-31'))
       OR (p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date) THEN
        RAISE EXCEPTION 'Invalid report filters.' USING ERRCODE = '22023';
    END IF;
    IF p_report = 'products' THEN
        WITH filtered AS (
            SELECT p.prodcode, p.description, p.unit, price.unitprice, price.effdate
            FROM public.product AS p LEFT JOIN LATERAL (
                SELECT ph.unitprice, ph.effdate FROM public.pricehist AS ph
                WHERE ph.prodcode = p.prodcode AND ph.is_deleted = false AND ph.effdate <= CURRENT_DATE
                ORDER BY ph.effdate DESC LIMIT 1
            ) AS price ON true WHERE p.is_deleted = false
        ), page AS (
            SELECT f.prodcode, f.description, f.unit, f.unitprice, f.effdate FROM filtered AS f
            ORDER BY f.prodcode LIMIT p_page_size OFFSET p_offset
        )
        SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'code', p.prodcode, 'description', p.description, 'unit', p.unit,
            'unitPrice', p.unitprice::text, 'priceEffectiveDate', p.effdate
        ) ORDER BY p.prodcode) FROM page AS p), '[]'::jsonb),
            (SELECT count(*) FROM filtered) INTO v_rows, v_total;
    ELSIF p_report IN ('employees-active', 'employees-all') THEN
        WITH filtered AS (
            SELECT e.id, e.employee_code, e.name, e.first_name, e.last_name, e.gender,
                e.birth_date, e.service_date, e.separation_date FROM public.erp_report_employee_records AS e
            WHERE p_report = 'employees-all' OR e.separation_date IS NULL
        ), page AS (
            SELECT f.id, f.employee_code, f.name, f.first_name, f.last_name, f.gender,
                f.birth_date, f.service_date, f.separation_date FROM filtered AS f
            ORDER BY f.employee_code, f.id LIMIT p_page_size OFFSET p_offset
        )
        SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', p.id, 'employeeCode', p.employee_code, 'name', p.name,
            'firstName', p.first_name, 'lastName', p.last_name, 'gender', p.gender,
            'birthDate', p.birth_date, 'serviceDate', p.service_date, 'separationDate', p.separation_date
        ) ORDER BY p.employee_code, p.id) FROM page AS p), '[]'::jsonb),
            (SELECT count(*) FROM filtered) INTO v_rows, v_total;
    ELSIF p_report = 'employee-history' THEN
        IF p_employee_id IS NULL OR p_employee_id !~ '^[A-Za-z0-9_-]{1,20}$' THEN
            RAISE EXCEPTION 'Select an employee.' USING ERRCODE = '22023';
        END IF;
        SELECT e.empno::text, e.empno::text,
            COALESCE(NULLIF(concat_ws(' ', e.firstname, e.lastname), ''), e.empno::text),
            e.firstname::text, e.lastname::text, e.gender::text, e.birthdate, e.hiredate, e.sepdate
        INTO v_employee FROM public.employee AS e
        WHERE e.empno = p_employee_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Employee is unavailable.' USING ERRCODE = '22023'; END IF;
        v_salary_visible := COALESCE(public.erp_has_right('employees.history.view'), false);
        WITH filtered AS (
            SELECT h.id, h.effdate AS effective_date, h.action, h.salary,
                j.jobcode, j.jobtitle, d.deptcode, d.deptname
            FROM public.jobhistory AS h
            LEFT JOIN public.job AS j ON j.jobcode = h.jobcode
            LEFT JOIN public.department AS d ON d.deptcode = h.deptcode
            WHERE h.is_deleted = false AND h.empno::text = v_employee.employee_code
                AND (p_start_date IS NULL OR h.effdate >= p_start_date)
                AND (p_end_date IS NULL OR h.effdate <= p_end_date)
        ), page AS (
            SELECT f.id, f.effective_date, f.action, f.salary, f.jobcode, f.jobtitle, f.deptcode, f.deptname
            FROM filtered AS f ORDER BY f.effective_date DESC, f.id LIMIT p_page_size OFFSET p_offset
        )
        SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', p.id, 'effectiveDate', p.effective_date, 'jobCode', p.jobcode,
            'jobTitle', p.jobtitle, 'departmentCode', p.deptcode, 'departmentName', p.deptname, 'action', p.action
        ) || CASE WHEN v_salary_visible THEN jsonb_build_object('salary', p.salary::text) ELSE '{}'::jsonb END
            ORDER BY p.effective_date DESC, p.id) FROM page AS p), '[]'::jsonb),
            (SELECT count(*) FROM filtered) INTO v_rows, v_total;
    ELSIF p_report = 'top-customers' THEN
        WITH ranked AS (
            SELECT c.custno, c.custname, count(*) AS sale_count, SUM(s.total) AS revenue
            FROM public.erp_report_sale_totals AS s JOIN public.customer AS c ON c.custno = s.custno
            WHERE (p_start_date IS NULL OR s.saledate >= p_start_date)
                AND (p_end_date IS NULL OR s.saledate <= p_end_date)
            GROUP BY c.custno, c.custname ORDER BY revenue DESC, c.custno LIMIT p_top_n
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object('code', r.custno, 'name', r.custname,
            'saleCount', r.sale_count, 'revenue', r.revenue::text) ORDER BY r.revenue DESC, r.custno), '[]'::jsonb), count(*)
        INTO v_rows, v_total FROM ranked AS r;
    ELSIF p_report = 'top-products' THEN
        WITH ranked AS (
            SELECT p.prodcode, p.description, SUM(d.quantity::numeric) AS quantity,
                SUM(ROUND(d.quantity::numeric * d.unitprice, 2)) AS revenue
            FROM public.sale AS s JOIN public.sale_detail AS d ON d.saleno = s.saleno AND d.is_deleted = false
            JOIN public.product AS p ON p.prodcode = d.prodcode AND p.is_deleted = false
            WHERE s.is_deleted = false AND (p_start_date IS NULL OR s.saledate >= p_start_date)
                AND (p_end_date IS NULL OR s.saledate <= p_end_date)
            GROUP BY p.prodcode, p.description ORDER BY revenue DESC, p.prodcode LIMIT p_top_n
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object('code', r.prodcode, 'name', r.description,
            'quantity', r.quantity::text, 'revenue', r.revenue::text) ORDER BY r.revenue DESC, r.prodcode), '[]'::jsonb), count(*)
        INTO v_rows, v_total FROM ranked AS r;
    ELSIF p_report IN ('top-sales', 'balances-transactions') THEN
        WITH filtered AS (
            SELECT s.saleno, s.saledate, s.total, s.paid, s.balance, c.custno, c.custname,
                NULLIF(concat_ws(' ', e.firstname, e.lastname), '') AS employee_name
            FROM public.erp_report_sale_totals AS s
            LEFT JOIN public.customer AS c ON c.custno = s.custno
            LEFT JOIN public.users AS u ON u.id = s.salesperson_id
            LEFT JOIN public.employee AS e ON e.empno = COALESCE(s.salesperson_empno, u.empno)
            WHERE (p_start_date IS NULL OR s.saledate >= p_start_date)
                AND (p_end_date IS NULL OR s.saledate <= p_end_date)
        ), page AS (
            SELECT f.saleno, f.saledate, f.total, f.paid, f.balance, f.custno, f.custname, f.employee_name
            FROM filtered AS f
            ORDER BY CASE WHEN p_report = 'top-sales' THEN f.total ELSE f.balance END DESC, f.saleno
            LIMIT (CASE WHEN p_report = 'top-sales' THEN p_top_n ELSE p_page_size END)
            OFFSET (CASE WHEN p_report = 'top-sales' THEN 0 ELSE p_offset END)
        )
        SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'transaction', p.saleno, 'saleDate', p.saledate, 'customerCode', p.custno,
            'customerName', p.custname, 'employeeName', p.employee_name,
            'total', p.total::text, 'paid', p.paid::text, 'balance', p.balance::text
        ) ORDER BY CASE WHEN p_report = 'top-sales' THEN p.total ELSE p.balance END DESC, p.saleno)
            FROM page AS p), '[]'::jsonb),
            (SELECT CASE WHEN p_report = 'top-sales' THEN LEAST(count(*), p_top_n) ELSE count(*) END FROM filtered)
        INTO v_rows, v_total;
    ELSIF p_report = 'balances-customers' THEN
        WITH filtered AS (
            SELECT c.custno, c.custname, count(*) AS sale_count,
                SUM(s.total) AS total, SUM(s.paid) AS paid, SUM(s.balance) AS balance
            FROM public.erp_report_sale_totals AS s JOIN public.customer AS c ON c.custno = s.custno
            WHERE (p_start_date IS NULL OR s.saledate >= p_start_date)
                AND (p_end_date IS NULL OR s.saledate <= p_end_date)
            GROUP BY c.custno, c.custname
        ), page AS (
            SELECT f.custno, f.custname, f.sale_count, f.total, f.paid, f.balance FROM filtered AS f
            ORDER BY f.balance DESC, f.custno LIMIT p_page_size OFFSET p_offset
        )
        SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('customerCode', p.custno, 'customerName', p.custname,
            'saleCount', p.sale_count, 'total', p.total::text, 'paid', p.paid::text, 'balance', p.balance::text)
            ORDER BY p.balance DESC, p.custno) FROM page AS p), '[]'::jsonb),
            (SELECT count(*) FROM filtered) INTO v_rows, v_total;
    END IF;
    RETURN jsonb_build_object('rows', v_rows, 'total', v_total,
        'generatedAt', statement_timestamp(), 'sourceDate', CURRENT_DATE, 'salaryVisible', v_salary_visible,
        'employee', CASE WHEN p_report = 'employee-history' THEN jsonb_build_object(
            'id', v_employee.id, 'code', v_employee.employee_code, 'name', v_employee.name) ELSE NULL END);
END;
$function$;

-- CREATE OR REPLACE retains existing owners and EXECUTE grants. No data changes.
COMMIT;
