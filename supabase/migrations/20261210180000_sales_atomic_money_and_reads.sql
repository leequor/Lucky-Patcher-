-- Requires the access migration's public.erp_has_right(text).
-- No browser/service-role credentials are needed: callers keep their own JWT.
BEGIN;

-- The accepted source supports decimal units: up to 11 integer and 6 fractional
-- digits. Each extended line amount rounds to cents before the sale total sums it.
DROP VIEW IF EXISTS public.sale_details;
ALTER TABLE public.sale_detail ALTER COLUMN quantity TYPE numeric USING quantity::numeric;
ALTER TABLE public.sale_detail ADD CONSTRAINT sale_detail_quantity_supported
  CHECK (quantity <= 99999999999.999999 AND quantity = round(quantity, 6));

-- Employees are master records, not login accounts. Keep historic user links;
-- every new/edited header uses the employee FK, including employees without Auth.
ALTER TABLE public.sale ADD COLUMN IF NOT EXISTS salesperson_empno text REFERENCES public.employee(empno);
-- Reports use sale.empno; HR lifecycle checks use salesperson_empno. One source
-- of truth keeps the two contracts aligned, with salesperson_id for old rows.
ALTER TABLE public.sale ADD COLUMN IF NOT EXISTS empno text GENERATED ALWAYS AS (salesperson_empno) STORED;
ALTER TABLE public.sale ALTER COLUMN salesperson_id DROP NOT NULL;
ALTER TABLE public.sale ADD CONSTRAINT sale_salesperson_required
  CHECK (salesperson_empno IS NOT NULL OR salesperson_id IS NOT NULL) NOT VALID;
CREATE INDEX sale_salesperson_empno_idx ON public.sale(salesperson_empno) WHERE NOT is_deleted;

-- Snapshot known employee links before profiles can be reassigned. This is schema
-- reconciliation, not an actor edit: keep IDs/stamps and skip business guards,
-- including current-parent checks on historical rows. Internal FK checks stay on.
DO $$
DECLARE v_triggers jsonb; v_trigger jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',tgname,'enabled',tgenabled)), '[]'::jsonb)
    INTO v_triggers FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.sale'::regclass AND NOT tgisinternal AND tgenabled <> 'D';
  FOR v_trigger IN SELECT value FROM jsonb_array_elements(v_triggers) LOOP
    EXECUTE format('ALTER TABLE public.sale DISABLE TRIGGER %I', v_trigger->>'name');
  END LOOP;
  UPDATE public.sale s SET salesperson_empno = u.empno
    FROM public.users u
    WHERE s.salesperson_id = u.id AND s.salesperson_empno IS NULL AND u.empno IS NOT NULL;
  FOR v_trigger IN SELECT value FROM jsonb_array_elements(v_triggers) LOOP
    EXECUTE format('ALTER TABLE public.sale ENABLE %s TRIGGER %I',
      CASE v_trigger->>'enabled' WHEN 'A' THEN 'ALWAYS' WHEN 'R' THEN 'REPLICA' ELSE '' END, v_trigger->>'name');
  END LOOP;
END;
$$;

ALTER TABLE public.sale_payment ADD COLUMN IF NOT EXISTS request_id UUID;
ALTER TABLE public.sale_payment ADD COLUMN IF NOT EXISTS receipt_no TEXT;
-- Schema-only identity backfill has no actor JWT and is not a business edit.
ALTER TABLE public.sale_payment DISABLE TRIGGER sale_payment_audit_changes;
UPDATE public.sale_payment SET request_id = gen_random_uuid() WHERE request_id IS NULL;
UPDATE public.sale_payment SET receipt_no = 'OR-LEGACY-' || id::text WHERE receipt_no IS NULL;
ALTER TABLE public.sale_payment ENABLE TRIGGER sale_payment_audit_changes;
ALTER TABLE public.sale_payment ALTER COLUMN request_id SET NOT NULL;
ALTER TABLE public.sale_payment ALTER COLUMN receipt_no SET NOT NULL;
CREATE UNIQUE INDEX sale_payment_request_key ON public.sale_payment(request_id);
CREATE UNIQUE INDEX sale_payment_receipt_key ON public.sale_payment(receipt_no);
-- Existing duplicate reference data is preserved; the locked payment RPC checks new references.
CREATE INDEX sale_payment_reference_idx ON public.sale_payment(saleno, lower(btrim(reference)))
  WHERE NOT is_deleted AND nullif(btrim(reference), '') IS NOT NULL;
CREATE SEQUENCE IF NOT EXISTS public.sale_receipt_number_seq;

-- Keep existing timestamps while recording the latest system action and actor.
ALTER TABLE public.sale ADD COLUMN IF NOT EXISTS stamp_action text, ADD COLUMN IF NOT EXISTS stamp_actor uuid;
ALTER TABLE public.sale_detail ADD COLUMN IF NOT EXISTS stamp_action text, ADD COLUMN IF NOT EXISTS stamp_actor uuid;
ALTER TABLE public.sale_payment ADD COLUMN IF NOT EXISTS stamp_action text, ADD COLUMN IF NOT EXISTS stamp_actor uuid;
CREATE OR REPLACE FUNCTION public.erp_sales_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'An authenticated actor is required.' USING ERRCODE = '42501'; END IF;
  NEW.stamp := clock_timestamp(); NEW.stamp_actor := auth.uid();
  NEW.stamp_action := CASE WHEN TG_OP = 'INSERT' THEN 'add'
    WHEN NOT OLD.is_deleted AND NEW.is_deleted THEN 'delete'
    WHEN OLD.is_deleted AND NOT NEW.is_deleted THEN 'restore' ELSE 'edit' END;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.erp_sales_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'An authenticated actor is required.' USING ERRCODE = '42501'; END IF;
  IF TG_OP <> 'INSERT' THEN v_before := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_after := to_jsonb(NEW); END IF;
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details) VALUES(
    TG_TABLE_NAME, CASE WHEN TG_TABLE_NAME = 'sale' THEN coalesce(v_after->>'saleno',v_before->>'saleno')
      ELSE coalesce(v_after->>'id',v_before->>'id') END,
    CASE v_after->>'stamp_action' WHEN 'add' THEN 'insert' WHEN 'edit' THEN 'update'
      ELSE coalesce(v_after->>'stamp_action','delete') END, auth.uid(),
    jsonb_build_object('before',v_before,'after',v_after));
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sale_audit_changes ON public.sale;
DROP TRIGGER IF EXISTS sale_detail_audit_changes ON public.sale_detail;
DROP TRIGGER IF EXISTS sale_payment_audit_changes ON public.sale_payment;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sale','sale_detail','sale_payment'] LOOP
    EXECUTE format('CREATE TRIGGER erp_sales_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.erp_sales_stamp()',t);
    EXECUTE format('CREATE TRIGGER erp_sales_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.erp_sales_audit()',t);
  END LOOP;
END; $$;
REVOKE ALL ON FUNCTION public.erp_sales_stamp(),public.erp_sales_audit() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.erp_sales_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.erp_has_right('sales.view'), false) AND EXISTS (
    SELECT 1 FROM public.users WHERE id = auth.uid() AND role IN ('admin', 'superadmin')
  );
$$;

CREATE OR REPLACE FUNCTION public.erp_sales_require(p_code text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.erp_has_right('sales.view'), false)
     OR NOT coalesce(public.erp_has_right(p_code), false) THEN
    RAISE EXCEPTION 'Sales action is not permitted.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sales_input(p_input jsonb, p_keys text[])
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF p_input IS NULL OR jsonb_typeof(p_input) <> 'object' THEN
    RAISE EXCEPTION 'Submit a JSON object.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_input) k WHERE NOT k = ANY(p_keys)) THEN
    RAISE EXCEPTION 'Unexpected fields: numbers, status, stamps, prices and totals are generated.' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sale_totals(p_saleno text)
RETURNS TABLE(total numeric, paid numeric, balance numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.total, p.paid, d.total - p.paid
  FROM (SELECT coalesce(sum(round(quantity * unitprice, 2)), 0) total
        FROM public.sale_detail WHERE saleno = p_saleno AND NOT is_deleted) d
  CROSS JOIN (SELECT coalesce(sum(amount), 0) paid
              FROM public.sale_payment WHERE saleno = p_saleno AND NOT is_deleted) p;
$$;

CREATE OR REPLACE FUNCTION public.erp_sale_json(p_saleno text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', s.saleno, 'transactionNumber', s.saleno, 'customerCode', s.custno,
    'customerName', c.custname, 'salespersonId', coalesce(s.empno, s.salesperson_id::text),
    'salespersonEmployeeNumber', coalesce(s.salesperson_empno, u.empno),
    'salespersonName', coalesce(nullif(concat_ws(' ', e.firstname, e.lastname), ''), u.name, u.email, s.salesperson_id::text),
    'saleDate', s.saledate, 'total', round(CASE WHEN s.is_deleted THEN 0 ELSE t.total END, 2)::numeric(24,2)::text,
    'paid', round(t.paid, 2)::numeric(24,2)::text, 'balance', round(CASE WHEN s.is_deleted THEN 0 ELSE t.balance END, 2)::numeric(24,2)::text,
    'isPaid', t.paid > 0, 'hasActiveDetails', EXISTS(SELECT 1 FROM public.sale_detail d WHERE d.saleno = s.saleno AND NOT d.is_deleted)
  ) || CASE WHEN public.erp_sales_is_admin()
    THEN jsonb_build_object('isDeleted', s.is_deleted, 'stamp', s.stamp, 'stampAction', s.stamp_action, 'stampActor', s.stamp_actor) ELSE '{}'::jsonb END
  FROM public.sale s LEFT JOIN public.customer c ON c.custno = s.custno
  LEFT JOIN public.users u ON u.id = s.salesperson_id
  LEFT JOIN public.employee e ON e.empno = coalesce(s.salesperson_empno, u.empno)
  CROSS JOIN LATERAL public.erp_sale_totals(s.saleno) t
  WHERE s.saleno = p_saleno;
$$;

CREATE OR REPLACE FUNCTION public.erp_sales_access()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('canSeeDeleted', public.erp_sales_is_admin(), 'rights', jsonb_build_object(
    'view', coalesce(public.erp_has_right('sales.view'), false),
    'add', coalesce(public.erp_has_right('sales.add'), false),
    'edit', coalesce(public.erp_has_right('sales.edit'), false),
    'delete', coalesce(public.erp_has_right('sales.delete'), false),
    'restore', public.erp_sales_is_admin() AND coalesce(public.erp_has_right('sales.restore'), false),
    'detailView', coalesce(public.erp_has_right('sales.detailView'), false),
    'detailAdd', coalesce(public.erp_has_right('sales.detailAdd'), false),
    'detailEdit', coalesce(public.erp_has_right('sales.detailEdit'), false),
    'detailDelete', coalesce(public.erp_has_right('sales.detailDelete'), false)
  ));
$$;

CREATE OR REPLACE FUNCTION public.erp_sales_list(
  p_search text DEFAULT '', p_status text DEFAULT 'active', p_page integer DEFAULT 1, p_page_size integer DEFAULT 20
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb;
BEGIN
  PERFORM public.erp_sales_require('sales.view');
  IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 21474836 OR p_page_size IS NULL
     OR p_page_size NOT BETWEEN 1 AND 100 OR p_search IS NULL OR length(p_search) > 100
     OR p_status IS NULL OR p_status NOT IN ('active', 'deleted', 'all') THEN
    RAISE EXCEPTION 'Invalid sales filters.' USING ERRCODE = '22023';
  END IF;
  IF NOT public.erp_sales_is_admin() THEN
    IF p_status = 'deleted' THEN RAISE EXCEPTION 'Deleted sales require an administrator.' USING ERRCODE = '42501'; END IF;
    p_status := 'active'; -- "all" never broadens an ordinary user's scope.
  END IF;
  WITH matching AS (
    SELECT s.saleno, s.stamp FROM public.sale s
    LEFT JOIN public.customer c ON c.custno = s.custno
    LEFT JOIN public.users u ON u.id = s.salesperson_id
    LEFT JOIN public.employee e ON e.empno = coalesce(s.salesperson_empno, u.empno)
    WHERE (p_status = 'all' OR s.is_deleted = (p_status = 'deleted'))
      AND (p_search = '' OR strpos(lower(concat_ws(' ', s.saleno, s.custno, c.custname,
           s.salesperson_id::text, s.salesperson_empno, u.name, u.empno, e.firstname, e.lastname)), lower(btrim(p_search))) > 0)
  ), paged AS (
    SELECT * FROM matching ORDER BY stamp DESC, saleno DESC
    LIMIT p_page_size OFFSET (p_page::bigint - 1) * p_page_size
  ) SELECT jsonb_build_object(
    'sales', coalesce((SELECT jsonb_agg(public.erp_sale_json(saleno) ORDER BY stamp DESC, saleno DESC) FROM paged), '[]'::jsonb),
    'total', (SELECT count(*) FROM matching), 'page', p_page, 'pageSize', p_page_size
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sale_snapshot(p_saleno text, p_detail_status text DEFAULT 'active')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sale public.sale; v_admin boolean; v_details jsonb := '[]'; v_payments jsonb;
BEGIN
  PERFORM public.erp_sales_require('sales.view');
  v_admin := public.erp_sales_is_admin();
  SELECT * INTO v_sale FROM public.sale WHERE saleno = p_saleno AND (NOT is_deleted OR v_admin);
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale was not found.' USING ERRCODE = 'P0002'; END IF;
  IF p_detail_status IS NULL OR p_detail_status NOT IN ('active', 'deleted', 'all') THEN
    RAISE EXCEPTION 'Invalid line-item status.' USING ERRCODE = '22023';
  END IF;
  IF NOT v_admin THEN
    IF p_detail_status = 'deleted' THEN RAISE EXCEPTION 'Deleted lines require an administrator.' USING ERRCODE = '42501'; END IF;
    p_detail_status := 'active';
  END IF;
  IF public.erp_has_right('sales.detailView') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'productCode', d.prodcode, 'productDescription', p.description, 'productUnit', p.unit,
      'quantity', d.quantity::text, 'unitPrice', d.unitprice::text,
      'lineTotal', round(d.quantity * d.unitprice, 2)::numeric(24,2)::text
    ) || CASE WHEN v_admin THEN jsonb_build_object('isDeleted', d.is_deleted, 'stamp', d.stamp, 'stampAction', d.stamp_action, 'stampActor', d.stamp_actor) ELSE '{}'::jsonb END
      ORDER BY d.stamp, d.id), '[]'::jsonb) INTO v_details
    FROM public.sale_detail d LEFT JOIN public.product p ON p.prodcode = d.prodcode
    WHERE d.saleno = p_saleno AND (p_detail_status = 'all' OR d.is_deleted = (p_detail_status = 'deleted'));
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'receiptNumber', receipt_no, 'paymentDate', payment_date,
    'amount', amount::text, 'method', method, 'reference', reference
  ) ORDER BY payment_date DESC, stamp DESC, id), '[]'::jsonb) INTO v_payments
  FROM public.sale_payment WHERE saleno = p_saleno AND NOT is_deleted;
  RETURN jsonb_build_object('sale', public.erp_sale_json(p_saleno), 'details', v_details, 'payments', v_payments,
    'saleDate', v_sale.saledate) || (SELECT jsonb_build_object('total', round(total, 2)::numeric(24,2)::text,
    'paid', round(paid, 2)::numeric(24,2)::text, 'balance', round(balance, 2)::numeric(24,2)::text,
    'locked', paid > 0) FROM public.erp_sale_totals(p_saleno));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sales_employee_number(p_id text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.empno::text FROM public.employee e WHERE e.empno = p_id
  UNION ALL SELECT u.empno::text FROM public.users u WHERE u.id::text = p_id AND u.empno IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM public.employee WHERE empno = p_id)
  LIMIT 1;
$$;

-- Locks master records against concurrent inactivation while a sale is saved.
CREATE OR REPLACE FUNCTION public.erp_sales_header_guard(p_customer text, p_employee text, p_date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_date IS NULL OR p_date > CURRENT_DATE OR p_date < DATE '1000-01-01'
     OR p_customer IS NULL OR length(p_customer) NOT BETWEEN 1 AND 20 OR p_employee IS NULL THEN
    RAISE EXCEPTION 'Choose a customer, employee and valid sale date (not in the future).' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.customer WHERE custno = p_customer AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active customer.' USING ERRCODE = '23514'; END IF;
  PERFORM 1 FROM public.employee e WHERE empno = public.erp_sales_employee_number(p_employee) AND NOT is_deleted
    AND hiredate <= p_date AND hiredate <= CURRENT_DATE
    AND (sepdate IS NULL OR sepdate > CURRENT_DATE) AND (sepdate IS NULL OR sepdate > p_date) FOR UPDATE;
  IF NOT FOUND THEN
    -- Only genuinely unlinked legacy accounts use profile dates. Linked accounts
    -- must pass the canonical employee's lifecycle checks and lock above.
    PERFORM 1 FROM public.users u WHERE u.id::text = p_employee AND NOT u.is_deleted
      AND u.empno IS NULL
      AND (u.separation_date IS NULL OR u.separation_date > CURRENT_DATE)
      AND (u.separation_date IS NULL OR u.separation_date > p_date) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active employee employed on the sale date.' USING ERRCODE = '23514'; END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sale_price_info(p_code text, p_date date)
RETURNS TABLE(unitprice numeric, effdate date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT price.unitprice, price.effdate
  FROM public.get_product_price_as_of(p_code::varchar, p_date) price;
$$;

-- The application catalogue, reports and sales share product/pricehist authority.
-- Independent plural products/product_prices data is never merged or selected.
CREATE OR REPLACE FUNCTION public.erp_sale_price(p_code text, p_date date)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_price numeric;
BEGIN
  PERFORM 1 FROM public.product WHERE prodcode = p_code AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active product.' USING ERRCODE = '23514'; END IF;
  SELECT unitprice INTO v_price FROM public.erp_sale_price_info(p_code, p_date);
  IF v_price IS NULL THEN RAISE EXCEPTION 'No active product price applies on this sale date.' USING ERRCODE = '23514'; END IF;
  IF v_price < 0 OR v_price > 9999999999.99 OR v_price <> round(v_price, 2) THEN
    RAISE EXCEPTION 'The product price is outside the supported range.' USING ERRCODE = '23514';
  END IF;
  RETURN v_price;
END;
$$;

CREATE OR REPLACE FUNCTION public.next_sale_number()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_next text; v_number text;
BEGIN
  PERFORM public.erp_sales_require('sales.add');
  LOOP
    v_next := nextval('public.sale_number_seq')::text;
    v_number := 'S' || lpad(v_next, greatest(6, length(v_next)), '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.sale WHERE saleno = v_number);
  END LOOP;
  RETURN v_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_create_sale(p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_customer text; v_employee text; v_date date; v_number text;
BEGIN
  PERFORM public.erp_sales_require('sales.add');
  PERFORM public.erp_sales_input(p_input, ARRAY['customerCode', 'salespersonId', 'saleDate']);
  IF jsonb_typeof(p_input->'customerCode') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_input->'salespersonId') IS DISTINCT FROM 'string'
     OR coalesce(p_input->>'saleDate', '') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Invalid sale header.' USING ERRCODE = '22023';
  END IF;
  v_customer := btrim(p_input->>'customerCode'); v_employee := public.erp_sales_employee_number(btrim(p_input->>'salespersonId'));
  v_date := (p_input->>'saleDate')::date;
  PERFORM public.erp_sales_header_guard(v_customer, v_employee, v_date);
  v_number := public.next_sale_number();
  INSERT INTO public.sale(saleno, custno, salesperson_empno, saledate, stamp)
  VALUES(v_number, v_customer, v_employee, v_date, clock_timestamp());
  RETURN jsonb_build_object('sale', public.erp_sale_json(v_number));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_update_sale(p_saleno text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sale public.sale; v_date date; v_customer text; v_employee text; v_detail public.sale_detail;
BEGIN
  PERFORM public.erp_sales_require('sales.edit');
  PERFORM public.erp_sales_input(p_input, ARRAY['customerCode', 'salespersonId', 'saleDate']);
  SELECT * INTO v_sale FROM public.sale WHERE saleno = p_saleno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active sale was not found.' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.sale_payment WHERE saleno = p_saleno AND NOT is_deleted) THEN
    RAISE EXCEPTION 'A sale with recorded payments cannot be edited.' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(p_input->'customerCode') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_input->'salespersonId') IS DISTINCT FROM 'string'
     OR coalesce(p_input->>'saleDate', '') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Invalid sale header.' USING ERRCODE = '22023';
  END IF;
  v_date := (p_input->>'saleDate')::date; v_customer := btrim(p_input->>'customerCode');
  v_employee := public.erp_sales_employee_number(btrim(p_input->>'salespersonId'));
  PERFORM public.erp_sales_header_guard(v_customer, v_employee, v_date);
  IF v_customer = v_sale.custno AND v_employee = v_sale.salesperson_empno AND v_date = v_sale.saledate THEN
    RETURN jsonb_build_object('sale', public.erp_sale_json(p_saleno));
  END IF;
  IF v_date <> v_sale.saledate THEN
    IF EXISTS(SELECT 1 FROM public.sale_detail WHERE saleno = p_saleno AND NOT is_deleted) THEN
      PERFORM public.erp_sales_require('sales.detailEdit');
    END IF;
    FOR v_detail IN SELECT * FROM public.sale_detail WHERE saleno = p_saleno AND NOT is_deleted ORDER BY prodcode LOOP
      UPDATE public.sale_detail SET unitprice = public.erp_sale_price(v_detail.prodcode, v_date), stamp = clock_timestamp()
      WHERE id = v_detail.id;
    END LOOP;
  END IF;
  IF (SELECT total FROM public.erp_sale_totals(p_saleno)) > 9999999999.99 THEN
    RAISE EXCEPTION 'Sale total exceeds the supported maximum of 9999999999.99.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.sale SET custno = v_customer, salesperson_empno = v_employee, salesperson_id = NULL, saledate = v_date, stamp = clock_timestamp()
    WHERE saleno = p_saleno;
  RETURN jsonb_build_object('sale', public.erp_sale_json(p_saleno));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_mutate_sale_detail(p_saleno text, p_detail_id uuid, p_action text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sale public.sale; v_detail public.sale_detail; v_code text; v_qty numeric; v_price numeric;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('add', 'edit', 'delete', 'restore') THEN
    RAISE EXCEPTION 'Invalid line-item action.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.erp_sales_require(CASE p_action WHEN 'add' THEN 'sales.detailAdd'
    WHEN 'edit' THEN 'sales.detailEdit' WHEN 'delete' THEN 'sales.detailDelete' ELSE 'sales.restore' END);
  IF p_action = 'restore' AND NOT public.erp_sales_is_admin() THEN
    RAISE EXCEPTION 'Restoration requires an administrator.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_sale FROM public.sale WHERE saleno = p_saleno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active sale was not found. Restore the header first.' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.sale_payment WHERE saleno = p_saleno AND NOT is_deleted) THEN
    RAISE EXCEPTION 'Line items are locked after the first payment.' USING ERRCODE = '23514';
  END IF;
  PERFORM public.erp_sales_header_guard(v_sale.custno, coalesce(v_sale.salesperson_empno, v_sale.salesperson_id::text), v_sale.saledate);
  IF p_action = 'add' AND p_detail_id IS NOT NULL THEN
    RAISE EXCEPTION 'New line-item IDs are generated.' USING ERRCODE = '22023';
  END IF;
  IF p_action <> 'add' THEN
    SELECT * INTO v_detail FROM public.sale_detail WHERE id = p_detail_id AND saleno = p_saleno
      AND is_deleted = (p_action = 'restore');
    IF NOT FOUND THEN RAISE EXCEPTION 'Sale line item was not found.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  PERFORM public.erp_sales_input(p_input, CASE WHEN p_action IN ('add', 'edit')
    THEN ARRAY['productCode', 'quantity'] ELSE ARRAY[]::text[] END);
  IF p_action IN ('add', 'edit') THEN
    IF jsonb_typeof(p_input->'productCode') IS DISTINCT FROM 'string'
       OR jsonb_typeof(p_input->'quantity') IS DISTINCT FROM 'string'
       OR coalesce(p_input->>'quantity', '') !~ '^(0|[1-9][0-9]{0,10})(\.[0-9]{1,6})?$' THEN
      RAISE EXCEPTION 'Choose a product and a positive quantity with at most 6 decimal places.' USING ERRCODE = '22023';
    END IF;
    v_code := btrim(p_input->>'productCode'); v_qty := (p_input->>'quantity')::numeric;
    IF length(v_code) NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'Choose a product.' USING ERRCODE = '22023';
    END IF;
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Choose a positive quantity.' USING ERRCODE = '22023';
    END IF;
    IF p_action = 'edit' AND v_code = v_detail.prodcode AND v_qty = v_detail.quantity THEN
      RETURN jsonb_build_object('success', true, 'sale', public.erp_sale_json(p_saleno));
    END IF;
    -- Quantity-only edits preserve the saved historical price and therefore do
    -- not fail when the catalogue's current dated price has since changed.
    IF p_action = 'edit' AND v_code = v_detail.prodcode THEN
      v_price := v_detail.unitprice;
    ELSE
      v_price := public.erp_sale_price(v_code, v_sale.saledate);
    END IF;
    IF p_action = 'add' THEN
      INSERT INTO public.sale_detail(saleno, prodcode, quantity, unitprice, stamp)
        VALUES(p_saleno, v_code, v_qty, v_price, clock_timestamp());
    ELSE
      UPDATE public.sale_detail SET prodcode = v_code, quantity = v_qty, unitprice = v_price, stamp = clock_timestamp()
        WHERE id = p_detail_id;
    END IF;
  ELSIF p_action = 'delete' THEN
    UPDATE public.sale_detail SET is_deleted = true, stamp = clock_timestamp() WHERE id = p_detail_id;
  ELSE
    -- A date edit reprices active rows. A restored row must match that same sale date.
    v_price := public.erp_sale_price(v_detail.prodcode, v_sale.saledate);
    UPDATE public.sale_detail SET is_deleted = false, unitprice = v_price, stamp = clock_timestamp() WHERE id = p_detail_id;
  END IF;
  IF (SELECT total FROM public.erp_sale_totals(p_saleno)) > 9999999999.99 THEN
    RAISE EXCEPTION 'Sale total exceeds the supported maximum of 9999999999.99.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.sale SET stamp = clock_timestamp() WHERE saleno = p_saleno;
  RETURN jsonb_build_object('success', true, 'sale', public.erp_sale_json(p_saleno));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sale_lifecycle(p_saleno text, p_restore boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sale public.sale; v_detail public.sale_detail;
BEGIN
  IF p_restore IS NULL THEN RAISE EXCEPTION 'Choose a lifecycle action.' USING ERRCODE = '22023'; END IF;
  PERFORM public.erp_sales_require(CASE WHEN p_restore THEN 'sales.restore' ELSE 'sales.delete' END);
  IF p_restore AND NOT public.erp_sales_is_admin() THEN
    RAISE EXCEPTION 'Restoration requires an administrator.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_sale FROM public.sale WHERE saleno = p_saleno AND is_deleted = p_restore FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale with the requested status was not found.' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.sale_payment WHERE saleno = p_saleno AND NOT is_deleted) THEN
    RAISE EXCEPTION 'A sale with recorded payments cannot be deleted or restored.' USING ERRCODE = '23514';
  END IF;
  IF NOT p_restore AND EXISTS(SELECT 1 FROM public.sale_detail WHERE saleno = p_saleno AND NOT is_deleted) THEN
    RAISE EXCEPTION 'Delete active line items before deleting their sale.' USING ERRCODE = '23514';
  END IF;
  IF p_restore THEN
    PERFORM public.erp_sales_header_guard(v_sale.custno, coalesce(v_sale.salesperson_empno, v_sale.salesperson_id::text), v_sale.saledate);
    FOR v_detail IN SELECT * FROM public.sale_detail WHERE saleno = p_saleno AND NOT is_deleted ORDER BY prodcode LOOP
      PERFORM public.erp_sale_price(v_detail.prodcode, v_sale.saledate);
    END LOOP;
  END IF;
  -- Child statuses are preserved; individually deleted rows do not resurrect.
  UPDATE public.sale SET is_deleted = NOT p_restore, stamp = clock_timestamp() WHERE saleno = p_saleno;
  RETURN jsonb_build_object('success', true, 'sale', public.erp_sale_json(p_saleno));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_record_sale_payment(p_saleno text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sale public.sale; v_request uuid; v_existing public.sale_payment; v_amount numeric;
  v_date date; v_method text; v_reference text; v_balance numeric; v_total numeric; v_next text; v_receipt text;
BEGIN
  PERFORM public.erp_sales_require('sales.add');
  PERFORM public.erp_sales_input(p_input, ARRAY['paymentDate', 'amount', 'method', 'reference', 'requestId']);
  IF coalesce(p_input->>'amount', '') !~ '^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$'
     OR coalesce(p_input->>'paymentDate', '') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
     OR jsonb_typeof(p_input->'requestId') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_input->'method') IS DISTINCT FROM 'string'
     OR (p_input->>'reference' IS NOT NULL AND jsonb_typeof(p_input->'reference') <> 'string') THEN
    RAISE EXCEPTION 'Submit a valid payment with a request ID and at most two decimal places.' USING ERRCODE = '22023';
  END IF;
  v_amount := (p_input->>'amount')::numeric; v_date := (p_input->>'paymentDate')::date;
  v_request := (p_input->>'requestId')::uuid; v_method := p_input->>'method';
  v_reference := nullif(btrim(p_input->>'reference'), '');
  IF v_amount <= 0 OR v_amount > 9999999999.99 OR v_date > CURRENT_DATE
     OR v_method NOT IN ('cash', 'card', 'bank_transfer', 'check', 'other') OR length(v_reference) > 100 THEN
    RAISE EXCEPTION 'Check the payment amount, date, method and reference.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_sale FROM public.sale WHERE saleno = p_saleno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active sale was not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_existing FROM public.sale_payment WHERE request_id = v_request;
  IF FOUND THEN
    IF v_existing.saleno <> p_saleno OR v_existing.amount <> v_amount OR v_existing.payment_date <> v_date
       OR v_existing.method <> v_method OR v_existing.reference IS DISTINCT FROM v_reference OR v_existing.is_deleted THEN
      RAISE EXCEPTION 'This payment request ID was already used with different values.' USING ERRCODE = '23514';
    END IF;
    RETURN jsonb_build_object('success', true, 'receiptNumber', v_existing.receipt_no, 'replayed', true,
      'sale', public.erp_sale_json(p_saleno));
  END IF;
  -- Collect existing debt without requiring the original employee to still work here.
  IF v_sale.saledate IS NULL OR v_sale.saledate > CURRENT_DATE OR v_sale.saledate < DATE '1000-01-01'
     OR v_sale.custno IS NULL OR length(v_sale.custno) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Choose a customer and valid sale date (not in the future).' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.customer WHERE custno = v_sale.custno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active customer.' USING ERRCODE = '23514'; END IF;
  IF v_date < v_sale.saledate THEN RAISE EXCEPTION 'Payment date cannot be before the sale date.' USING ERRCODE = '22023'; END IF;
  SELECT total, balance INTO v_total, v_balance FROM public.erp_sale_totals(p_saleno);
  IF v_total <= 0 THEN RAISE EXCEPTION 'Add a priced line item before recording payment.' USING ERRCODE = '23514'; END IF;
  IF v_amount > v_balance THEN RAISE EXCEPTION 'Payment exceeds the remaining balance of %.', v_balance USING ERRCODE = '23514'; END IF;
  IF v_reference IS NOT NULL AND EXISTS(SELECT 1 FROM public.sale_payment
    WHERE saleno = p_saleno AND NOT is_deleted AND lower(btrim(reference)) = lower(v_reference)) THEN
    RAISE EXCEPTION 'This payment reference is already recorded on this sale.' USING ERRCODE = '23514';
  END IF;
  LOOP
    v_next := nextval('public.sale_receipt_number_seq')::text;
    v_receipt := 'OR-' || lpad(v_next, greatest(6, length(v_next)), '0');
    EXIT WHEN NOT EXISTS(SELECT 1 FROM public.sale_payment WHERE receipt_no = v_receipt);
  END LOOP;
  INSERT INTO public.sale_payment(saleno, payment_date, amount, method, reference, request_id, receipt_no, stamp)
    VALUES(p_saleno, v_date, v_amount, v_method, v_reference, v_request, v_receipt, clock_timestamp());
  UPDATE public.sale SET stamp = clock_timestamp() WHERE saleno = p_saleno;
  RETURN jsonb_build_object('success', true, 'receiptNumber', v_receipt, 'sale', public.erp_sale_json(p_saleno));
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_sales_options(p_sale_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb;
BEGIN
  PERFORM public.erp_sales_require('sales.view');
  IF p_sale_date > CURRENT_DATE OR p_sale_date < DATE '1000-01-01' THEN
    RAISE EXCEPTION 'Choose a valid sale date.' USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_build_object(
    'customers', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', custno, 'name', custname) ORDER BY custname, custno), '[]'::jsonb)
                  FROM public.customer WHERE NOT is_deleted),
    'salespersons', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', empno, 'name', concat_ws(' ', firstname, lastname), 'employeeNumber', empno)
                    ORDER BY lastname, firstname, empno), '[]'::jsonb) FROM public.employee WHERE NOT is_deleted
                    AND hiredate <= coalesce(p_sale_date, CURRENT_DATE) AND hiredate <= CURRENT_DATE
                    AND (sepdate IS NULL OR sepdate > CURRENT_DATE)
                    AND (sepdate IS NULL OR sepdate > coalesce(p_sale_date, CURRENT_DATE))),
    'products', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', prodcode, 'description', description, 'unit', unit,
                   'unitPrice', price.unitprice::numeric(12,2)::text, 'priceEffectiveDate', price.effdate)
                 ORDER BY description, prodcode), '[]'::jsonb) FROM public.product p
                 LEFT JOIN LATERAL public.erp_sale_price_info(p.prodcode, coalesce(p_sale_date, CURRENT_DATE)) price ON true
                  WHERE NOT p.is_deleted)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

-- Remove legacy permissive policies. Authenticated writes must use the locked RPCs.
DO $$ DECLARE p record; BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'
    AND tablename IN ('sale', 'sale_detail', 'sale_payment') LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END; $$;
DO $$ DECLARE t text; v_columns text; BEGIN
  FOREACH t IN ARRAY ARRAY['sale','sale_detail','sale_payment'] LOOP
    SELECT string_agg(quote_ident(attname), ',') INTO v_columns FROM pg_catalog.pg_attribute
      WHERE attrelid = to_regclass('public.' || t) AND attnum > 0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON public.%I FROM PUBLIC,anon,authenticated', v_columns, t);
  END LOOP;
END; $$;
CREATE POLICY sale_scoped_read ON public.sale FOR SELECT TO authenticated
  USING (public.erp_has_right('sales.view') AND (NOT is_deleted OR public.erp_sales_is_admin()));
CREATE POLICY sale_detail_scoped_read ON public.sale_detail FOR SELECT TO authenticated
  USING (public.erp_has_right('sales.view') AND public.erp_has_right('sales.detailView')
    AND (NOT is_deleted OR public.erp_sales_is_admin()) AND EXISTS(SELECT 1 FROM public.sale s WHERE s.saleno = sale_detail.saleno));
CREATE VIEW public.sale_details WITH (security_invoker = true) AS
  SELECT id,saleno,prodcode,quantity,unitprice,is_deleted,stamp FROM public.sale_detail WHERE NOT is_deleted;
CREATE POLICY sale_payment_scoped_read ON public.sale_payment FOR SELECT TO authenticated
  USING (public.erp_has_right('sales.view') AND NOT is_deleted AND EXISTS(SELECT 1 FROM public.sale s WHERE s.saleno = sale_payment.saleno));
REVOKE ALL ON public.sale, public.sale_detail, public.sale_payment FROM PUBLIC, anon, authenticated;
-- Narrow direct reads remain compatible with report queries. Metadata is available
-- only through the role-masked RPC, including to ordinary PostgREST callers.
GRANT SELECT(saleno,custno,salesperson_id,salesperson_empno,empno,saledate) ON public.sale TO authenticated;
GRANT SELECT(id,saleno,prodcode,quantity,unitprice) ON public.sale_detail TO authenticated;
GRANT SELECT(id,saleno,payment_date,amount,method,reference,receipt_no) ON public.sale_payment TO authenticated;
REVOKE ALL ON public.sale_active, public.sale_details FROM PUBLIC, anon, authenticated;

-- Every SECURITY DEFINER helper starts private. Expose only bounded entry points.
REVOKE ALL ON FUNCTION public.erp_sales_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_sales_is_admin() TO authenticated;
REVOKE ALL ON FUNCTION public.erp_sales_require(text), public.erp_sales_input(jsonb,text[]),
  public.erp_sale_totals(text), public.erp_sale_json(text), public.erp_sales_header_guard(text,text,date), public.erp_sales_employee_number(text),
  public.erp_sale_price(text,date), public.erp_sale_price_info(text,date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.erp_sales_access(), public.erp_sales_list(text,text,integer,integer),
  public.erp_sale_snapshot(text,text), public.erp_create_sale(jsonb), public.erp_update_sale(text,jsonb),
  public.erp_mutate_sale_detail(text,uuid,text,jsonb), public.erp_sale_lifecycle(text,boolean),
  public.erp_record_sale_payment(text,jsonb), public.erp_sales_options(date), public.next_sale_number() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_sales_access(), public.erp_sales_list(text,text,integer,integer),
  public.erp_sale_snapshot(text,text), public.erp_create_sale(jsonb), public.erp_update_sale(text,jsonb),
  public.erp_mutate_sale_detail(text,uuid,text,jsonb), public.erp_sale_lifecycle(text,boolean),
  public.erp_record_sale_payment(text,jsonb), public.erp_sales_options(date), public.next_sale_number() TO authenticated;
REVOKE ALL ON SEQUENCE public.sale_number_seq, public.sale_receipt_number_seq FROM anon, authenticated;
COMMIT;
