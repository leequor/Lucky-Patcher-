-- Explicit compatibility for trusted source facts, not relaxed new-entry rules.
BEGIN;

ALTER TABLE public.jobhistory DROP CONSTRAINT hr_history_values;
ALTER TABLE public.jobhistory ADD CONSTRAINT hr_history_values CHECK (
  empno IS NOT NULL AND jobcode IS NOT NULL AND salary IS NOT NULL AND salary >= 0
  AND effdate IS NOT NULL AND effdate BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
  AND action IS NOT NULL AND action IN ('initial','promotion','transfer','salary','legacy')
) NOT VALID;
ALTER TABLE public.sale_payment DROP CONSTRAINT sale_payment_method_check;
ALTER TABLE public.sale_payment ADD CONSTRAINT sale_payment_method_check
  CHECK (method IN ('cash','card','bank_transfer','check','other','legacy'));
COMMENT ON COLUMN public.jobhistory.action IS 'legacy = unspecified in authoritative source; reserved for owner reference import.';
COMMENT ON COLUMN public.sale_payment.method IS 'legacy = unspecified in authoritative source; reserved for owner reference import.';

-- Missing historical stamp/actor/time is NULL, never the import/setup time.
-- Existing normal BEFORE triggers still stamp all subsequent business writes.
DO $$ DECLARE v_table text; BEGIN
  FOREACH v_table IN ARRAY ARRAY['employee','department','job','jobhistory','customer','product','pricehist','sale','sale_detail','sale_payment'] LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN stamp DROP NOT NULL',v_table);
  END LOOP;
END $$;

CREATE FUNCTION public.erp_reference_import_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT current_user=session_user
    AND EXISTS(SELECT 1 FROM pg_catalog.pg_database d JOIN pg_catalog.pg_roles r ON r.oid=d.datdba
      WHERE d.datname=pg_catalog.current_database() AND r.rolname=session_user)
    AND pg_catalog.current_setting('hope.reference_import',true)='6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7'
    AND pg_catalog.current_setting('hope.reference_target',true)=pg_catalog.current_database()
    AND auth.uid() IS NOT NULL AND COALESCE(public.erp_has_right('users.manage'),false);
$$;
REVOKE ALL ON FUNCTION public.erp_reference_import_allowed() FROM PUBLIC,anon,authenticated,service_role;

-- Unchanged legacy values may survive a lifecycle update. Introducing the
-- reserved value requires the actual owner session, approved target and actor.
CREATE FUNCTION public.erp_reference_legacy_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF to_jsonb(NEW)->>TG_ARGV[0]='legacy'
     AND (TG_OP='INSERT' OR (to_jsonb(OLD)->>TG_ARGV[0]) IS DISTINCT FROM 'legacy')
     AND NOT COALESCE(public.erp_reference_import_allowed(),false) THEN
    RAISE EXCEPTION 'legacy is reserved for the owner reference import.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.erp_reference_legacy_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER reference_legacy_action BEFORE INSERT OR UPDATE ON public.jobhistory
  FOR EACH ROW EXECUTE FUNCTION public.erp_reference_legacy_guard('action');
CREATE TRIGGER reference_legacy_method BEFORE INSERT OR UPDATE ON public.sale_payment
  FOR EACH ROW EXECUTE FUNCTION public.erp_reference_legacy_guard('method');

-- This RPC previously relied on the physical action CHECK. Keep normal inputs
-- strict even for an administrator/owner connection with an import context.
CREATE OR REPLACE FUNCTION public.save_employee_history(p_employee_id text,p_history_id uuid,p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_empno text:=public.hr_employee_number(p_employee_id); v_salary text:=p_details->>'salary';
BEGIN
  IF NOT public.erp_has_right(CASE WHEN p_history_id IS NULL THEN 'employees.history.add' ELSE 'employees.history.edit' END) THEN
    RAISE EXCEPTION 'History right required.' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.employee WHERE empno=v_empno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee unavailable.' USING ERRCODE='P0002'; END IF;
  IF v_salary IS NULL OR v_salary !~ '^[0-9]{1,8}([.][0-9]{1,2})?$'
     OR coalesce(p_details->>'effectiveDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     OR jsonb_typeof(p_details->'action') IS DISTINCT FROM 'string'
     OR p_details->>'action' NOT IN ('initial','promotion','transfer','salary') THEN
    RAISE EXCEPTION 'Invalid salary, history date or action.' USING ERRCODE='23514';
  END IF;
  IF p_history_id IS NULL THEN
    INSERT INTO public.jobhistory(empno,jobcode,effdate,salary,deptcode,action)
      VALUES(v_empno,p_details->>'jobCode',(p_details->>'effectiveDate')::date,v_salary::numeric,p_details->>'departmentCode',p_details->>'action');
  ELSE
    UPDATE public.jobhistory SET jobcode=p_details->>'jobCode',effdate=(p_details->>'effectiveDate')::date,stamp=now(),
      salary=v_salary::numeric,deptcode=p_details->>'departmentCode',action=p_details->>'action'
      WHERE id=p_history_id AND empno=v_empno AND NOT is_deleted;
    IF NOT FOUND THEN RAISE EXCEPTION 'History not found.' USING ERRCODE='P0002'; END IF;
  END IF;
  RETURN jsonb_build_object('success',true);
END $$;
-- erp_record_sale_payment already validates its five normal methods explicitly;
-- it remains unchanged and rejects legacy before idempotency/payment handling.

CREATE SCHEMA IF NOT EXISTS hope_reference;
REVOKE ALL ON SCHEMA hope_reference FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE IF NOT EXISTS hope_reference.batches (
  source_sha256 text NOT NULL, format_version integer NOT NULL,
  manifest jsonb NOT NULL, PRIMARY KEY(source_sha256,format_version)
);
CREATE TABLE IF NOT EXISTS hope_reference.rows (
  source_sha256 text NOT NULL, format_version integer NOT NULL, ordinal integer NOT NULL,
  data jsonb NOT NULL, PRIMARY KEY(source_sha256,format_version,ordinal),
  FOREIGN KEY(source_sha256,format_version) REFERENCES hope_reference.batches
);
-- Prior staging-only format 1 remains immutable and can coexist with format 2.
ALTER TABLE hope_reference.rows ADD COLUMN serialized text;
CREATE TABLE hope_reference.applications (
  source_sha256 text NOT NULL, format_version integer NOT NULL,
  payload_sha256 text NOT NULL, actor_id uuid NOT NULL REFERENCES auth.users(id),
  applied_at timestamptz NOT NULL, inserted_counts jsonb NOT NULL, audit_id uuid NOT NULL REFERENCES public.audit_log(id),
  PRIMARY KEY(source_sha256,format_version),
  FOREIGN KEY(source_sha256,format_version) REFERENCES hope_reference.batches
);
REVOKE ALL ON ALL TABLES IN SCHEMA hope_reference FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
