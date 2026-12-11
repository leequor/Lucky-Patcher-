-- Requires public.erp_has_right(text), HR master/history and sales master links.
-- Report-only grants must never grant SELECT on salary or underlying ERP tables.
BEGIN;

CREATE OR REPLACE FUNCTION public.erp_report_permissions()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $function$
    SELECT jsonb_object_agg(code, COALESCE(public.erp_has_right(code), false))
    FROM unnest(ARRAY[
        'reports.view', 'reports.topCustomers', 'reports.productMaster',
        'reports.topProducts', 'reports.activeEmployees', 'reports.allEmployees',
        'reports.empJobHistory', 'reports.topSales'
    ]) AS rights(code);
$function$;

-- Employment belongs to the employee master. Account creation, blocking or
-- deletion must not create, remove or change an employment record.
CREATE OR REPLACE VIEW public.erp_report_employee_records
WITH (security_invoker = true) AS
SELECT
    e.empno::text AS id,
    e.empno::text AS employee_code,
    COALESCE(NULLIF(concat_ws(' ', e.firstname, e.lastname), ''), e.empno::text) AS name,
    e.firstname::text AS first_name, e.lastname::text AS last_name,
    e.gender::text AS gender, e.birthdate AS birth_date,
    e.hiredate AS service_date, e.sepdate AS separation_date
FROM public.employee AS e
WHERE e.is_deleted = false;

-- Aggregate children separately before joining, so multiple lines/payments
-- cannot multiply totals. Persisted sale-line prices are the historical price.
CREATE OR REPLACE VIEW public.erp_report_sale_totals
WITH (security_invoker = true) AS
SELECT s.saleno, s.custno, s.salesperson_id, s.salesperson_empno, s.saledate,
    COALESCE(lines.total, 0::numeric) AS total,
    COALESCE(payments.paid, 0::numeric) AS paid,
    COALESCE(lines.total, 0::numeric) - COALESCE(payments.paid, 0::numeric) AS balance
FROM public.sale AS s
LEFT JOIN (
    SELECT d.saleno, SUM(ROUND(d.quantity::numeric * d.unitprice, 2)) AS total
    FROM public.sale_detail AS d WHERE d.is_deleted = false GROUP BY d.saleno
) AS lines ON lines.saleno = s.saleno
LEFT JOIN (
    SELECT p.saleno, SUM(p.amount) AS paid
    FROM public.sale_payment AS p WHERE p.is_deleted = false GROUP BY p.saleno
) AS payments ON payments.saleno = s.saleno
WHERE s.is_deleted = false;

REVOKE ALL ON public.erp_report_employee_records, public.erp_report_sale_totals
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.erp_report_employee_options(
    p_search TEXT DEFAULT '', p_offset INTEGER DEFAULT 0, p_limit INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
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
        SELECT e.id, e.employee_code, e.name FROM public.erp_report_employee_records AS e
        WHERE p_search = '' OR position(lower(p_search) IN lower(e.employee_code || ' ' || e.name)) > 0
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
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
    v_code TEXT;
    v_rows JSONB := '[]'::jsonb;
    v_total BIGINT := 0;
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
    IF v_code IS NULL THEN
        RAISE EXCEPTION 'Choose a valid report.' USING ERRCODE = '22023';
    END IF;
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
            FROM public.product AS p
            LEFT JOIN LATERAL (
                SELECT ph.unitprice, ph.effdate FROM public.pricehist AS ph
                WHERE ph.prodcode = p.prodcode AND ph.is_deleted = false AND ph.effdate <= CURRENT_DATE
                ORDER BY ph.effdate DESC LIMIT 1
            ) AS price ON true
            WHERE p.is_deleted = false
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
                e.birth_date, e.service_date, e.separation_date
            FROM public.erp_report_employee_records AS e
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
        SELECT e.id, e.employee_code, e.name, e.first_name, e.last_name,
            e.gender, e.birth_date, e.service_date, e.separation_date
        INTO v_employee FROM public.erp_report_employee_records AS e
        WHERE e.id = p_employee_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Employee is unavailable.' USING ERRCODE = '22023';
        END IF;
        v_salary_visible := COALESCE(public.erp_has_right('employees.history.view'), false);
        WITH filtered AS (
            SELECT h.id, h.effdate AS effective_date, h.action, h.salary,
                j.jobcode, j.jobtitle, d.deptcode, d.deptname
            FROM public.jobhistory AS h
            LEFT JOIN public.job AS j ON j.jobcode = h.jobcode AND j.is_deleted = false
            LEFT JOIN public.department AS d ON d.deptcode = h.deptcode AND d.is_deleted = false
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
            FROM public.erp_report_sale_totals AS s
            JOIN public.customer AS c ON c.custno = s.custno AND c.is_deleted = false
            WHERE (p_start_date IS NULL OR s.saledate >= p_start_date)
                AND (p_end_date IS NULL OR s.saledate <= p_end_date)
            GROUP BY c.custno, c.custname
            ORDER BY revenue DESC, c.custno LIMIT p_top_n
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object('code', r.custno, 'name', r.custname,
            'saleCount', r.sale_count, 'revenue', r.revenue::text) ORDER BY r.revenue DESC, r.custno), '[]'::jsonb), count(*)
        INTO v_rows, v_total FROM ranked AS r;

    ELSIF p_report = 'top-products' THEN
        WITH ranked AS (
            SELECT p.prodcode, p.description, SUM(d.quantity::numeric) AS quantity,
                SUM(ROUND(d.quantity::numeric * d.unitprice, 2)) AS revenue
            FROM public.sale AS s
            JOIN public.sale_detail AS d ON d.saleno = s.saleno AND d.is_deleted = false
            JOIN public.product AS p ON p.prodcode = d.prodcode AND p.is_deleted = false
            WHERE s.is_deleted = false
                AND (p_start_date IS NULL OR s.saledate >= p_start_date)
                AND (p_end_date IS NULL OR s.saledate <= p_end_date)
            GROUP BY p.prodcode, p.description
            ORDER BY revenue DESC, p.prodcode LIMIT p_top_n
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object('code', r.prodcode, 'name', r.description,
            'quantity', r.quantity::text, 'revenue', r.revenue::text) ORDER BY r.revenue DESC, r.prodcode), '[]'::jsonb), count(*)
        INTO v_rows, v_total FROM ranked AS r;

    ELSIF p_report IN ('top-sales', 'balances-transactions') THEN
        WITH filtered AS (
            SELECT s.saleno, s.saledate, s.total, s.paid, s.balance,
                c.custno, c.custname,
                NULLIF(concat_ws(' ', e.firstname, e.lastname), '') AS employee_name
            FROM public.erp_report_sale_totals AS s
            LEFT JOIN public.customer AS c ON c.custno = s.custno AND c.is_deleted = false
            LEFT JOIN public.users AS u ON u.id = s.salesperson_id
            LEFT JOIN public.employee AS e ON e.empno = COALESCE(s.salesperson_empno, u.empno) AND e.is_deleted = false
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
            FROM public.erp_report_sale_totals AS s
            JOIN public.customer AS c ON c.custno = s.custno AND c.is_deleted = false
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
        'generatedAt', statement_timestamp(), 'sourceDate', CURRENT_DATE,
        'salaryVisible', v_salary_visible,
        'employee', CASE WHEN p_report = 'employee-history' THEN jsonb_build_object(
            'id', v_employee.id, 'code', v_employee.employee_code, 'name', v_employee.name) ELSE NULL END);
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_report_permissions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_report_employee_options(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_report_data(TEXT, DATE, DATE, INTEGER, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_report_permissions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_report_employee_options(TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_report_data(TEXT, DATE, DATE, INTEGER, TEXT, INTEGER, INTEGER) TO authenticated;

COMMIT;
