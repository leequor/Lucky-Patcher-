BEGIN;

-- Policies call this pure predicate as the authenticated invoker.
GRANT EXECUTE ON FUNCTION public.erp_catalogue_row_active(jsonb) TO authenticated;

-- Optional plural tables remain independent. Give price history a reversible
-- lifecycle rather than physically deleting dated financial history.
DO $$ BEGIN
  IF public.erp_catalogue_compatible('product_prices') THEN
    ALTER TABLE public.product_prices ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
    ALTER TABLE public.product_prices ADD COLUMN IF NOT EXISTS stamp timestamptz NOT NULL DEFAULT now();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.erp_catalogue_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_before jsonb; v_after jsonb; v_action text;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_before := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_after := to_jsonb(NEW); END IF;
  IF TG_OP = 'UPDATE' AND v_before = v_after THEN RETURN NEW; END IF;
  v_action := lower(TG_OP);
  IF TG_OP = 'UPDATE' AND public.erp_catalogue_row_active(v_before) <> public.erp_catalogue_row_active(v_after) THEN
    v_action := CASE WHEN public.erp_catalogue_row_active(v_after) THEN 'restore' ELSE 'delete' END;
  END IF;
  INSERT INTO public.audit_log(entity_type,entity_id,action,actor_id,details,created_at)
    VALUES(TG_TABLE_NAME,COALESCE(v_after->>'id',v_before->>'id'),v_action,auth.uid(),
      jsonb_build_object('before',v_before,'after',v_after),clock_timestamp());
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_audit() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.erp_catalogue_price_parent_active(p_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_active boolean;
BEGIN
  IF NOT public.erp_has_right('products.view') OR NOT public.erp_catalogue_compatible('products') THEN RETURN false; END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.products p WHERE id=$1 AND public.erp_catalogue_row_active(to_jsonb(p)))'
    INTO v_active USING p_id;
  RETURN v_active;
END;
$$;
REVOKE ALL ON FUNCTION public.erp_catalogue_price_parent_active(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_catalogue_price_parent_active(uuid) TO authenticated;

DO $$
DECLARE v_table text; v_policy record; v_prefix text; v_active text; v_cols text; v_view record;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['customer','product','pricehist','customers','products','product_prices'] LOOP
    IF NOT public.erp_catalogue_compatible(v_table) THEN CONTINUE; END IF;
    v_prefix := CASE WHEN v_table IN ('customer','customers') THEN 'customers'
      WHEN v_table IN ('product','products') THEN 'products' ELSE 'products.price' END;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = v_table AND column_name = 'is_deleted') THEN
      v_active := 'NOT is_deleted';
    ELSE
      v_active := 'true';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = v_table AND column_name = 'deleted_at') THEN
      v_active := v_active || ' AND deleted_at IS NULL';
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',v_table);
    -- Policies are permissive by default: retaining an old broad policy would
    -- silently bypass the new rights checks, so replace the set on owned tables.
    FOR v_policy IN SELECT policyname FROM pg_catalog.pg_policies WHERE schemaname = 'public' AND tablename = v_table LOOP
      EXECUTE format('DROP POLICY %I ON public.%I',v_policy.policyname,v_table);
    END LOOP;
    EXECUTE format('CREATE POLICY catalogue_read ON public.%I FOR SELECT TO authenticated USING ((public.erp_has_right(%L)%s) AND (%s OR public.erp_catalogue_can_manage_deleted(%L)))',
      v_table,v_prefix || '.view',
      CASE WHEN v_prefix <> 'products.price' THEN ' OR public.erp_has_right(''sales.view'') OR public.erp_has_right(''sales.add'')' ELSE '' END,
      v_active || CASE v_table
        WHEN 'pricehist' THEN ' AND EXISTS (SELECT 1 FROM public.product p WHERE p.prodcode = pricehist.prodcode AND NOT p.is_deleted)'
        WHEN 'product_prices' THEN ' AND public.erp_catalogue_price_parent_active(product_id)'
        ELSE '' END,v_prefix || '.view');
    EXECUTE format('CREATE POLICY catalogue_add ON public.%I FOR INSERT TO authenticated WITH CHECK (public.erp_has_right(%L) AND %s)',v_table,v_prefix || '.add',v_active);
    EXECUTE format('CREATE POLICY catalogue_edit ON public.%I FOR UPDATE TO authenticated USING (public.erp_has_right(%L)) WITH CHECK (public.erp_has_right(%L))',v_table,v_prefix || '.edit',v_prefix || '.edit');
    EXECUTE format('REVOKE ALL PRIVILEGES ON public.%I FROM PUBLIC,anon,authenticated',v_table);
    SELECT string_agg(quote_ident(attname),',') INTO v_cols FROM pg_catalog.pg_attribute
      WHERE attrelid = to_regclass('public.' || v_table) AND attnum > 0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON public.%I FROM PUBLIC,anon,authenticated',v_cols,v_table);
    IF v_table IN ('customers','products','product_prices') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS catalogue_audit ON public.%I',v_table);
      EXECUTE format('CREATE TRIGGER catalogue_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.erp_catalogue_audit()',v_table);
    END IF;
  END LOOP;

  -- Revoke old view-level grants that could expose status/stamp through an
  -- owner-executed view even after base-table column privileges were removed.
  FOR v_view IN
    SELECT DISTINCT views.oid,ns.nspname,views.relname FROM pg_catalog.pg_depend dep
    JOIN pg_catalog.pg_rewrite rule ON rule.oid = dep.objid
    JOIN pg_catalog.pg_class views ON views.oid = rule.ev_class AND views.relkind = 'v'
    JOIN pg_catalog.pg_namespace ns ON ns.oid = views.relnamespace
    WHERE dep.refobjid IN (SELECT oid FROM pg_catalog.pg_class WHERE relnamespace = 'public'::regnamespace
      AND relname IN ('customer','product','pricehist','customers','products','product_prices')
      AND public.erp_catalogue_compatible(relname))
  LOOP
    SELECT string_agg(quote_ident(attname),',') INTO v_cols FROM pg_catalog.pg_attribute
      WHERE attrelid = v_view.oid AND attnum > 0 AND NOT attisdropped
        AND attname IN ('is_deleted','stamp','status','deleted_at','current_price');
    IF v_cols IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON %I.%I FROM PUBLIC,anon,authenticated',v_view.nspname,v_view.relname);
      EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON %I.%I FROM PUBLIC,anon,authenticated',v_cols,v_view.nspname,v_view.relname);
    END IF;
  END LOOP;
END;
$$;

-- An older deployment may contain UUID/varchar overloads of lifecycle RPCs.
-- Keep only the text signatures used by this app callable via PostgREST.
DO $$ DECLARE v_function regprocedure;
BEGIN
  FOR v_function IN SELECT p.oid::regprocedure FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace ns ON ns.oid = p.pronamespace
    WHERE ns.nspname = 'public' AND p.proname IN ('soft_delete_customer','restore_customer','soft_delete_product','restore_product')
  LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',v_function); END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.soft_delete_customer(text),public.restore_customer(text),public.soft_delete_product(text),public.restore_product(text) TO authenticated;

-- All base writes whitelist business fields. State changes and exact-decimal
-- price writes are only available through the gated RPCs above.
GRANT SELECT(custno,custname,address,payterm),INSERT(custno,custname,address,payterm),UPDATE(custname,address,payterm) ON public.customer TO authenticated;
GRANT SELECT(prodcode,description,unit),INSERT(prodcode,description,unit),UPDATE(description,unit) ON public.product TO authenticated;
GRANT SELECT(prodcode,effdate,unitprice) ON public.pricehist TO authenticated;

-- Preserve downstream option/report readers with safe views that enforce access
-- themselves. Metadata columns retain their deployed shape, with no read grant.
CREATE OR REPLACE VIEW public.customer_active WITH (security_invoker = false,security_barrier = true) AS
  SELECT custno,custname,address,payterm,is_deleted,stamp FROM public.customer
  WHERE NOT is_deleted AND (public.erp_has_right('customers.view') OR public.erp_has_right('sales.view') OR public.erp_has_right('sales.add'));
CREATE OR REPLACE VIEW public.product_active WITH (security_invoker = false,security_barrier = true) AS
  SELECT prodcode,description,unit,is_deleted,stamp FROM public.product
  WHERE NOT is_deleted AND (public.erp_has_right('products.view') OR public.erp_has_right('sales.view') OR public.erp_has_right('sales.add'));
REVOKE ALL ON public.customer_active,public.product_active FROM PUBLIC,anon,authenticated;
GRANT SELECT(custno,custname,address,payterm) ON public.customer_active TO authenticated;
GRANT SELECT(prodcode,description,unit) ON public.product_active TO authenticated;
DO $$ DECLARE v_columns text;
BEGIN
  IF to_regclass('public.pricehist_active') IS NOT NULL THEN
    REVOKE ALL ON public.pricehist_active FROM PUBLIC,anon,authenticated;
    SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO v_columns FROM pg_catalog.pg_attribute
      WHERE attrelid = 'public.pricehist_active'::regclass AND attnum > 0 AND NOT attisdropped;
    EXECUTE format('CREATE OR REPLACE VIEW public.pricehist_active WITH (security_invoker = false,security_barrier = true) AS
      SELECT %s FROM public.pricehist WHERE NOT is_deleted AND public.erp_has_right(''products.price.view'')
      AND EXISTS (SELECT 1 FROM public.product p WHERE p.prodcode = pricehist.prodcode AND NOT p.is_deleted)',v_columns);
    GRANT SELECT(prodcode,effdate,unitprice) ON public.pricehist_active TO authenticated;
  END IF;
END $$;

-- Keep any existing plural data usable via an explicitly dated read projection;
-- the old products.current_price snapshot is not an authority and is not granted.
DO $$ BEGIN
  IF public.erp_catalogue_compatible('products') AND public.erp_catalogue_compatible('product_prices') THEN
    DROP TRIGGER IF EXISTS product_prices_write_audit ON public.product_prices;
    GRANT SELECT(id,code,description,unit),INSERT(code,description,unit),UPDATE(description,unit) ON public.products TO authenticated;
    GRANT SELECT(id,product_id,amount,effective_date,created_at) ON public.product_prices TO authenticated;
    EXECUTE $view$
      CREATE OR REPLACE VIEW public.products_effective WITH (security_invoker = false,security_barrier = true) AS
      SELECT p.id,p.code,p.description,p.unit,
        (SELECT ph.amount FROM public.product_prices ph WHERE ph.product_id = p.id AND NOT ph.is_deleted
          AND ph.effective_date <= CURRENT_DATE ORDER BY ph.effective_date DESC LIMIT 1) AS current_price
      FROM public.products p WHERE public.erp_catalogue_row_active(to_jsonb(p)) AND public.erp_has_right('products.view')
    $view$;
    REVOKE ALL ON public.products_effective FROM PUBLIC,anon,authenticated;
    GRANT SELECT ON public.products_effective TO authenticated;
    -- Cached writes are no longer needed and would require product edit rights
    -- for a caller who only has a price-edit right. Historical rows are retained.
    DROP TRIGGER IF EXISTS product_prices_sync_current_price ON public.product_prices;
  END IF;
  IF public.erp_catalogue_compatible('customers') THEN
    GRANT SELECT(id,code,name,address,pay_terms),INSERT(code,name,address,pay_terms),UPDATE(name,address,pay_terms) ON public.customers TO authenticated;
  END IF;
END $$;

-- The old unscoped cache-refresh function is not a public API.
REVOKE ALL ON FUNCTION public.refresh_product_current_price(uuid) FROM PUBLIC,anon,authenticated;

COMMIT;
