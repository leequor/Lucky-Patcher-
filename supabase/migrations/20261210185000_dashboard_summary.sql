CREATE OR REPLACE FUNCTION public.erp_dashboard_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_customers BIGINT;
    v_products BIGINT;
    v_sales BIGINT;
    v_open_sales BIGINT;
    v_revenue NUMERIC;
    v_paid NUMERIC;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.users u WHERE u.id = auth.uid()
          AND u.account_status = 'active' AND u.is_deleted = false
          AND u.password_setup_required = false
          AND (u.service_date IS NULL OR u.service_date <= CURRENT_DATE)
          AND (u.separation_date IS NULL OR u.separation_date > CURRENT_DATE)
    ) THEN
        RAISE EXCEPTION 'An active account is required.' USING ERRCODE = '42501';
    END IF;

    IF public.erp_has_right('customers.view') THEN
        SELECT count(*) INTO v_customers FROM public.customer WHERE is_deleted = false;
    END IF;
    IF public.erp_has_right('products.view') THEN
        SELECT count(*) INTO v_products FROM public.product WHERE is_deleted = false;
    END IF;
    IF public.erp_has_right('sales.view') THEN
        WITH line_totals AS (
            SELECT saleno, sum(ROUND(quantity::NUMERIC * unitprice, 2)) AS total
            FROM public.sale_detail WHERE is_deleted = false GROUP BY saleno
        ), payments AS (
            SELECT saleno, sum(amount) AS paid
            FROM public.sale_payment WHERE is_deleted = false GROUP BY saleno
        )
        SELECT count(*), count(*) FILTER (WHERE coalesce(l.total, 0) > coalesce(p.paid, 0)),
               coalesce(sum(l.total), 0), coalesce(sum(p.paid), 0)
        INTO v_sales, v_open_sales, v_revenue, v_paid
        FROM public.sale s
        LEFT JOIN line_totals l ON l.saleno = s.saleno
        LEFT JOIN payments p ON p.saleno = s.saleno
        WHERE s.is_deleted = false;
    END IF;

    RETURN jsonb_build_object(
        'customers', v_customers, 'products', v_products,
        'sales', v_sales, 'openSales', v_open_sales,
        'revenue', CASE WHEN v_revenue IS NOT NULL THEN to_char(v_revenue, 'FM999999999999999999990.00') END,
        'collected', CASE WHEN v_paid IS NOT NULL THEN to_char(v_paid, 'FM999999999999999999990.00') END,
        'balance', CASE WHEN v_revenue IS NOT NULL THEN to_char(v_revenue - v_paid, 'FM999999999999999999990.00') END,
        'asOf', statement_timestamp()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.erp_dashboard_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_dashboard_summary() TO authenticated;
