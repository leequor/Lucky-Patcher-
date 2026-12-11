-- New counted-item sales use whole units. Do not rewrite imported or previously
-- recorded quantities, prices, totals, stamps or audits.
BEGIN;

CREATE OR REPLACE FUNCTION public.erp_whole_sale_quantity()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.prodcode IS DISTINCT FROM OLD.prodcode THEN
    IF NEW.quantity IS NULL OR NEW.quantity <= 0 OR NEW.quantity > 99999999999
       OR NEW.quantity <> trunc(NEW.quantity) THEN
      RAISE EXCEPTION 'Enter a positive whole-number quantity. Fractional items are not allowed.'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER erp_whole_sale_quantity
BEFORE INSERT OR UPDATE OF quantity, prodcode ON public.sale_detail
FOR EACH ROW EXECUTE FUNCTION public.erp_whole_sale_quantity();
REVOKE ALL ON FUNCTION public.erp_whole_sale_quantity() FROM PUBLIC, anon, authenticated;

COMMIT;
