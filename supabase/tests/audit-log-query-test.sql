-- S4-DBA-04: Audit Log Query Verification
-- All checks are read-only.

-- 1. Confirm audit_log columns.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'audit_log'
ORDER BY ordinal_position;

-- 2. Confirm audit log access policy.
SELECT policyname, permissive, roles, cmd, qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'audit_log';

-- 3. Preview the latest entries with actor information.
SELECT
    al.id,
    al.entity_type,
    al.entity_id,
    al.action,
    al.actor_id,
    COALESCE(u.name, u.email, al.actor_id::TEXT, '-') AS actor,
    al.details,
    al.created_at
FROM public.audit_log al
LEFT JOIN public.users u ON u.id = al.actor_id
ORDER BY al.created_at DESC, al.id DESC
LIMIT 20;

-- 4. Verify action filter values.
SELECT action, COUNT(*) AS entry_count
FROM public.audit_log
GROUP BY action
ORDER BY action;

-- 5. Verify entity type filter values.
SELECT entity_type, COUNT(*) AS entry_count
FROM public.audit_log
GROUP BY entity_type
ORDER BY entity_type;

-- 6. Verify total entries and date range.
SELECT
    COUNT(*) AS total_entries,
    MIN(created_at) AS oldest_entry,
    MAX(created_at) AS newest_entry
FROM public.audit_log;
