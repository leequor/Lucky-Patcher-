
-- S4-DBA-03: Sprint 4 Report Queries
-- Update the date range and Top N values in each ranking query as needed.

-- 1. Product Master List (active products)
SELECT
    prodcode,
    description,
    unit
FROM public.product
WHERE is_deleted = false
ORDER BY description ASC;


-- 2. Active Employees
SELECT
    id,
    empno,
    name,
    email,
    role,
    service_date,
    separation_date
FROM public.users
WHERE is_deleted = false
ORDER BY name ASC NULLS LAST;


-- 3. All Employees (including soft-deleted employees)
SELECT
    id,
    empno,
    name,
    email,
    role,
    service_date,
    separation_date,
    is_deleted
FROM public.users
ORDER BY name ASC NULLS LAST;


-- 4. Employee Job History
SELECT
    u.empno,
    u.name AS employee_name,
    jh.effective_date,
    jh.action,
    jh.jobcode,
    j.jobdesc AS job_title,
    jh.deptcode,
    d.deptname AS department,
    jh.salary
FROM public.employee_job_history AS jh
JOIN public.users AS u
    ON u.id = jh.employee_id
LEFT JOIN public.job AS j
    ON j.jobcode = jh.jobcode
LEFT JOIN public.department AS d
    ON d.deptcode = jh.deptcode
WHERE jh.is_deleted = false
ORDER BY u.name ASC, jh.effective_date DESC;


-- 5. Top Customers by Sales
WITH parameters AS (
    SELECT
        DATE '2026-01-01' AS start_date,
        DATE '2026-12-31' AS end_date,
        10::INTEGER AS top_n
)
SELECT
    c.custno,
    c.custname,
    COUNT(DISTINCT s.saleno) AS transaction_count,
    SUM(sd.quantity * sd.unitprice) AS total_sales
FROM public.sale AS s
JOIN public.customer AS c
    ON c.custno = s.custno
JOIN public.sale_detail AS sd
    ON sd.saleno = s.saleno
CROSS JOIN parameters AS p
WHERE s.is_deleted = false
  AND sd.is_deleted = false
  AND s.saledate BETWEEN p.start_date AND p.end_date
GROUP BY c.custno, c.custname
ORDER BY total_sales DESC
LIMIT (SELECT top_n FROM parameters);


-- 6. Top Products by Quantity Sold
WITH parameters AS (
    SELECT
        DATE '2026-01-01' AS start_date,
        DATE '2026-12-31' AS end_date,
        10::INTEGER AS top_n
)
SELECT
    p.prodcode,
    p.description,
    SUM(sd.quantity) AS quantity_sold,
    SUM(sd.quantity * sd.unitprice) AS total_revenue
FROM public.sale_detail AS sd
JOIN public.sale AS s
    ON s.saleno = sd.saleno
JOIN public.product AS p
    ON p.prodcode = sd.prodcode
CROSS JOIN parameters AS prm
WHERE s.is_deleted = false
  AND sd.is_deleted = false
  AND s.saledate BETWEEN prm.start_date AND prm.end_date
GROUP BY p.prodcode, p.description
ORDER BY quantity_sold DESC, total_revenue DESC
LIMIT (SELECT top_n FROM parameters);


-- 7. Top Sales Transactions by Total Amount
WITH parameters AS (
    SELECT
        DATE '2026-01-01' AS start_date,
        DATE '2026-12-31' AS end_date,
        10::INTEGER AS top_n
)
SELECT
    s.saleno,
    s.saledate,
    c.custno,
    c.custname,
    u.name AS salesperson,
    SUM(sd.quantity * sd.unitprice) AS sale_total
FROM public.sale AS s
JOIN public.customer AS c
    ON c.custno = s.custno
JOIN public.users AS u
    ON u.id = s.salesperson_id
JOIN public.sale_detail AS sd
    ON sd.saleno = s.saleno
CROSS JOIN parameters AS p
WHERE s.is_deleted = false
  AND sd.is_deleted = false
  AND s.saledate BETWEEN p.start_date AND p.end_date
GROUP BY
    s.saleno,
    s.saledate,
    c.custno,
    c.custname,
    u.name
ORDER BY sale_total DESC
LIMIT (SELECT top_n FROM parameters);
