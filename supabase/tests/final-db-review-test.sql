-- S4-DBA-06: Final database review
-- Read-only checks. Safe to execute against the shared database.

-- 1. Compare legacy and new sales relations.
SELECT relation_name,
       to_regclass('public.' || relation_name) IS NOT NULL AS exists
FROM (VALUES
    ('sales'), ('salesdetail'), ('payment'),
    ('sale'), ('sale_detail'), ('sale_payment')
) AS expected(relation_name)
ORDER BY relation_name;

-- 2. Inspect live audit_log columns.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'audit_log'
ORDER BY ordinal_position;

-- 3. Check compatibility with newer sales audit triggers.
SELECT required.column_name,
       actual.column_name IS NOT NULL AS exists
FROM (VALUES
    ('entity_type'), ('entity_id'), ('action'),
    ('actor_id'), ('details'), ('created_at')
) AS required(column_name)
LEFT JOIN information_schema.columns AS actual
    ON actual.table_schema = 'public'
   AND actual.table_name = 'audit_log'
   AND actual.column_name = required.column_name
ORDER BY required.column_name;

-- 4. Confirm important review objects.
SELECT object_name,
       to_regclass('public.' || object_name) IS NOT NULL AS exists
FROM (VALUES
    ('users'), ('user_rights'), ('employee_job_history'),
    ('employee_current_job'), ('product_active'),
    ('customer_active'), ('idx_pricehist_prodcode_effdate')
) AS expected(object_name)
ORDER BY object_name;

-- 5. List RLS-enabled public tables.
SELECT schemaname, tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 6. List public RLS policies.
SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;
