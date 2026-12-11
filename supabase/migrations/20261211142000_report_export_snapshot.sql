BEGIN;

-- One PostgREST statement owns the snapshot for every nested STABLE projection.
-- Do not assemble offset pages from independent browser/API requests.
CREATE OR REPLACE FUNCTION public.erp_report_export(
    p_report text,
    p_start_date date DEFAULT NULL, p_end_date date DEFAULT NULL,
    p_top_n integer DEFAULT 10, p_employee_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
    v_first jsonb;
    v_page jsonb;
    v_pages jsonb[] := ARRAY[]::jsonb[];
    v_rows jsonb;
    v_total bigint;
    v_offset integer := 0;
BEGIN
    -- The existing projection performs all report, employee and salary checks;
    -- callers gain neither a raw-table grant nor an alternative permission path.
    v_first := public.erp_report_data(p_report, p_start_date, p_end_date,
        p_top_n, p_employee_id, 0, 100);
    v_total := (v_first->>'total')::bigint;
    IF v_total IS NULL OR v_total < 0 THEN
        RAISE EXCEPTION 'Invalid report total.' USING ERRCODE = '22023';
    END IF;
    IF v_total > 10000000 THEN
        RAISE EXCEPTION 'Report export exceeds the row limit. Narrow its filters.' USING ERRCODE = '54000';
    END IF;
    v_page := v_first;
    LOOP
        IF (v_page->>'total')::bigint IS DISTINCT FROM v_total
           OR jsonb_typeof(v_page->'rows') IS DISTINCT FROM 'array'
           OR jsonb_array_length(v_page->'rows') <> LEAST(100, GREATEST(0, v_total - v_offset)) THEN
            RAISE EXCEPTION 'Incomplete report export.' USING ERRCODE = '22023';
        END IF;
        v_pages := array_append(v_pages, v_page->'rows');
        v_offset := v_offset + 100;
        EXIT WHEN v_offset >= v_total;
        v_page := public.erp_report_data(p_report, p_start_date, p_end_date,
            p_top_n, p_employee_id, v_offset, 100);
    END LOOP;
    -- Aggregate once, retaining the existing deterministic page/row order.
    SELECT COALESCE(jsonb_agg(r.value ORDER BY p.page_no, r.row_no), '[]'::jsonb)
        INTO v_rows
        FROM unnest(v_pages) WITH ORDINALITY AS p(rows, page_no)
        CROSS JOIN LATERAL jsonb_array_elements(p.rows) WITH ORDINALITY AS r(value, row_no);
    RETURN v_first || jsonb_build_object('rows', v_rows);
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_report_export(text,date,date,integer,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_report_export(text,date,date,integer,text) TO authenticated;

COMMIT;
