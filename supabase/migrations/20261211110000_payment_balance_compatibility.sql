
-- ============================================================
-- S4-DBA-02: Payment balance view
-- Issue: #166
-- Retain the upstream balance query on the canonical, cent-rounded totals.
-- Application roles use authorized sales/report RPCs; this compatibility view
-- stays private because a view grant must not bypass their permission gates.
-- ============================================================

CREATE OR REPLACE VIEW public.payment_balance
WITH (security_invoker = true) AS
SELECT
    s.saleno,
    s.custno,
    s.salesperson_id,
    s.saledate,
    t.total AS sale_total,
    t.paid AS amount_paid,
    t.balance
FROM public.sale AS s
JOIN public.erp_report_sale_totals AS t USING (saleno)
WHERE s.is_deleted = false;

REVOKE ALL ON public.payment_balance FROM PUBLIC, anon, authenticated;
