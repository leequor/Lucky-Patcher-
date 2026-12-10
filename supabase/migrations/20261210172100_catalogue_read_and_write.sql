BEGIN;

-- The JSON projection is shared by listing and lifecycle RPCs. Ordinary users
-- never receive deletion/status/stamp fields, including mutation responses.
CREATE OR REPLACE FUNCTION public.erp_catalogue_record(p_entity text, p_row jsonb, p_metadata boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb; v_stamp text;
BEGIN
  CASE p_entity
    WHEN 'customer' THEN v_result := jsonb_build_object(
      'id', p_row->'custno', 'code', p_row->'custno', 'name', p_row->'custname',
      'address', p_row->'address', 'pay_terms', public.erp_catalogue_term(p_row->>'payterm'));
    WHEN 'product' THEN v_result := jsonb_build_object(
      'id', p_row->'prodcode', 'code', p_row->'prodcode', 'description', p_row->'description',
      'unit', public.erp_catalogue_unit(p_row->>'unit'), 'current_price', p_row->'current_price');
    WHEN 'price' THEN v_result := jsonb_build_object(
      'id', p_row->'effdate', 'effective_date', p_row->'effdate', 'amount', p_row->'unitprice');
    ELSE RAISE EXCEPTION 'Unknown catalogue entity.' USING ERRCODE = '22023';
  END CASE;
  IF p_metadata THEN
    SELECT (CASE action WHEN 'insert' THEN 'ADD' WHEN 'update' THEN 'EDIT' ELSE upper(action) END)
      || ' ' || actor_id::text || ' ' || to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS') || ' UTC'
      INTO v_stamp FROM public.audit_log
      WHERE entity_type = CASE WHEN p_entity = 'price' THEN 'product_price' ELSE p_entity END
        AND entity_id = CASE p_entity WHEN 'customer' THEN p_row->>'custno' WHEN 'product' THEN p_row->>'prodcode'
          ELSE (p_row->>'prodcode') || ':' || (p_row->>'effdate') END
      ORDER BY created_at DESC,id DESC LIMIT 1;
    v_result := v_result || jsonb_build_object('is_deleted', p_row->'is_deleted', 'stamp', COALESCE(v_stamp,p_row->>'stamp'),
      'status', CASE WHEN (p_row->>'is_deleted')::boolean THEN 'Deleted' ELSE 'Active' END);
    IF p_entity = 'product' THEN
      v_result := v_result || jsonb_build_object('deleted_at', CASE WHEN (p_row->>'is_deleted')::boolean THEN true ELSE NULL END);
    END IF;
  END IF;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_record(text,jsonb,boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.erp_catalogue_list(
  p_entity text, p_search text DEFAULT '', p_filter text DEFAULT '', p_status text DEFAULT 'active',
  p_page integer DEFAULT 1, p_page_size integer DEFAULT 20, p_parent text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_metadata boolean; v_records jsonb; v_total bigint; v_counts jsonb; v_offset bigint; v_pattern text;
BEGIN
  IF p_entity IS NULL OR p_entity NOT IN ('customer','product','price')
     OR p_status IS NULL OR p_status NOT IN ('active','deleted','all')
     OR p_page IS NULL OR p_page < 1 OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 50
     OR p_search IS NULL OR length(p_search) > 100 OR p_filter IS NULL OR length(p_filter) > 100 THEN
    RAISE EXCEPTION 'Invalid catalogue filters.' USING ERRCODE = '22023';
  END IF;
  IF NOT COALESCE(public.erp_has_right(CASE WHEN p_entity = 'customer' THEN 'customers.view' ELSE 'products.view' END), false)
     OR (p_entity = 'price' AND NOT COALESCE(public.erp_has_right('products.price.view'), false)) THEN
    RAISE EXCEPTION 'Catalogue view permission required.' USING ERRCODE = '42501';
  END IF;
  v_metadata := public.erp_catalogue_can_manage_deleted(CASE WHEN p_entity = 'customer' THEN 'customers.view' ELSE 'products.view' END);
  IF p_status <> 'active' AND NOT v_metadata THEN
    RAISE EXCEPTION 'Only active administrators can view deleted records.' USING ERRCODE = '42501';
  END IF;
  v_offset := (p_page::bigint - 1) * p_page_size;
  -- Literal substring search: neither PostgREST filter syntax nor LIKE wildcards
  -- in user input can broaden the query.
  v_pattern := '%' || replace(replace(replace(btrim(p_search), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';
  IF p_entity = 'customer' THEN
    WITH matching AS MATERIALIZED (
      SELECT c.* FROM public.customer c
      WHERE (v_metadata OR NOT c.is_deleted)
        AND (p_filter = '' OR lower(public.erp_catalogue_term(c.payterm)) = lower(public.erp_catalogue_term(p_filter)))
        AND (c.custno ILIKE v_pattern OR c.custname ILIKE v_pattern OR c.address ILIKE v_pattern)
    ), page AS (SELECT * FROM matching WHERE p_status = 'all' OR is_deleted = (p_status = 'deleted') ORDER BY custname, custno LIMIT p_page_size OFFSET v_offset)
    SELECT (SELECT count(*) FROM matching WHERE p_status = 'all' OR is_deleted = (p_status = 'deleted')),
      COALESCE(jsonb_agg(public.erp_catalogue_record('customer',to_jsonb(page),v_metadata) ORDER BY custname,custno), '[]'::jsonb),
      (SELECT jsonb_build_object('active',count(*) FILTER (WHERE NOT is_deleted)) || CASE WHEN v_metadata THEN
        jsonb_build_object('deleted',count(*) FILTER (WHERE is_deleted),'all',count(*)) ELSE '{}'::jsonb END FROM matching)
      INTO v_total,v_records,v_counts FROM page;
  ELSIF p_entity = 'product' THEN
    WITH matching AS MATERIALIZED (
      SELECT p.* FROM public.product p
      WHERE (v_metadata OR NOT p.is_deleted)
        AND (p_filter = '' OR public.erp_catalogue_unit(p.unit) = public.erp_catalogue_unit(p_filter))
        AND (p.prodcode ILIKE v_pattern OR p.description ILIKE v_pattern)
    ), page AS (SELECT * FROM matching WHERE p_status = 'all' OR is_deleted = (p_status = 'deleted') ORDER BY description,prodcode LIMIT p_page_size OFFSET v_offset)
    SELECT (SELECT count(*) FROM matching WHERE p_status = 'all' OR is_deleted = (p_status = 'deleted')), COALESCE(jsonb_agg(
      public.erp_catalogue_record('product', to_jsonb(page) || jsonb_build_object('current_price',
        (SELECT price.unitprice FROM public.get_product_price_as_of(page.prodcode::varchar,CURRENT_DATE) price)), v_metadata)
      ORDER BY description,prodcode), '[]'::jsonb),
      (SELECT jsonb_build_object('active',count(*) FILTER (WHERE NOT is_deleted)) || CASE WHEN v_metadata THEN
        jsonb_build_object('deleted',count(*) FILTER (WHERE is_deleted),'all',count(*)) ELSE '{}'::jsonb END FROM matching)
      INTO v_total,v_records,v_counts FROM page;
  ELSE
    IF p_parent IS NULL OR length(p_parent) NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'Choose a valid product.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.product WHERE prodcode = p_parent AND (NOT is_deleted OR v_metadata)) THEN
      RAISE EXCEPTION 'Product not found.' USING ERRCODE = 'P0002';
    END IF;
    WITH matching AS MATERIALIZED (SELECT * FROM public.pricehist WHERE prodcode = p_parent AND (v_metadata OR NOT is_deleted))
    SELECT count(*) FILTER (WHERE p_status = 'all' OR ph.is_deleted = (p_status = 'deleted')),
      COALESCE(jsonb_agg(public.erp_catalogue_record('price',to_jsonb(ph),v_metadata)
        || jsonb_build_object('scheduled',ph.effdate > CURRENT_DATE) ORDER BY effdate DESC)
        FILTER (WHERE p_status = 'all' OR ph.is_deleted = (p_status = 'deleted')), '[]'::jsonb),
      jsonb_build_object('active',count(*) FILTER (WHERE NOT is_deleted)) || CASE WHEN v_metadata THEN
        jsonb_build_object('deleted',count(*) FILTER (WHERE is_deleted),'all',count(*)) ELSE '{}'::jsonb END
      INTO v_total,v_records,v_counts FROM matching ph;
  END IF;
  RETURN jsonb_build_object('records',v_records,'total',v_total,'counts',v_counts);
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_list(text,text,text,text,integer,integer,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_catalogue_list(text,text,text,text,integer,integer,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.erp_catalogue_lifecycle(p_entity text, p_id text, p_restore boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_row jsonb; v_right text;
BEGIN
  IF p_entity IS NULL OR p_entity NOT IN ('customer','product') OR p_restore IS NULL THEN
    RAISE EXCEPTION 'Invalid lifecycle action.' USING ERRCODE = '22023';
  END IF;
  v_right := CASE WHEN p_entity = 'customer' THEN 'customers' ELSE 'products' END;
  IF NOT COALESCE(public.erp_has_right(v_right || CASE WHEN p_restore THEN '.restore' ELSE '.delete' END), false)
     OR NOT COALESCE(public.erp_has_right(v_right || '.view'), false)
     OR (p_restore AND NOT public.erp_catalogue_can_manage_deleted(v_right || '.restore')) THEN
    RAISE EXCEPTION 'Catalogue lifecycle permission required.' USING ERRCODE = '42501';
  END IF;
  IF p_entity = 'customer' THEN
    UPDATE public.customer SET is_deleted = NOT p_restore WHERE custno = p_id AND is_deleted = p_restore
      RETURNING to_jsonb(customer) INTO v_row;
  ELSE
    UPDATE public.product SET is_deleted = NOT p_restore WHERE prodcode = p_id AND is_deleted = p_restore
      RETURNING to_jsonb(product) INTO v_row;
  END IF;
  IF v_row IS NULL THEN RETURN jsonb_build_object('success',false,'code','not_found'); END IF;
  RETURN jsonb_build_object('success',true,p_entity,
    public.erp_catalogue_record(p_entity,v_row,public.erp_catalogue_can_manage_deleted(v_right || '.view')));
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_lifecycle(text,text,boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_customer(p_customer_id text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.erp_catalogue_lifecycle('customer',p_customer_id,false);
$$;
CREATE OR REPLACE FUNCTION public.restore_customer(p_customer_id text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.erp_catalogue_lifecycle('customer',p_customer_id,true);
$$;
CREATE OR REPLACE FUNCTION public.soft_delete_product(p_product_id text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.erp_catalogue_lifecycle('product',p_product_id,false);
$$;
CREATE OR REPLACE FUNCTION public.restore_product(p_product_id text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.erp_catalogue_lifecycle('product',p_product_id,true);
$$;
REVOKE ALL ON FUNCTION public.soft_delete_customer(text),public.restore_customer(text),public.soft_delete_product(text),public.restore_product(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_customer(text),public.restore_customer(text),public.soft_delete_product(text),public.restore_product(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.erp_catalogue_price_write(
  p_action text, p_prodcode text, p_price_id text DEFAULT NULL, p_amount text DEFAULT NULL, p_effective_date text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_date date; v_old_date date; v_row jsonb; v_right text;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('add','edit','delete','restore')
     OR p_prodcode IS NULL OR length(p_prodcode) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Invalid price operation.' USING ERRCODE = '23514';
  END IF;
  v_right := 'products.price.' || CASE WHEN p_action = 'restore' THEN 'edit' ELSE p_action END;
  IF NOT COALESCE(public.erp_has_right(v_right),false) OR NOT COALESCE(public.erp_has_right('products.view'),false)
     OR (p_action = 'restore' AND NOT public.erp_catalogue_can_manage_deleted(v_right)) THEN
    RAISE EXCEPTION 'Product price permission required.' USING ERRCODE = '42501';
  END IF;
  -- Text validation happens BEFORE numeric(12,2) can round the submitted amount.
  IF p_action IN ('add','edit') THEN
    IF p_amount IS NULL OR p_amount !~ '^\d{1,10}(\.\d{1,2})?$'
       OR p_effective_date IS NULL OR p_effective_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION 'Invalid amount or effective date.' USING ERRCODE = '23514';
    END IF;
    v_date := p_effective_date::date;
    IF v_date NOT BETWEEN DATE '0001-01-01' AND DATE '9999-12-31' THEN
      RAISE EXCEPTION 'Effective date is outside the supported range.' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF p_action <> 'add' THEN
    IF p_price_id IS NULL OR p_price_id !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION 'Invalid price identity.' USING ERRCODE = '23514';
    END IF;
    v_old_date := p_price_id::date;
  END IF;
  PERFORM 1 FROM public.product WHERE prodcode = p_prodcode AND NOT is_deleted FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'An active product is required.' USING ERRCODE = '23503'; END IF;
  -- The parent lock serializes all catalogue price writes for this product.
  -- The existing active-date unique index also protects direct SQL writes.
  IF p_action IN ('add','edit','restore') AND EXISTS (
    SELECT 1 FROM public.pricehist WHERE prodcode = p_prodcode AND NOT is_deleted
      AND effdate = CASE WHEN p_action = 'restore' THEN v_old_date ELSE v_date END
      AND (p_action <> 'edit' OR effdate <> v_old_date)
  ) THEN RAISE EXCEPTION 'An active price already exists on that effective date.' USING ERRCODE = '23505'; END IF;
  CASE p_action
    WHEN 'add' THEN
      INSERT INTO public.pricehist(prodcode,effdate,unitprice,is_deleted) VALUES(p_prodcode,v_date,p_amount::numeric,false)
        RETURNING to_jsonb(pricehist) INTO v_row;
    WHEN 'edit' THEN
      UPDATE public.pricehist SET unitprice = p_amount::numeric,effdate = v_date
        WHERE prodcode = p_prodcode AND effdate = v_old_date AND NOT is_deleted RETURNING to_jsonb(pricehist) INTO v_row;
    WHEN 'delete' THEN
      UPDATE public.pricehist SET is_deleted = true
        WHERE prodcode = p_prodcode AND effdate = v_old_date AND NOT is_deleted RETURNING to_jsonb(pricehist) INTO v_row;
    WHEN 'restore' THEN
      UPDATE public.pricehist SET is_deleted = false
        WHERE prodcode = p_prodcode AND effdate = v_old_date AND is_deleted RETURNING to_jsonb(pricehist) INTO v_row;
  END CASE;
  -- Do not expose the trigger's stamp or lifecycle metadata via mutation RPC.
  IF v_row IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('prodcode',v_row->'prodcode','unitprice',v_row->'unitprice','effdate',v_row->'effdate');
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_price_write(text,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_catalogue_price_write(text,text,text,text,text) TO authenticated;

-- A price is computed on every read, so a scheduled date activates without a
-- timer, write, or cron job. Keep the existing RPC signature used by sales.
CREATE OR REPLACE FUNCTION public.get_product_price_as_of(p_prodcode varchar,p_as_of_date date)
RETURNS TABLE(prodcode varchar,unitprice numeric,effdate date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT ph.prodcode::varchar,ph.unitprice,ph.effdate FROM public.pricehist ph
  JOIN public.product p ON p.prodcode = ph.prodcode AND NOT p.is_deleted
  WHERE ph.prodcode = p_prodcode AND NOT ph.is_deleted AND ph.effdate <= p_as_of_date
    AND p_as_of_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
    AND (public.erp_has_right('products.view') OR public.erp_has_right('products.price.view')
      OR public.erp_has_right('sales.view') OR public.erp_has_right('sales.add')
      OR public.erp_has_right('sales.detailView') OR public.erp_has_right('sales.detailAdd') OR public.erp_has_right('sales.detailEdit')
      OR (p_as_of_date = CURRENT_DATE AND public.erp_has_right('reports.view')
        AND public.erp_has_right('reports.productMaster')))
  ORDER BY ph.effdate DESC LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_product_price_as_of(varchar,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_product_price_as_of(varchar,date) TO authenticated;

CREATE OR REPLACE VIEW public.product_current_price WITH (security_invoker = false,security_barrier = true) AS
  SELECT DISTINCT ON (ph.prodcode) ph.prodcode,ph.unitprice,ph.effdate
  FROM public.pricehist ph JOIN public.product p ON p.prodcode = ph.prodcode AND NOT p.is_deleted
  WHERE NOT ph.is_deleted AND ph.effdate = (SELECT price.effdate FROM public.get_product_price_as_of(ph.prodcode::varchar,CURRENT_DATE) price)
    AND (public.erp_has_right('products.view') OR public.erp_has_right('products.price.view')
      OR public.erp_has_right('sales.view') OR public.erp_has_right('sales.add')
      OR public.erp_has_right('sales.detailView') OR public.erp_has_right('sales.detailAdd') OR public.erp_has_right('sales.detailEdit')
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.productMaster')))
  ORDER BY ph.prodcode,ph.effdate DESC;
REVOKE ALL ON public.product_current_price FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.product_current_price TO authenticated;

COMMIT;
