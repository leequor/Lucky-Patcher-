
-- ============================================================
-- S4-DBA-02: Payment balance view
-- Issue: #166
-- Calculates sale totals, payments received, and outstanding
-- balances for active sales.
-- ============================================================

CREATE OR REPLACE VIEW public.payment_balance
WITH (security_invoker = true) AS
SELECT
    s.saleno,
    s.custno,
    s.salesperson_id,
    s.saledate,
    COALESCE(details.sale_total, 0)::NUMERIC(14, 2) AS sale_total,
    COALESCE(payments.amount_paid, 0)::NUMERIC(14, 2) AS amount_paid,
    (
        COALESCE(details.sale_total, 0)
        - COALESCE(payments.amount_paid, 0)
    )::NUMERIC(14, 2) AS balance
FROM public.sale AS s
LEFT JOIN (
    SELECT
        saleno,
        SUM(quantity * unitprice) AS sale_total
    FROM public.sale_detail
    WHERE is_deleted = false
    GROUP BY saleno
) AS details
    ON details.saleno = s.saleno
LEFT JOIN (
    SELECT
        saleno,
        SUM(amount) AS amount_paid
    FROM public.sale_payment
    WHERE is_deleted = false
    GROUP BY saleno
) AS payments
    ON payments.saleno = s.saleno
WHERE s.is_deleted = false;

GRANT SELECT ON public.payment_balance TO authenticated;
