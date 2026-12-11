-- Identity/access catalogue and account gate. Existing accounts keep their state;
-- only future self-registrations default to pending. No Auth passwords are copied.
BEGIN;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS account_status text;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS access_version bigint NOT NULL DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS password_setup_required boolean NOT NULL DEFAULT false;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS password_setup_completed_at timestamptz;
UPDATE public.users AS u SET account_status = CASE
  WHEN u.is_deleted THEN 'deleted'
  WHEN u.separation_date <= CURRENT_DATE THEN 'separated'
  WHEN lower(COALESCE(to_jsonb(u)->>'blocked','false')) IN ('true','1')
    OR lower(COALESCE(to_jsonb(u)->>'is_blocked','false')) IN ('true','1') THEN 'blocked'
  WHEN lower(COALESCE(to_jsonb(u)->>'status', 'active')) IN ('blocked','inactive') THEN 'blocked'
  WHEN lower(to_jsonb(u)->>'status') IN ('pending','disapproved','deleted','separated') THEN lower(to_jsonb(u)->>'status')
  WHEN lower(COALESCE(to_jsonb(u)->>'status', 'active')) = 'active' THEN 'active'
  ELSE 'blocked'
END WHERE account_status IS NULL;
ALTER TABLE public.users ALTER COLUMN account_status SET DEFAULT 'pending';
ALTER TABLE public.users ALTER COLUMN account_status SET NOT NULL;
UPDATE public.users SET approved_at = created_at, password_setup_completed_at = created_at
  WHERE account_status IN ('active','blocked','separated','deleted') AND approved_at IS NULL;
ALTER TABLE public.users ALTER COLUMN password_setup_required SET DEFAULT true;
ALTER TABLE public.users ADD CONSTRAINT users_account_status_check
  CHECK (account_status IN ('pending','active','blocked','disapproved','deleted','separated'));
ALTER TABLE public.users ADD CONSTRAINT users_access_version_check CHECK (access_version >= 0);

CREATE TABLE public.erp_rights (
  code text PRIMARY KEY,
  module_code text NOT NULL CHECK (module_code IN ('customers','products','hr','sales','reports')),
  description text NOT NULL,
  is_module boolean NOT NULL DEFAULT false
);
INSERT INTO public.erp_rights (code,module_code,description,is_module) VALUES
  ('customers.view','customers','View Customers',true),
  ('customers.add','customers','Add Customer',false), ('customers.edit','customers','Edit Customer',false), ('customers.delete','customers','Delete Customer',false),
  ('products.view','products','View Products',true),
  ('products.add','products','Add Product',false), ('products.edit','products','Edit Product',false), ('products.delete','products','Delete Product',false),
  ('products.priceAdd','products','Add Price',false), ('products.priceEdit','products','Edit Price',false), ('products.priceDelete','products','Delete Price',false),
  ('hr.view','hr','View Human Resources',true),
  ('hr.jobAdd','hr','Add Job',false), ('hr.jobEdit','hr','Edit Job',false), ('hr.jobDelete','hr','Delete Job',false),
  ('hr.deptAdd','hr','Add Department',false), ('hr.deptEdit','hr','Edit Department',false), ('hr.deptDelete','hr','Delete Department',false),
  ('hr.empAdd','hr','Add Employee',false), ('hr.empEdit','hr','Edit Employee',false), ('hr.empDelete','hr','Delete Employee',false),
  ('hr.jhView','hr','View Job History',false), ('hr.jhAdd','hr','Add Job History',false), ('hr.jhEdit','hr','Edit Job History',false), ('hr.jhDelete','hr','Delete Job History',false),
  ('sales.view','sales','View Sales',true),
  ('sales.add','sales','Add Sale',false), ('sales.edit','sales','Edit Sale',false), ('sales.delete','sales','Delete Sale',false),
  ('sales.detailView','sales','View Sale Details',false), ('sales.detailAdd','sales','Add Sale Detail',false), ('sales.detailEdit','sales','Edit Sale Detail',false), ('sales.detailDelete','sales','Delete Sale Detail',false),
  ('reports.view','reports','View Reports',true),
  ('reports.topCustomers','reports','Top Customers',false), ('reports.productMaster','reports','Product Master List',false), ('reports.topProducts','reports','Top Products',false),
  ('reports.activeEmployees','reports','Active Employees',false), ('reports.allEmployees','reports','All Employees',false), ('reports.empJobHistory','reports','Employee Job History',false), ('reports.topSales','reports','Top Sales',false);

CREATE TABLE public.erp_right_aliases (alias text PRIMARY KEY, code text NOT NULL REFERENCES public.erp_rights(code));
INSERT INTO public.erp_right_aliases (alias,code) VALUES
  ('products.price.view','products.view'), ('products.price.add','products.priceAdd'), ('products.price.edit','products.priceEdit'), ('products.price.delete','products.priceDelete'),
  ('departments.view','hr.view'), ('jobs.view','hr.view'), ('employees.view','hr.view'),
  ('jobs.add','hr.jobAdd'), ('jobs.edit','hr.jobEdit'), ('jobs.delete','hr.jobDelete'),
  ('departments.add','hr.deptAdd'), ('departments.edit','hr.deptEdit'), ('departments.delete','hr.deptDelete'),
  ('employees.add','hr.empAdd'), ('employees.edit','hr.empEdit'), ('employees.delete','hr.empDelete'),
  ('employees.history.view','hr.jhView'), ('employees.history.add','hr.jhAdd'), ('employees.history.edit','hr.jhEdit'), ('employees.history.delete','hr.jhDelete'),
  ('sales.details.view','sales.detailView'), ('sales.details.add','sales.detailAdd'), ('sales.details.edit','sales.detailEdit'), ('sales.details.delete','sales.detailDelete'),
  ('sales.detail.view','sales.detailView'), ('sales.detail.add','sales.detailAdd'), ('sales.detail.edit','sales.detailEdit'), ('sales.detail.delete','sales.detailDelete'),
  ('reports.top-customers','reports.topCustomers'), ('reports.products','reports.productMaster'), ('reports.top-products','reports.topProducts'),
  ('reports.employees-active','reports.activeEmployees'), ('reports.employees-all','reports.allEmployees'), ('reports.employee-history','reports.empJobHistory'), ('reports.top-sales','reports.topSales');

CREATE TABLE public.user_modules (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  module_code text NOT NULL CHECK (module_code IN ('customers','products','hr','sales','reports')),
  enabled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id,module_code)
);
ALTER TABLE public.user_rights ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_rights ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE public.user_rights ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE public.user_password_setup (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  password_changed_at timestamptz, used_at timestamptz, used_by uuid REFERENCES auth.users(id)
);
CREATE TABLE public.user_email_changes (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  email text NOT NULL, actor_id uuid NOT NULL REFERENCES auth.users(id),
  expected_version bigint NOT NULL, expires_at timestamptz NOT NULL
);
ALTER TABLE public.user_password_setup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_email_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_password_setup,public.user_email_changes FROM PUBLIC,anon,authenticated;
-- Derive legacy module access from existing grants without inventing new rights.
INSERT INTO public.user_modules (user_id,module_code,enabled)
SELECT u.id, m.module_code, EXISTS (
  SELECT 1 FROM public.user_rights ur
  LEFT JOIN public.erp_right_aliases a ON a.alias = ur.right_code
  JOIN public.erp_rights r ON r.code = COALESCE(a.code,ur.right_code)
  WHERE ur.user_id = u.id AND NOT ur.is_deleted AND r.module_code = m.module_code
) FROM public.users u CROSS JOIN (VALUES ('customers'),('products'),('hr'),('sales'),('reports')) m(module_code);

CREATE OR REPLACE FUNCTION public.erp_canonical_right(p_code text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT code FROM public.erp_right_aliases WHERE alias = p_code),p_code);
$$;

CREATE OR REPLACE FUNCTION public.erp_has_right(p_code text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor public.users;
  v_code text;
  v_module text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  SELECT * INTO v_actor FROM public.users WHERE id = auth.uid();
  IF NOT FOUND OR v_actor.account_status <> 'active' OR v_actor.password_setup_required OR v_actor.is_deleted
     OR v_actor.separation_date <= CURRENT_DATE THEN RETURN false; END IF;
  IF p_code IN ('users.manage','users.view') THEN RETURN v_actor.role IN ('superadmin','admin'); END IF;
  IF p_code = 'audit.view' THEN RETURN v_actor.role = 'superadmin'; END IF;
  IF p_code IN ('customers.restore','products.restore','departments.restore','jobs.restore','employees.restore','sales.restore') THEN
    RETURN v_actor.role IN ('superadmin','admin');
  END IF;
  v_code := public.erp_canonical_right(p_code);
  SELECT module_code INTO v_module FROM public.erp_rights WHERE code = v_code;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_actor.role IN ('superadmin','admin') THEN RETURN true; END IF;
  IF v_actor.role <> 'user' THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.user_modules WHERE user_id = v_actor.id AND module_code = v_module AND enabled)
     AND EXISTS (SELECT 1 FROM public.user_rights WHERE user_id = v_actor.id AND NOT is_deleted AND public.erp_canonical_right(right_code) = v_code);
END;
$$;

-- Convenience alias for callers using the short name; semantics are identical.
CREATE OR REPLACE FUNCTION public.has_right(p_code text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public.erp_has_right(p_code); $$;

CREATE OR REPLACE FUNCTION public.erp_handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.users (id,role,name,email,account_status,password_setup_required)
  VALUES (NEW.id,'user',NULLIF(left(btrim(COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'name'),''),
    concat_ws(' ',NULLIF(btrim(NEW.raw_user_meta_data->>'first_name'),''),NULLIF(btrim(NEW.raw_user_meta_data->>'last_name'),'')))),100),''),NEW.email,'pending',true);
  INSERT INTO public.user_modules (user_id,module_code)
    SELECT NEW.id, m FROM unnest(ARRAY['customers','products','hr','sales','reports']) m;
  RETURN NEW;
END;
$$;

-- Remove permissive/recursive profile policies. HR may read employee fields;
-- administrators never see other superadmin profiles through the HR path.
DO $$ DECLARE p record; BEGIN
  FOR p IN SELECT tablename,policyname FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('users','user_rights','user_modules','erp_rights','erp_right_aliases') LOOP
    EXECUTE format('DROP POLICY %I ON public.%I',p.policyname,p.tablename);
  END LOOP;
END $$;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_rights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_rights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_right_aliases ENABLE ROW LEVEL SECURITY;
CREATE POLICY erp_read_profiles ON public.users FOR SELECT TO authenticated USING (
  id = auth.uid() OR
  (public.erp_has_right('users.manage') AND (role <> 'superadmin' OR public.erp_has_right('audit.view'))) OR
  (public.erp_has_right('employees.view') AND NOT is_deleted AND account_status IN ('active','separated') AND role <> 'superadmin')
);
-- Account fields have no direct authenticated UPDATE policy or grant. Employee
-- master edits use the HR RPCs; account edits use erp_update_user instead.
CREATE POLICY erp_read_own_rights ON public.user_rights FOR SELECT TO authenticated USING (
  user_id = auth.uid() OR (public.erp_has_right('users.manage') AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id))
);
CREATE POLICY erp_read_own_modules ON public.user_modules FOR SELECT TO authenticated USING (
  user_id = auth.uid() OR (public.erp_has_right('users.manage') AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id))
);
CREATE POLICY erp_read_right_catalogue ON public.erp_rights FOR SELECT TO authenticated USING (public.erp_has_right('users.manage'));
CREATE POLICY erp_read_right_aliases ON public.erp_right_aliases FOR SELECT TO authenticated USING (public.erp_has_right('users.manage'));

REVOKE ALL ON public.users,public.user_rights,public.user_modules,public.erp_rights,public.erp_right_aliases FROM PUBLIC,anon,authenticated;
-- Removing a table privilege does not revoke pre-existing column privileges.
REVOKE UPDATE (role,name,email,service_date,separation_date,is_deleted,empno) ON public.users FROM authenticated;
GRANT SELECT (id,name,email,role,created_at,service_date,separation_date,is_deleted,empno,account_status,access_version,approved_at,password_setup_required) ON public.users TO authenticated;
GRANT SELECT ON public.user_rights,public.user_modules,public.erp_rights,public.erp_right_aliases TO authenticated;
CREATE VIEW public.erp_user_accounts WITH (security_invoker = true) AS
SELECT id,name,email,role,created_at,is_deleted,separation_date,access_version,approved_at,password_setup_required,empno,
  CASE WHEN is_deleted THEN 'deleted' WHEN separation_date <= CURRENT_DATE THEN 'separated' ELSE account_status END AS account_status
FROM public.users;
GRANT SELECT ON public.erp_user_accounts TO authenticated;
REVOKE ALL ON FUNCTION public.erp_canonical_right(text), public.erp_has_right(text), public.has_right(text), public.erp_handle_new_user() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.erp_has_right(text),public.has_right(text) TO authenticated;

COMMIT;
