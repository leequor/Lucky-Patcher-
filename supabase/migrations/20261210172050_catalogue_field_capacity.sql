-- Expand legacy limits to the existing application contract. Preserve all data
-- and keys; fail transactionally on an unknown dependent view rather than CASCADE.
BEGIN;
DO $$
DECLARE v_views jsonb; v_view jsonb; v_column record; v_needs_expansion boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns c JOIN (VALUES
      ('customer','custno',10),('customer','custname',100),('customer','address',200),
      ('product','prodcode',20),('product','description',200),('pricehist','prodcode',20)
    ) limits(table_name,column_name,capacity) USING(table_name,column_name)
    WHERE c.table_schema = 'public' AND c.character_maximum_length < limits.capacity
  ) OR EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pricehist'
      AND column_name = 'unitprice' AND numeric_precision < 12 AND numeric_scale = 2
  ) INTO v_needs_expansion;
  IF NOT v_needs_expansion THEN RETURN; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('name',cl.relname,'definition',pg_get_viewdef(cl.oid,true),
    'options',array_to_string(cl.reloptions,',')) ORDER BY CASE WHEN cl.relname = 'product_current_price' THEN 1 ELSE 0 END), '[]'::jsonb)
    INTO v_views FROM pg_catalog.pg_class cl JOIN pg_catalog.pg_namespace ns ON ns.oid = cl.relnamespace
    WHERE ns.nspname = 'public' AND cl.relkind = 'v'
      AND cl.relname IN ('customer_active','product_active','pricehist_active','product_current_price');
  -- Current-price depends on price history. No DROP CASCADE and no lost rows.
  FOR v_view IN SELECT value FROM jsonb_array_elements(v_views) ORDER BY value->>'name' = 'product_current_price' DESC LOOP
    EXECUTE format('DROP VIEW public.%I',v_view->>'name');
  END LOOP;
  FOR v_column IN
    SELECT c.table_name,c.column_name,limits.capacity FROM information_schema.columns c JOIN (VALUES
      ('customer','custno',10),('customer','custname',100),('customer','address',200),
      ('product','prodcode',20),('product','description',200),('pricehist','prodcode',20)
    ) limits(table_name,column_name,capacity) USING(table_name,column_name)
    WHERE c.table_schema = 'public' AND c.character_maximum_length < limits.capacity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I TYPE varchar(%s)',v_column.table_name,v_column.column_name,v_column.capacity);
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pricehist'
    AND column_name = 'unitprice' AND numeric_precision < 12 AND numeric_scale = 2) THEN
    ALTER TABLE public.pricehist ALTER COLUMN unitprice TYPE numeric(12,2);
  END IF;
  FOR v_view IN SELECT value FROM jsonb_array_elements(v_views) WITH ORDINALITY AS saved(value,ord) ORDER BY ord LOOP
    EXECUTE format('CREATE VIEW public.%I %s AS %s',v_view->>'name',
      CASE WHEN COALESCE(v_view->>'options','') = '' THEN '' ELSE 'WITH (' || (v_view->>'options') || ')' END,v_view->>'definition');
  END LOOP;
END;
$$;
COMMIT;
