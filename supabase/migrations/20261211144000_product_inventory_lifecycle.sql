-- Explicit counts, never guessed from imported sales. No existing business row
-- is backfilled, repriced, restamped or deducted by this migration.
BEGIN;

CREATE TABLE public.product_stock (
  prodcode text PRIMARY KEY REFERENCES public.product(prodcode),
  on_hand bigint NOT NULL CHECK (on_hand BETWEEN 0 AND 99999999999),
  version bigint NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.product_stock_allocation (
  detail_id uuid PRIMARY KEY REFERENCES public.sale_detail(id),
  prodcode text NOT NULL REFERENCES public.product(prodcode),
  quantity bigint NOT NULL CHECK (quantity BETWEEN 0 AND 99999999999),
  restore_quantity bigint NOT NULL CHECK (restore_quantity BETWEEN 0 AND 99999999999)
);
ALTER TABLE public.product_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_stock_allocation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_stock,public.product_stock_allocation FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.erp_set_product_stock(p_prodcode text,p_on_hand text,p_expected_version bigint,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_stock public.product_stock; v_count bigint; v_before bigint;
BEGIN
  IF NOT public.erp_has_right('products.view') OR NOT public.erp_catalogue_can_manage_deleted('products.edit') THEN
    RAISE EXCEPTION 'Active administrator stock permission required.' USING ERRCODE='42501';
  END IF;
  IF p_on_hand IS NULL OR p_on_hand !~ '^(0|[1-9][0-9]{0,10})$'
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 200 OR p_reason ~ '[[:cntrl:]]'
    OR p_expected_version < 0 OR p_expected_version > 9007199254740991 THEN
    RAISE EXCEPTION 'Enter a whole stock count and a reason.' USING ERRCODE='22023';
  END IF;
  v_count:=p_on_hand::bigint;
  PERFORM 1 FROM public.product WHERE prodcode=p_prodcode AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active product not found.' USING ERRCODE='P0002'; END IF;
  SELECT * INTO v_stock FROM public.product_stock WHERE prodcode=p_prodcode FOR UPDATE;
  IF (v_stock.prodcode IS NULL AND p_expected_version IS NOT NULL)
    OR (v_stock.prodcode IS NOT NULL AND p_expected_version IS DISTINCT FROM v_stock.version) THEN
    RAISE EXCEPTION 'Stock changed. Reload before counting.' USING ERRCODE='40001';
  END IF;
  v_before:=v_stock.on_hand;
  INSERT INTO public.product_stock(prodcode,on_hand,version) VALUES(p_prodcode,v_count,1)
    ON CONFLICT (prodcode) DO UPDATE SET on_hand=EXCLUDED.on_hand,version=product_stock.version+1,updated_at=clock_timestamp()
    RETURNING * INTO v_stock;
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details)
    VALUES('product_stock',p_prodcode,'count',auth.uid(),jsonb_build_object('before',v_before,'after',v_count,'reason',btrim(p_reason),'version',v_stock.version));
  RETURN jsonb_build_object('productCode',p_prodcode,'stockOnHand',v_stock.on_hand,'stockVersion',v_stock.version);
END;
$$;

-- Product locks coordinate counts, product archive and concurrent sale lines.
CREATE FUNCTION public.erp_product_stock_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM 1 FROM public.product WHERE prodcode=NEW.prodcode FOR UPDATE;
  ELSIF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Use soft deletion for sale line history.' USING ERRCODE='42501';
  ELSE
    PERFORM 1 FROM public.product WHERE prodcode IN (OLD.prodcode,NEW.prodcode) ORDER BY prodcode FOR UPDATE;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.erp_product_stock_move(p_prodcode text,p_delta bigint,p_detail_id uuid,p_saleno text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_stock public.product_stock; v_after numeric;
BEGIN
  SELECT * INTO v_stock FROM public.product_stock WHERE prodcode=p_prodcode FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF; -- Unknown inventory remains unknown.
  v_after:=v_stock.on_hand::numeric+p_delta;
  IF v_after<0 THEN RAISE EXCEPTION 'Insufficient stock for product %.',p_prodcode USING ERRCODE='23514'; END IF;
  IF v_after>99999999999 THEN RAISE EXCEPTION 'Stock exceeds the supported maximum.' USING ERRCODE='23514'; END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated stock movement required.' USING ERRCODE='42501'; END IF;
  UPDATE public.product_stock SET on_hand=v_after::bigint,version=version+1,updated_at=clock_timestamp() WHERE prodcode=p_prodcode;
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details)
    VALUES('product_stock',p_prodcode,CASE WHEN p_delta<0 THEN 'sale_allocate' ELSE 'sale_release' END,auth.uid(),
      jsonb_build_object('before',v_stock.on_hand,'after',v_after,'delta',p_delta,'detailId',p_detail_id,'saleNumber',p_saleno));
  RETURN true;
END;
$$;

CREATE FUNCTION public.erp_product_stock_apply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_alloc public.product_stock_allocation; v_release bigint:=0; v_consume numeric:=0; v_allocated bigint:=0;
  v_id uuid; v_sale text; v_new_active boolean:=false; v_restore bigint:=0;
BEGIN
  IF TG_OP='UPDATE' AND NEW.prodcode=OLD.prodcode AND NEW.quantity=OLD.quantity AND NEW.is_deleted=OLD.is_deleted THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN v_id:=NEW.id; v_sale:=NEW.saleno;
  ELSE v_id:=OLD.id; v_sale:=OLD.saleno; END IF;
  SELECT * INTO v_alloc FROM public.product_stock_allocation WHERE detail_id=v_id FOR UPDATE;
  v_allocated:=coalesce(v_alloc.quantity,0);
  v_restore:=coalesce(v_alloc.restore_quantity,0);
  IF TG_OP<>'DELETE' THEN v_new_active:=NOT NEW.is_deleted; END IF;
  IF TG_OP<>'INSERT' THEN
    IF v_alloc.prodcode IS NOT NULL AND v_alloc.prodcode<>OLD.prodcode THEN
      RAISE EXCEPTION 'Stock allocation identity mismatch.' USING ERRCODE='23514';
    END IF;
    IF TG_OP='DELETE' OR NOT v_new_active OR NEW.prodcode<>OLD.prodcode THEN
      v_release:=v_allocated;
      IF NOT v_new_active THEN v_restore:=v_allocated; END IF;
    ELSIF NOT OLD.is_deleted AND NEW.quantity<OLD.quantity THEN
      -- Never release historical units that were not allocated after counting.
      IF least(v_allocated,OLD.quantity-NEW.quantity)<>trunc(least(v_allocated,OLD.quantity-NEW.quantity)) THEN
        RAISE EXCEPTION 'Counted stock requires whole-unit changes; historical quantities cannot be rounded.' USING ERRCODE='22023';
      END IF;
      v_release:=least(v_allocated,OLD.quantity-NEW.quantity)::bigint;
    END IF;
    IF v_release>0 THEN
      IF NOT public.erp_product_stock_move(OLD.prodcode,v_release,v_id,v_sale) THEN
        RAISE EXCEPTION 'Counted allocation lost its stock record.' USING ERRCODE='23514';
      END IF;
      v_allocated:=v_allocated-v_release;
    END IF;
  END IF;
  IF v_new_active THEN
    IF TG_OP='INSERT' OR NEW.prodcode<>OLD.prodcode THEN v_consume:=NEW.quantity;
    ELSIF OLD.is_deleted THEN v_consume:=v_restore;
    ELSE v_consume:=greatest(NEW.quantity-OLD.quantity,0); END IF;
    IF v_consume>0 THEN
      PERFORM 1 FROM public.product WHERE prodcode=NEW.prodcode AND NOT is_deleted;
      IF NOT FOUND THEN RAISE EXCEPTION 'An active product is required.' USING ERRCODE='23514'; END IF;
    END IF;
    IF v_consume>0 AND EXISTS(SELECT 1 FROM public.product_stock WHERE prodcode=NEW.prodcode) THEN
      IF v_consume<>trunc(v_consume) OR v_consume>99999999999 THEN
        RAISE EXCEPTION 'Counted stock requires whole units; historical quantities cannot be rounded.' USING ERRCODE='22023';
      END IF;
      IF public.erp_product_stock_move(NEW.prodcode,-v_consume::bigint,v_id,v_sale) THEN v_allocated:=v_allocated+v_consume::bigint; END IF;
    END IF;
    v_restore:=v_allocated;
  END IF;
  IF v_allocated>0 OR v_restore>0 OR v_alloc.detail_id IS NOT NULL THEN
    INSERT INTO public.product_stock_allocation(detail_id,prodcode,quantity,restore_quantity) VALUES(v_id,NEW.prodcode,v_allocated,v_restore)
      ON CONFLICT(detail_id) DO UPDATE SET prodcode=EXCLUDED.prodcode,quantity=EXCLUDED.quantity,restore_quantity=EXCLUDED.restore_quantity;
  ELSE
    DELETE FROM public.product_stock_allocation WHERE detail_id=v_id;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER aa_product_stock_lock BEFORE INSERT OR UPDATE OR DELETE ON public.sale_detail
  FOR EACH ROW EXECUTE FUNCTION public.erp_product_stock_lock();
CREATE TRIGGER product_stock_apply AFTER INSERT OR UPDATE OR DELETE ON public.sale_detail
  FOR EACH ROW EXECUTE FUNCTION public.erp_product_stock_apply();

-- Acquire both switch parents in the same order before erp_sale_price can lock
-- the new parent. Keep existing sales rights, pricing, payment and total gates.
CREATE OR REPLACE FUNCTION public.erp_mutate_sale_detail(p_saleno text,p_detail_id uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_sale public.sale; v_detail public.sale_detail; v_code text; v_qty numeric; v_price numeric;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('add','edit','delete','restore') THEN
    RAISE EXCEPTION 'Invalid line-item action.' USING ERRCODE='22023';
  END IF;
  PERFORM public.erp_sales_require(CASE p_action WHEN 'add' THEN 'sales.detailAdd'
    WHEN 'edit' THEN 'sales.detailEdit' WHEN 'delete' THEN 'sales.detailDelete' ELSE 'sales.restore' END);
  IF p_action='restore' AND NOT public.erp_sales_is_admin() THEN
    RAISE EXCEPTION 'Restoration requires an administrator.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_sale FROM public.sale WHERE saleno=p_saleno AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active sale was not found. Restore the header first.' USING ERRCODE='P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.sale_payment WHERE saleno=p_saleno AND NOT is_deleted) THEN
    RAISE EXCEPTION 'Line items are locked after the first payment.' USING ERRCODE='23514';
  END IF;
  PERFORM public.erp_sales_header_guard(v_sale.custno,coalesce(v_sale.salesperson_empno,v_sale.salesperson_id::text),v_sale.saledate);
  IF p_action='add' AND p_detail_id IS NOT NULL THEN
    RAISE EXCEPTION 'New line-item IDs are generated.' USING ERRCODE='22023';
  END IF;
  IF p_action<>'add' THEN
    SELECT * INTO v_detail FROM public.sale_detail WHERE id=p_detail_id AND saleno=p_saleno AND is_deleted=(p_action='restore');
    IF NOT FOUND THEN RAISE EXCEPTION 'Sale line item was not found.' USING ERRCODE='P0002'; END IF;
  END IF;
  PERFORM public.erp_sales_input(p_input,CASE WHEN p_action IN ('add','edit') THEN ARRAY['productCode','quantity'] ELSE ARRAY[]::text[] END);
  IF p_action IN ('add','edit') THEN
    IF jsonb_typeof(p_input->'productCode') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_input->'quantity') IS DISTINCT FROM 'string'
      OR coalesce(p_input->>'quantity','') !~ '^(0|[1-9][0-9]{0,10})(\.[0-9]{1,6})?$' THEN
      RAISE EXCEPTION 'Choose a product and a positive quantity with at most 6 decimal places.' USING ERRCODE='22023';
    END IF;
    v_code:=btrim(p_input->>'productCode'); v_qty:=(p_input->>'quantity')::numeric;
    IF length(v_code) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Choose a product.' USING ERRCODE='22023'; END IF;
    IF v_qty<=0 THEN RAISE EXCEPTION 'Choose a positive quantity.' USING ERRCODE='22023'; END IF;
    IF p_action='edit' AND v_code=v_detail.prodcode AND v_qty=v_detail.quantity THEN
      RETURN jsonb_build_object('success',true,'sale',public.erp_sale_json(p_saleno));
    END IF;
    PERFORM 1 FROM public.product WHERE prodcode IN (v_detail.prodcode,v_code) ORDER BY prodcode FOR UPDATE;
    IF p_action='edit' AND v_code=v_detail.prodcode THEN v_price:=v_detail.unitprice;
    ELSE v_price:=public.erp_sale_price(v_code,v_sale.saledate); END IF;
    IF p_action='add' THEN
      INSERT INTO public.sale_detail(saleno,prodcode,quantity,unitprice,stamp) VALUES(p_saleno,v_code,v_qty,v_price,clock_timestamp());
    ELSE
      UPDATE public.sale_detail SET prodcode=v_code,quantity=v_qty,unitprice=v_price,stamp=clock_timestamp() WHERE id=p_detail_id;
    END IF;
  ELSIF p_action='delete' THEN
    UPDATE public.sale_detail SET is_deleted=true,stamp=clock_timestamp() WHERE id=p_detail_id;
  ELSE
    v_price:=public.erp_sale_price(v_detail.prodcode,v_sale.saledate);
    UPDATE public.sale_detail SET is_deleted=false,unitprice=v_price,stamp=clock_timestamp() WHERE id=p_detail_id;
  END IF;
  IF (SELECT total FROM public.erp_sale_totals(p_saleno))>9999999999.99 THEN
    RAISE EXCEPTION 'Sale total exceeds the supported maximum of 9999999999.99.' USING ERRCODE='23514';
  END IF;
  UPDATE public.sale SET stamp=clock_timestamp() WHERE saleno=p_saleno;
  RETURN jsonb_build_object('success',true,'sale',public.erp_sale_json(p_saleno));
END;
$$;

-- Product archive preserves all prices/sale history. Other parent/catalogue
-- guards keep their exact child checks; archived products still reject new children.
CREATE OR REPLACE FUNCTION public.erp_catalogue_has_children(p_table regclass,p_row jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_fk record; v_exists boolean;
BEGIN
  IF p_table='public.product'::regclass THEN RETURN false; END IF;
  FOR v_fk IN
    SELECT ns.nspname AS schema_name,cl.relname AS table_name,
      string_agg(format('to_jsonb(ch)->>%L = $1->>%L',ca.attname,pa.attname),' AND ' ORDER BY keys.ord) AS predicate
    FROM pg_catalog.pg_constraint fk JOIN pg_catalog.pg_class cl ON cl.oid=fk.conrelid
    JOIN pg_catalog.pg_namespace ns ON ns.oid=cl.relnamespace
    CROSS JOIN LATERAL unnest(fk.conkey,fk.confkey) WITH ORDINALITY AS keys(child_key,parent_key,ord)
    JOIN pg_catalog.pg_attribute ca ON ca.attrelid=fk.conrelid AND ca.attnum=keys.child_key
    JOIN pg_catalog.pg_attribute pa ON pa.attrelid=fk.confrelid AND pa.attnum=keys.parent_key
    WHERE fk.contype='f' AND fk.confrelid=p_table GROUP BY fk.oid,ns.nspname,cl.relname
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I ch WHERE %s AND public.erp_catalogue_row_active(to_jsonb(ch)))',v_fk.schema_name,v_fk.table_name,v_fk.predicate)
      INTO v_exists USING p_row;
    IF v_exists THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END;
$$;

-- Reuse the existing list/lifecycle projection and metadata masking unchanged.
CREATE OR REPLACE FUNCTION public.erp_catalogue_record(p_entity text,p_row jsonb,p_metadata boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_result jsonb; v_stamp text; v_stock public.product_stock;
BEGIN
  CASE p_entity
    WHEN 'customer' THEN v_result:=jsonb_build_object('id',p_row->'custno','code',p_row->'custno','name',p_row->'custname',
      'address',p_row->'address','pay_terms',public.erp_catalogue_term(p_row->>'payterm'));
    WHEN 'product' THEN
      SELECT * INTO v_stock FROM public.product_stock WHERE prodcode=p_row->>'prodcode';
      v_result:=jsonb_build_object('id',p_row->'prodcode','code',p_row->'prodcode','description',p_row->'description',
        'unit',public.erp_catalogue_unit(p_row->>'unit'),'current_price',p_row->'current_price',
        'stockOnHand',v_stock.on_hand,'stockVersion',v_stock.version);
    WHEN 'price' THEN v_result:=jsonb_build_object('id',p_row->'effdate','effective_date',p_row->'effdate','amount',p_row->'unitprice');
    ELSE RAISE EXCEPTION 'Unknown catalogue entity.' USING ERRCODE='22023';
  END CASE;
  IF p_metadata THEN
    SELECT (CASE action WHEN 'insert' THEN 'ADD' WHEN 'update' THEN 'EDIT' ELSE upper(action) END)||' '||actor_id::text||' '
      ||to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')||' UTC' INTO v_stamp FROM public.audit_log
      WHERE entity_type=CASE WHEN p_entity='price' THEN 'product_price' ELSE p_entity END
        AND entity_id=CASE p_entity WHEN 'customer' THEN p_row->>'custno' WHEN 'product' THEN p_row->>'prodcode'
          ELSE (p_row->>'prodcode')||':'||(p_row->>'effdate') END ORDER BY created_at DESC,id DESC LIMIT 1;
    v_result:=v_result||jsonb_build_object('is_deleted',p_row->'is_deleted','stamp',coalesce(v_stamp,p_row->>'stamp'),
      'status',CASE WHEN (p_row->>'is_deleted')::boolean THEN 'Deleted' ELSE 'Active' END);
    IF p_entity='product' THEN v_result:=v_result||jsonb_build_object('deleted_at',CASE WHEN (p_row->>'is_deleted')::boolean THEN true ELSE NULL END); END IF;
  END IF;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.erp_set_product_stock(text,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.erp_set_product_stock(text,text,bigint,text) TO authenticated;
-- CREATE OR REPLACE retains the existing catalogue helpers' exact privileges.
REVOKE ALL ON FUNCTION public.erp_product_stock_lock(),public.erp_product_stock_apply(),public.erp_product_stock_move(text,bigint,uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
