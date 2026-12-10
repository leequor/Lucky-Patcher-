-- S4-DBA-04: Filtered Audit Log Query
-- Read-only. Edit the filter values below.

WITH filters AS (
    SELECT
        NULLIF(BTRIM(''), '')::TEXT AS entity_type,
        NULLIF(LOWER(BTRIM('')), '')::TEXT AS action,
        NULLIF(BTRIM(''), '')::TEXT AS search_text,
        1::INTEGER AS page_number,
        20::INTEGER AS page_size
),
filtered_entries AS (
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
    CROSS JOIN filters f
    WHERE
        (f.entity_type IS NULL OR al.entity_type ILIKE '%' || f.entity_type || '%')
        AND (f.action IS NULL OR LOWER(al.action) = f.action)
        AND (
            f.search_text IS NULL
            OR al.entity_type ILIKE '%' || f.search_text || '%'
            OR al.entity_id ILIKE '%' || f.search_text || '%'
        )
)
SELECT
    fe.*,
    COUNT(*) OVER () AS total_matching_entries
FROM filtered_entries fe
CROSS JOIN filters f
ORDER BY fe.created_at DESC, fe.id DESC
LIMIT (SELECT page_size FROM filters)
OFFSET ((SELECT page_number FROM filters) - 1)
       * (SELECT page_size FROM filters);
