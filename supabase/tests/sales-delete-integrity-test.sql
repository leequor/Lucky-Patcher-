-- S4-DBA-05: Sales deletion integrity verification
-- READ-ONLY: Does not insert, update, or delete records.

-- 1. Verify sale_detail and sale_payment foreign-key delete behavior.
SELECT
    conrelid::regclass AS child_table,
    a.attname AS child_column,
    confrelid::regclass AS parent_table,
    c.confdeltype AS delete_rule_code,
    CASE c.confdeltype
        WHEN 'c' THEN 'CASCADE'
        WHEN 'r' THEN 'RESTRICT'
        WHEN 'a' THEN 'NO ACTION'
        WHEN 'n' THEN 'SET NULL'
        WHEN 'd' THEN 'SET DEFAULT'
        ELSE 'UNKNOWN'
    END AS delete_rule
FROM pg_constraint c
JOIN pg_attribute a
  ON a.attrelid = c.conrelid
 AND a.attnum = ANY(c.conkey)
WHERE c.contype = 'f'
  AND c.confrelid = 'public.sale'::regclass
ORDER BY child_table;

-- 2. Count active and soft-deleted sales.
SELECT
    is_deleted,
    COUNT(*) AS sale_count
FROM public.sale
GROUP BY is_deleted
ORDER BY is_deleted;

-- 3. Verify detail records remain associated with their sale.
SELECT
    s.is_deleted AS sale_is_deleted,
    COUNT(DISTINCT s.saleno) AS sale_count,
    COUNT(sd.id) AS detail_count
FROM public.sale s
LEFT JOIN public.sale_detail sd ON sd.saleno = s.saleno
GROUP BY s.is_deleted
ORDER BY s.is_deleted;

-- 4. Verify payment records remain associated with their sale.
SELECT
    s.is_deleted AS sale_is_deleted,
    COUNT(DISTINCT s.saleno) AS sale_count,
    COUNT(sp.id) AS payment_count
FROM public.sale s
LEFT JOIN public.sale_payment sp ON sp.saleno = s.saleno
GROUP BY s.is_deleted
ORDER BY s.is_deleted;

-- 5. Check for orphaned sale details.
SELECT COUNT(*) AS orphaned_detail_count
FROM public.sale_detail sd
LEFT JOIN public.sale s ON s.saleno = sd.saleno
WHERE s.saleno IS NULL;

-- 6. Check for orphaned sale payments.
SELECT COUNT(*) AS orphaned_payment_count
FROM public.sale_payment sp
LEFT JOIN public.sale s ON s.saleno = sp.saleno
WHERE s.saleno IS NULL;

-- 7. Review soft-deleted sales that still have details or payments.
SELECT
    s.saleno,
    COUNT(DISTINCT sd.id) AS detail_count,
    COUNT(DISTINCT sp.id) AS payment_count
FROM public.sale s
LEFT JOIN public.sale_detail sd ON sd.saleno = s.saleno
LEFT JOIN public.sale_payment sp ON sp.saleno = s.saleno
WHERE s.is_deleted = true
GROUP BY s.saleno
HAVING COUNT(DISTINCT sd.id) > 0
    OR COUNT(DISTINCT sp.id) > 0
ORDER BY s.saleno;
