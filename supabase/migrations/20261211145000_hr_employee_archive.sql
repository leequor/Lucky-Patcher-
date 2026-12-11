-- Preserve HR's existing child guards; report the actual relationship instead
-- of conflating employee deletion with an unavailable history parent.
BEGIN;

CREATE OR REPLACE FUNCTION public.hr_employee_delete_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_has_sales boolean;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Use soft deletion.' USING ERRCODE='42501'; END IF;
  IF NEW.is_deleted AND NOT OLD.is_deleted THEN
    IF EXISTS(SELECT 1 FROM public.jobhistory WHERE empno=OLD.empno AND NOT is_deleted) THEN
      RAISE EXCEPTION 'employee_has_job_history' USING ERRCODE='23503';
    END IF;
    IF EXISTS(SELECT 1 FROM public.employee_job_history h JOIN public.users u ON u.id=h.employee_id
      WHERE u.empno=OLD.empno AND NOT h.is_deleted AND NOT EXISTS(SELECT 1 FROM public.jobhistory j WHERE j.id=h.id)) THEN
      RAISE EXCEPTION 'employee_has_legacy_job_history' USING ERRCODE='23503';
    END IF;
    IF EXISTS(SELECT 1 FROM public.sale s JOIN public.users u ON u.id=s.salesperson_id
      WHERE u.empno=OLD.empno AND NOT s.is_deleted) THEN
      RAISE EXCEPTION 'employee_has_sales' USING ERRCODE='23503';
    END IF;
    IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sale' AND column_name='salesperson_empno') THEN
      IF EXISTS(SELECT 1 FROM public.sale WHERE salesperson_empno=OLD.empno AND NOT is_deleted) THEN
        RAISE EXCEPTION 'employee_has_sales' USING ERRCODE='23503';
      END IF;
    END IF;
    IF to_regclass('public.sales') IS NOT NULL
      AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales' AND column_name='empno')
      AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales' AND column_name='is_deleted') THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.sales WHERE empno=$1 AND NOT is_deleted)' INTO v_has_sales USING OLD.empno;
      IF v_has_sales THEN RAISE EXCEPTION 'employee_has_legacy_sales' USING ERRCODE='23503'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
