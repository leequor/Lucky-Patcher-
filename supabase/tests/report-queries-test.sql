
-- S4-DBA-03: Report Query Verification
-- Read-only checks. No records are inserted, updated, or deleted.

-- 1. Confirm required report tables and views exist.
SELECT
    table_name,
    table_type
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
      'product',
      'users',
      'employee_job_history',
      'job',
      'department',
      'sale',
      'sale_detail'
  )
ORDER BY table_name;


-- 2. Verify required columns exist.
SELECT
    table_name,
    column_name,
    data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
      (table_name = 'product'
       AND column_name IN ('prodcode', 'description', 'unit', 'is_deleted'))
      OR
      (table_name = 'users'
       AND column_name IN ('id', 'empno', 'name', 'email', 'role', 'is_deleted'))
      OR
      (table_name = 'employee_job_history'
       AND column_name IN ('employee_id', 'effective_date', 'action',
                           'jobcode', 'deptcode', 'salary', 'is_deleted'))
      OR
      (table_name = 'job'
       AND column_name IN ('jobcode', 'jobdesc'))
      OR
      (table_name = 'department'
       AND column_name IN ('deptcode', 'deptname'))
      OR
      (table_name = 'sale'
       AND column_name IN ('saleno', 'custno', 'salesperson_id', 'saledate', 'is_deleted'))
      OR
      (table_name = 'sale_detail'
       AND column_name IN ('saleno', 'prodcode', 'quantity', 'unitprice', 'is_deleted'))
  )
ORDER BY table_name, column_name;


-- 3. Product Master List count.
SELECT COUNT(*) AS active_product_count
FROM public.product
WHERE is_deleted = false;


-- 4. Active and all employee counts.
SELECT
    COUNT(*) FILTER (WHERE is_deleted = false) AS active_employee_count,
    COUNT(*) AS all_employee_count
FROM public.users;


-- 5. Employee Job History count.
SELECT COUNT(*) AS active_job_history_count
FROM public.employee_job_history
WHERE is_deleted = false;


-- 6. Sales report data availability.
-- These tables must exist before the Top Customers, Products,
-- and Sales report queries can be executed.
SELECT
    to_regclass('public.sale') AS sale_table,
    to_regclass('public.sale_detail') AS sale_detail_table;
