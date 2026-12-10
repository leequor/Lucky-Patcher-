-- ============================================================
-- S4-DBA-01: Sales totals and line amounts
-- Issue: #165
-- Read-only queries for sale line amounts and sale totals.
-- Uses historical product prices effective on the sale date.
-- ============================================================

-- 1. Individual sale line amounts
-- Formula: quantity * unitprice

SELECT
    s.transno,
    s.salesdate,
    sd.prodcode,
    sd.quantity,
    ph.unitprice,
    (sd.quantity * ph.unitprice)::NUMERIC(14, 2) AS line_amount
FROM public.sales AS s
INNER JOIN public.salesdetail AS sd
    ON sd.transno = s.transno
LEFT JOIN LATERAL (
    SELECT p.unitprice
    FROM public.pricehist_active AS p
    WHERE p.prodcode = sd.prodcode
      AND p.effdate <= s.salesdate
    ORDER BY p.effdate DESC
    LIMIT 1
) AS ph ON true
WHERE s.is_deleted = false
  AND sd.is_deleted = false
ORDER BY s.salesdate DESC, s.transno, sd.prodcode;


-- 2. Total amount per sale
-- Includes active sales even if they have no active line items.

SELECT
    s.transno,
    s.salesdate,
    COALESCE(
        SUM(sd.quantity * ph.unitprice),
        0
    )::NUMERIC(14, 2) AS sales_total
FROM public.sales AS s
LEFT JOIN public.salesdetail AS sd
    ON sd.transno = s.transno
   AND sd.is_deleted = false
LEFT JOIN LATERAL (
    SELECT p.unitprice
    FROM public.pricehist_active AS p
    WHERE p.prodcode = sd.prodcode
      AND p.effdate <= s.salesdate
    ORDER BY p.effdate DESC
    LIMIT 1
) AS ph ON true
WHERE s.is_deleted = false
GROUP BY s.transno, s.salesdate
ORDER BY s.salesdate DESC, s.transno;