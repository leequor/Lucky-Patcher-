-- Fixed Hope ERP project: yzdkyfdbgjyzfupmsjbx. Run through the linked CLI.
-- Changes the persistent database default, never historical timestamp values.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$
BEGIN
  IF current_database() <> 'postgres' OR current_user <> 'postgres' OR session_user <> 'postgres'
    OR (SELECT count(*) FROM supabase_migrations.schema_migrations) <> 62 THEN
    RAISE EXCEPTION 'Unexpected Hope ERP database or migration baseline';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = 'Asia/Manila' AND utc_offset = interval '8 hours') THEN
    RAISE EXCEPTION 'UTC+8 timezone unavailable';
  END IF;
END $$;
ALTER DATABASE postgres SET timezone TO 'Asia/Manila';
SET LOCAL timezone TO 'Asia/Manila';
DO $$
BEGIN
  IF extract(timezone FROM now()) <> 28800
    OR (timestamptz '2026-12-10 16:30:00+00')::date <> date '2026-12-11'
    OR extract(epoch FROM timestamptz '2026-12-11 00:30:00+08')
       <> extract(epoch FROM timestamptz '2026-12-10 16:30:00+00') THEN
    RAISE EXCEPTION 'UTC+8 offset, midnight or instant preservation check failed';
  END IF;
END $$;
SELECT jsonb_build_object('database',current_database(),'timezone',current_setting('TimeZone'),
  'offsetSeconds',extract(timezone FROM now()),'localNow',now(),
  'savedSetting',(SELECT cfg FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) cfg
    WHERE s.setdatabase=(SELECT oid FROM pg_database WHERE datname=current_database()) AND s.setrole=0 AND cfg ILIKE 'timezone=%'),
  'ledgerEntries',(SELECT count(*) FROM supabase_migrations.schema_migrations),
  'historicalTimestampUpdates',0)::text AS cutover_text;
COMMIT;
