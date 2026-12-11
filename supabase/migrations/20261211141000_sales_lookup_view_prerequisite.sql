-- Sales actions do not open a module whose view right is absent. Existing
-- sales.view readers and independent catalogue/report readers keep their scope.
BEGIN;

DO $$ DECLARE v_table text; v_prefix text; v_active text; BEGIN
  FOREACH v_table IN ARRAY ARRAY['customer','product','customers','products'] LOOP
    IF NOT public.erp_catalogue_compatible(v_table) THEN CONTINUE; END IF;
    v_prefix := CASE WHEN v_table IN ('customer','customers') THEN 'customers' ELSE 'products' END;
    v_active := CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name=v_table AND column_name='is_deleted') THEN 'NOT is_deleted' ELSE 'true' END;
    IF EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name=v_table AND column_name='deleted_at') THEN
      v_active := v_active || ' AND deleted_at IS NULL';
    END IF;
    EXECUTE format('ALTER POLICY catalogue_read ON public.%I USING
      ((public.erp_has_right(%L) OR public.erp_has_right(''sales.view''))
       AND (%s OR public.erp_catalogue_can_manage_deleted(%L)))',
      v_table,v_prefix||'.view',v_active,v_prefix||'.view');
  END LOOP;
END $$;

CREATE OR REPLACE VIEW public.customer_active WITH (security_invoker=false,security_barrier=true) AS
  SELECT custno,custname,address,payterm,is_deleted,stamp FROM public.customer
  WHERE NOT is_deleted AND (public.erp_has_right('customers.view') OR public.erp_has_right('sales.view'));
CREATE OR REPLACE VIEW public.product_active WITH (security_invoker=false,security_barrier=true) AS
  SELECT prodcode,description,unit,is_deleted,stamp FROM public.product
  WHERE NOT is_deleted AND (public.erp_has_right('products.view') OR public.erp_has_right('sales.view'));

CREATE OR REPLACE FUNCTION public.get_product_price_as_of(p_prodcode varchar,p_as_of_date date)
RETURNS TABLE(prodcode varchar,unitprice numeric,effdate date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT ph.prodcode::varchar,ph.unitprice,ph.effdate FROM public.pricehist ph
  JOIN public.product p ON p.prodcode=ph.prodcode AND NOT p.is_deleted
  WHERE ph.prodcode=p_prodcode AND NOT ph.is_deleted AND ph.effdate<=p_as_of_date
    AND p_as_of_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
    AND (public.erp_has_right('products.view') OR public.erp_has_right('products.price.view')
      OR public.erp_has_right('sales.view')
      OR (p_as_of_date=CURRENT_DATE AND public.erp_has_right('reports.view')
        AND public.erp_has_right('reports.productMaster')))
  ORDER BY ph.effdate DESC LIMIT 1;
$$;

CREATE OR REPLACE VIEW public.product_current_price WITH (security_invoker=false,security_barrier=true) AS
  SELECT DISTINCT ON (ph.prodcode) ph.prodcode,ph.unitprice,ph.effdate
  FROM public.pricehist ph JOIN public.product p ON p.prodcode=ph.prodcode AND NOT p.is_deleted
  WHERE NOT ph.is_deleted AND ph.effdate=(SELECT price.effdate FROM public.get_product_price_as_of(ph.prodcode::varchar,CURRENT_DATE) price)
    AND (public.erp_has_right('products.view') OR public.erp_has_right('products.price.view')
      OR public.erp_has_right('sales.view')
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.productMaster')))
  ORDER BY ph.prodcode,ph.effdate DESC;

-- Sales employee selectors obey the same module prerequisite. HR and explicitly
-- authorized employee-report projections retain their separate access paths.
CREATE OR REPLACE VIEW public.erp_employee_active WITH (security_barrier=true) AS
  SELECT empno::text AS id,empno,concat_ws(' ',firstname,lastname) AS name,hiredate,sepdate,
    hiredate AS service_date,sepdate AS separation_date
  FROM public.employee WHERE NOT is_deleted AND hiredate<=CURRENT_DATE AND (sepdate IS NULL OR sepdate>CURRENT_DATE)
    AND (public.erp_has_right('employees.view') OR public.erp_has_right('sales.view')
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.activeEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.allEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.empJobHistory')));
CREATE OR REPLACE FUNCTION public.erp_employee_current_assignment(p_employee_id text)
RETURNS TABLE(jobcode text,jobtitle text,deptcode text,deptname text,effective_date date,action text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT h.jobcode::text,j.jobtitle::text,h.deptcode::text,d.deptname::text,h.effdate,h.action
  FROM public.employee e
  LEFT JOIN LATERAL (SELECT * FROM public.jobhistory WHERE empno=e.empno AND NOT is_deleted AND effdate<=CURRENT_DATE ORDER BY effdate DESC LIMIT 1) h ON true
  LEFT JOIN public.job j ON j.jobcode=h.jobcode AND NOT j.is_deleted
  LEFT JOIN public.department d ON d.deptcode=h.deptcode AND NOT d.is_deleted
  WHERE (public.erp_has_right('employees.view') OR public.erp_has_right('sales.view')
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.activeEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.allEmployees'))
      OR (public.erp_has_right('reports.view') AND public.erp_has_right('reports.empJobHistory')))
    AND e.empno=public.hr_employee_number(p_employee_id)
    AND NOT e.is_deleted AND e.hiredate<=CURRENT_DATE AND (e.sepdate IS NULL OR e.sepdate>CURRENT_DATE)
    AND h.id IS NOT NULL;
$$;

-- CREATE OR REPLACE retains each existing signature, view shape and grant.
COMMIT;
