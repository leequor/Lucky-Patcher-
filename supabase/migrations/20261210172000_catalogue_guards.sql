-- Additive hardening of the existing catalogue. Requires erp_has_right(text)
-- from the access migration; deliberately does not copy or replace business data.
BEGIN;

-- Keep the existing expanded vocabulary and accept source codes on import.
-- No term/unit values or keys are rewritten in this migration.
ALTER TABLE public.customer DROP CONSTRAINT IF EXISTS pay_ck;
ALTER TABLE public.customer DROP CONSTRAINT IF EXISTS customer_payterm_check;
ALTER TABLE public.customer ADD CONSTRAINT catalogue_customer_terms_check CHECK (
  payterm IS NULL OR payterm IN ('Net 15','Net 30','Net 45','COD','Prepaid','30D','45D')
) NOT VALID;
ALTER TABLE public.product DROP CONSTRAINT IF EXISTS unit_ck;
ALTER TABLE public.product DROP CONSTRAINT IF EXISTS product_unit_check;
ALTER TABLE public.product ADD CONSTRAINT catalogue_product_unit_check CHECK (
  unit IN ('each','piece','box','pack','set','pair','kg','g','liter','meter','roll','pc','ea','mtr','pkg','ltr','metre','litre')
) NOT VALID;
-- The HTML and existing API allow zero; source/fresh-schema checks required >0. Preserve
-- zero-price behavior and existing data, enforcing the supported bound on writes.
ALTER TABLE public.pricehist DROP CONSTRAINT IF EXISTS unitp_ck;
ALTER TABLE public.pricehist DROP CONSTRAINT IF EXISTS pricehist_unitprice_check;
ALTER TABLE public.pricehist ADD CONSTRAINT catalogue_price_amount_check CHECK (
  unitprice IS NOT NULL AND unitprice BETWEEN 0 AND 9999999999.99
) NOT VALID;

CREATE OR REPLACE FUNCTION public.erp_catalogue_term(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_value WHEN '30D' THEN 'Net 30' WHEN '45D' THEN 'Net 45' ELSE p_value END;
$$;
CREATE OR REPLACE FUNCTION public.erp_catalogue_unit(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE lower(p_value) WHEN 'pc' THEN 'piece' WHEN 'ea' THEN 'each' WHEN 'mtr' THEN 'meter'
    WHEN 'metre' THEN 'meter' WHEN 'pkg' THEN 'pack' WHEN 'ltr' THEN 'liter' WHEN 'litre' THEN 'liter' ELSE lower(p_value) END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_term(text),public.erp_catalogue_unit(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_catalogue_term(text),public.erp_catalogue_unit(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.erp_catalogue_can_manage_deleted(p_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(public.erp_has_right(p_code), false) AND EXISTS (
    SELECT 1 FROM public.users WHERE id = auth.uid() AND role IN ('admin', 'superadmin')
  );
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_can_manage_deleted(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_catalogue_can_manage_deleted(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.erp_catalogue_row_active(p_row jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT COALESCE((p_row->>'is_deleted')::boolean, false) = false
    AND NULLIF(p_row->>'deleted_at', '') IS NULL;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_row_active(jsonb) FROM PUBLIC, anon, authenticated;

-- Includes both legacy and modern sales and every declared FK child. Inactive
-- children do not block deletion; composite FKs are compared in full.
CREATE OR REPLACE FUNCTION public.erp_catalogue_has_children(p_table regclass, p_row jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_fk record; v_exists boolean;
BEGIN
  FOR v_fk IN
    SELECT ns.nspname AS schema_name, cl.relname AS table_name,
      string_agg(format('to_jsonb(ch)->>%L = $1->>%L', ca.attname, pa.attname), ' AND ' ORDER BY keys.ord) AS predicate
    FROM pg_catalog.pg_constraint fk
    JOIN pg_catalog.pg_class cl ON cl.oid = fk.conrelid
    JOIN pg_catalog.pg_namespace ns ON ns.oid = cl.relnamespace
    CROSS JOIN LATERAL unnest(fk.conkey, fk.confkey) WITH ORDINALITY AS keys(child_key, parent_key, ord)
    JOIN pg_catalog.pg_attribute ca ON ca.attrelid = fk.conrelid AND ca.attnum = keys.child_key
    JOIN pg_catalog.pg_attribute pa ON pa.attrelid = fk.confrelid AND pa.attnum = keys.parent_key
    WHERE fk.contype = 'f' AND fk.confrelid = p_table
    GROUP BY fk.oid, ns.nspname, cl.relname
  LOOP
    -- ponytail: JSON key comparison accommodates both schemas; add typed FK
    -- probes if profiling shows large catalogue deletion scans are a bottleneck.
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I ch WHERE %s AND public.erp_catalogue_row_active(to_jsonb(ch)))',
      v_fk.schema_name, v_fk.table_name, v_fk.predicate) INTO v_exists USING p_row;
    IF v_exists THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_has_children(regclass, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.erp_catalogue_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_before jsonb; v_after jsonb; v_right text; v_action text;
  v_active boolean; v_was_active boolean; v_stamp_type text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Use soft deletion for catalogue records.' USING ERRCODE = '42501';
  END IF;
  v_after := to_jsonb(NEW);
  v_active := public.erp_catalogue_row_active(v_after);
  IF TG_OP = 'INSERT' THEN
    v_action := 'CREATED'; v_right := TG_ARGV[0] || '.add';
    IF NOT v_active THEN RAISE EXCEPTION 'New records must be active.' USING ERRCODE = '23514'; END IF;
  ELSE
    v_before := to_jsonb(OLD);
    v_was_active := public.erp_catalogue_row_active(v_before);
    IF v_before->>TG_ARGV[1] IS DISTINCT FROM v_after->>TG_ARGV[1] THEN
      RAISE EXCEPTION 'Catalogue identities cannot be changed.' USING ERRCODE = '23514';
    END IF;
    IF v_was_active IS DISTINCT FROM v_active THEN
      IF (v_before - ARRAY['is_deleted','deleted_at','stamp']) IS DISTINCT FROM
         (v_after - ARRAY['is_deleted','deleted_at','stamp']) THEN
        RAISE EXCEPTION 'Change lifecycle state separately from record details.' USING ERRCODE = '23514';
      END IF;
      IF v_active THEN
        v_action := 'RESTORED';
        v_right := CASE WHEN TG_ARGV[0] = 'products.price' THEN 'products.price.edit' ELSE TG_ARGV[0] || '.restore' END;
        IF NOT public.erp_catalogue_can_manage_deleted(v_right) THEN
          RAISE EXCEPTION 'Only active administrators can restore catalogue records.' USING ERRCODE = '42501';
        END IF;
      ELSE
        v_action := 'DELETED'; v_right := TG_ARGV[0] || '.delete';
        IF TG_ARGV[0] <> 'products.price' AND public.erp_catalogue_has_children(TG_RELID, v_before) THEN
          RAISE EXCEPTION 'active_children: active related records still exist.' USING ERRCODE = '23503';
        END IF;
      END IF;
    ELSE
      IF NOT v_active THEN RAISE EXCEPTION 'Restore the deleted record before editing it.' USING ERRCODE = '23514'; END IF;
      v_action := 'EDITED'; v_right := TG_ARGV[0] || '.edit';
    END IF;
  END IF;
  IF NOT COALESCE(public.erp_has_right(v_right), false)
     OR NOT COALESCE(public.erp_has_right(CASE WHEN TG_ARGV[0] = 'products.price' THEN 'products.view' ELSE TG_ARGV[0] || '.view' END), false) THEN
    RAISE EXCEPTION 'The catalogue action is not permitted.' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND (v_before - 'stamp') = (v_after - 'stamp') THEN RETURN OLD; END IF;

  IF TG_ARGV[0] = 'customers' THEN
    IF length(btrim(COALESCE(v_after->>'custno', v_after->>'code', ''))) NOT BETWEEN 1 AND 10
       OR length(btrim(COALESCE(v_after->>'custname', v_after->>'name', ''))) NOT BETWEEN 1 AND 100
       OR length(COALESCE(v_after->>'address', '')) > 200 THEN
      RAISE EXCEPTION 'Invalid customer fields.' USING ERRCODE = '23514';
    END IF;
    IF COALESCE(v_after->>'payterm',v_after->>'pay_terms') IS NOT NULL
       AND public.erp_catalogue_term(COALESCE(v_after->>'payterm',v_after->>'pay_terms')) NOT IN ('Net 15','Net 30','Net 45','COD','Prepaid') THEN
      RAISE EXCEPTION 'Invalid customer payment terms.' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_ARGV[0] = 'products' THEN
    IF length(btrim(COALESCE(v_after->>'prodcode', v_after->>'code', ''))) NOT BETWEEN 1 AND 20
       OR length(btrim(COALESCE(v_after->>'description', ''))) NOT BETWEEN 1 AND 200
       OR public.erp_catalogue_unit(COALESCE(v_after->>'unit', '')) NOT IN ('each','piece','box','pack','set','pair','kg','g','liter','meter','roll') THEN
      RAISE EXCEPTION 'Invalid product fields.' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF COALESCE(v_after->>'unitprice', v_after->>'amount') IS NULL
       OR COALESCE(v_after->>'effdate', v_after->>'effective_date') IS NULL
       OR (COALESCE(v_after->>'unitprice', v_after->>'amount'))::numeric NOT BETWEEN 0 AND 9999999999.99
       OR round((COALESCE(v_after->>'unitprice', v_after->>'amount'))::numeric,2) <> (COALESCE(v_after->>'unitprice', v_after->>'amount'))::numeric
       OR NOT isfinite((COALESCE(v_after->>'effdate', v_after->>'effective_date'))::date)
       OR (COALESCE(v_after->>'effdate', v_after->>'effective_date'))::date NOT BETWEEN DATE '0001-01-01' AND DATE '9999-12-31' THEN
      RAISE EXCEPTION 'Invalid product price.' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Preserve either deployed stamp type: legacy text, or modern timestamp.
  SELECT typ.typname INTO v_stamp_type FROM pg_catalog.pg_attribute col
    JOIN pg_catalog.pg_type typ ON typ.oid = col.atttypid
    WHERE col.attrelid = TG_RELID AND col.attname = 'stamp' AND NOT col.attisdropped;
  IF v_stamp_type IS NOT NULL THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object('stamp',
      CASE WHEN v_stamp_type IN ('timestamp','timestamptz','date') THEN clock_timestamp()::text
      ELSE v_action || ' ' || auth.uid()::text || ' ' || to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') || ' UTC' END));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_guard() FROM PUBLIC, anon, authenticated;

-- This FK invariant is owned by the catalogue, including sale/salesdetail
-- children. Lock the parent so a concurrent deletion cannot pass its child test.
CREATE OR REPLACE FUNCTION public.erp_catalogue_parent_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_parent jsonb; v_predicate text;
BEGIN
  IF NOT public.erp_catalogue_row_active(to_jsonb(NEW)) THEN RETURN NEW; END IF;
  -- MATCH SIMPLE foreign keys allow a null optional relationship.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint fk
    CROSS JOIN LATERAL unnest(fk.conkey) AS keys(child_key)
    JOIN pg_catalog.pg_attribute ca ON ca.attrelid = fk.conrelid AND ca.attnum = keys.child_key
    WHERE fk.oid = TG_ARGV[0]::oid AND to_jsonb(NEW)->>ca.attname IS NULL
  ) THEN RETURN NEW; END IF;
  SELECT string_agg(format('to_jsonb(p)->>%L = $1->>%L', pa.attname, ca.attname), ' AND ' ORDER BY keys.ord)
    INTO v_predicate
    FROM pg_catalog.pg_constraint fk
    CROSS JOIN LATERAL unnest(fk.conkey, fk.confkey) WITH ORDINALITY keys(child_key, parent_key, ord)
    JOIN pg_catalog.pg_attribute ca ON ca.attrelid = fk.conrelid AND ca.attnum = keys.child_key
    JOIN pg_catalog.pg_attribute pa ON pa.attrelid = fk.confrelid AND pa.attnum = keys.parent_key
    WHERE fk.oid = TG_ARGV[0]::oid;
  IF v_predicate IS NULL THEN RAISE EXCEPTION 'Catalogue parent constraint is missing.' USING ERRCODE = '23503'; END IF;
  EXECUTE format('SELECT to_jsonb(p) FROM %I.%I p WHERE %s FOR UPDATE', TG_ARGV[1], TG_ARGV[2], v_predicate)
    INTO v_parent USING to_jsonb(NEW);
  IF v_parent IS NULL OR NOT public.erp_catalogue_row_active(v_parent) THEN
    RAISE EXCEPTION 'An active catalogue parent is required.' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_parent_guard() FROM PUBLIC, anon, authenticated;

-- Table names are not ownership: Patchwork also has public.customers. Only the
-- standalone, typed ERP shapes qualify for optional plural-table hardening.
CREATE OR REPLACE FUNCTION public.erp_catalogue_compatible(p_table text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_table regclass := to_regclass(format('public.%I',p_table)); v_names text[]; v_types text[];
BEGIN
  IF v_table IS NULL OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid=v_table AND relkind IN ('r','p')) THEN RETURN false; END IF;
  IF p_table IN ('customer','product','pricehist') THEN RETURN true; END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=v_table AND NOT attisdropped
    AND attname IN ('workspace_id','tenant_id')) THEN RETURN false; END IF;
  CASE p_table
    WHEN 'customers' THEN
      v_names:=ARRAY['id','code','name','address','pay_terms','deleted_at'];
      v_types:=ARRAY['uuid','string','string','string','string','timestamptz'];
    WHEN 'products' THEN
      v_names:=ARRAY['id','code','description','unit','deleted_at'];
      v_types:=ARRAY['uuid','string','string','string','timestamptz'];
    WHEN 'product_prices' THEN
      IF NOT public.erp_catalogue_compatible('products') THEN RETURN false; END IF;
      v_names:=ARRAY['id','product_id','amount','effective_date','created_at'];
      v_types:=ARRAY['uuid','uuid','numeric','date','timestamptz'];
      IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint fk
        JOIN pg_catalog.pg_attribute child ON child.attrelid=fk.conrelid AND child.attname='product_id'
        JOIN pg_catalog.pg_attribute parent ON parent.attrelid=fk.confrelid AND parent.attname='id'
        WHERE fk.contype='f' AND fk.conrelid=v_table AND fk.confrelid=to_regclass('public.products')
          AND fk.conkey=ARRAY[child.attnum] AND fk.confkey=ARRAY[parent.attnum]) THEN RETURN false; END IF;
    ELSE RETURN false;
  END CASE;
  RETURN NOT EXISTS (SELECT 1 FROM unnest(v_names,v_types) required(name,kind)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
      WHERE a.attrelid=v_table AND a.attname=required.name AND NOT a.attisdropped
        AND CASE required.kind WHEN 'string' THEN t.typcategory='S' ELSE t.typname=required.kind END))
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid=v_table AND NOT a.attisdropped
      AND ((a.attname='is_deleted' AND a.atttypid<>'boolean'::regtype)
        OR (a.attname='stamp' AND a.atttypid NOT IN ('text'::regtype,'varchar'::regtype,'timestamp'::regtype,'timestamptz'::regtype))));
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_compatible(text) FROM PUBLIC,anon,authenticated;

DO $$
DECLARE v_table text; v_right text; v_key text; v_fk record;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['customer','product','pricehist','customers','products','product_prices'] LOOP
    IF NOT public.erp_catalogue_compatible(v_table) THEN CONTINUE; END IF;
    v_right := CASE v_table WHEN 'customer' THEN 'customers' WHEN 'customers' THEN 'customers'
      WHEN 'product' THEN 'products' WHEN 'products' THEN 'products' ELSE 'products.price' END;
    v_key := CASE v_table WHEN 'customer' THEN 'custno' WHEN 'product' THEN 'prodcode'
      WHEN 'pricehist' THEN 'prodcode' ELSE 'id' END;
    EXECUTE format('DROP TRIGGER IF EXISTS zz_catalogue_guard ON public.%I', v_table);
    EXECUTE format('CREATE TRIGGER zz_catalogue_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.erp_catalogue_guard(%L,%L)', v_table, v_right, v_key);
  END LOOP;
  FOR v_fk IN
    SELECT fk.oid, ns.nspname, child.relname, pns.nspname parent_schema, parent.relname parent_table
    FROM pg_catalog.pg_constraint fk
    JOIN pg_catalog.pg_class parent ON parent.oid = fk.confrelid
    JOIN pg_catalog.pg_namespace pns ON pns.oid = parent.relnamespace
    JOIN pg_catalog.pg_class child ON child.oid = fk.conrelid
    JOIN pg_catalog.pg_namespace ns ON ns.oid = child.relnamespace
    WHERE fk.contype = 'f' AND pns.nspname = 'public'
      AND parent.relname IN ('customer','product','customers','products')
      AND public.erp_catalogue_compatible(parent.relname)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I.%I', 'zz_catalogue_parent_' || v_fk.oid, v_fk.nspname, v_fk.relname);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I.%I FOR EACH ROW EXECUTE FUNCTION public.erp_catalogue_parent_guard(%L,%L,%L)',
      'zz_catalogue_parent_' || v_fk.oid, v_fk.nspname, v_fk.relname, v_fk.oid::text, v_fk.parent_schema, v_fk.parent_table);
  END LOOP;
END;
$$;

-- Reject case/whitespace duplicates without rewriting existing identifiers.
CREATE UNIQUE INDEX IF NOT EXISTS customer_code_normalized_key ON public.customer (lower(btrim(custno)));
CREATE UNIQUE INDEX IF NOT EXISTS product_code_normalized_key ON public.product (lower(btrim(prodcode)));

-- Keep the existing singular-table audit contract and suppress false no-op
-- changes, even when a legacy stamp trigger is installed before this guard.
CREATE OR REPLACE FUNCTION public.audit_customer_product_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_before jsonb; v_after jsonb; v_row jsonb; v_action text; v_entity text; v_id text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'An authenticated actor is required.' USING ERRCODE = '42501'; END IF;
  IF TG_OP <> 'INSERT' THEN v_before := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_after := to_jsonb(NEW); END IF;
  IF TG_OP = 'UPDATE' AND (v_before - 'stamp') = (v_after - 'stamp') THEN RETURN NEW; END IF;
  v_row := COALESCE(v_after,v_before);
  v_entity := CASE WHEN TG_TABLE_NAME = 'pricehist' THEN 'product_price' ELSE TG_TABLE_NAME END;
  v_id := CASE TG_TABLE_NAME WHEN 'customer' THEN v_row->>'custno' WHEN 'product' THEN v_row->>'prodcode'
    ELSE (v_row->>'prodcode') || ':' || (v_row->>'effdate') END;
  v_action := lower(TG_OP);
  IF TG_OP = 'UPDATE' AND public.erp_catalogue_row_active(v_before) <> public.erp_catalogue_row_active(v_after) THEN
    v_action := CASE WHEN public.erp_catalogue_row_active(v_after) THEN 'restore' ELSE 'delete' END;
  END IF;
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details,created_at)
    VALUES(v_entity,v_id,v_action,auth.uid(),jsonb_build_object('before',v_before,'after',v_after),clock_timestamp());
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_customer_product_change() FROM PUBLIC,anon,authenticated;

COMMIT;
