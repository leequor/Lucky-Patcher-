
-- ============================================================
-- S4-DBA-02: Payment Balance View Verification
-- Issue: #166
-- Read-only tests for payment_balance.
--
-- Run only after the sale, sale_detail, sale_payment,
-- and payment_balance objects exist in the target database.
-- No records are inserted, updated, or deleted.
-- ============================================================

-- TEST 1: Confirm the view exists.
SELECT
    table_schema,
    table_name
FROM information_schema.views
WHERE table_schema = 'public'
  AND table_name = 'payment_balance';


-- TEST 2: Display calculated sale totals and balances.
SELECT
    saleno,
    custno,
    sale_total,
    amount_paid,
    balance
FROM public.payment_balance
ORDER BY saledate DESC, saleno;


-- TEST 3: Check unpaid sales.
-- Expected: amount_paid = 0 and balance = sale_total.
SELECT *
FROM public.payment_balance
WHERE amount_paid = 0
  AND balance = sale_total;


-- TEST 4: Check partially paid sales.
-- Expected: amount_paid > 0 and balance > 0.
SELECT *
FROM public.payment_balance
WHERE amount_paid > 0
  AND balance > 0;


-- TEST 5: Check fully paid sales.
-- Expected: balance = 0.
SELECT *
FROM public.payment_balance
WHERE balance = 0;


-- TEST 6: Check whether any balances are negative.
-- A negative result may indicate overpayment.
SELECT *
FROM public.payment_balance
WHERE balance < 0;


-- TEST 7: Verify the balance formula for every returned row.
-- Expected: discrepancy_count = 0.
SELECT
    COUNT(*) AS checked_sales,
    COUNT(*) FILTER (
        WHERE balance <> sale_total - amount_paid
    ) AS discrepancy_count
FROM public.payment_balance;
