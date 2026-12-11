ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS name TEXT,
    ADD COLUMN IF NOT EXISTS email TEXT,
    ADD COLUMN IF NOT EXISTS service_date DATE,
    ADD COLUMN IF NOT EXISTS separation_date DATE,
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.erp_handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.users (id, role, name, email)
    VALUES (
        NEW.id,
        'user',
        NULLIF(NEW.raw_user_meta_data ->> 'name', ''),
        NEW.email
    );

    RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF to_regclass('public.employee_active') IS NOT NULL
       AND to_regclass('public.employee_legacy_active') IS NULL THEN
        ALTER VIEW public.employee_active
        RENAME TO employee_legacy_active;
    END IF;
END;
$$;

CREATE OR REPLACE VIEW public.employee_active
WITH (security_invoker = true) AS
SELECT
    id,
    name,
    email,
    role,
    created_at,
    service_date,
    separation_date,
    is_deleted
FROM public.users
WHERE is_deleted = false;

GRANT SELECT ON public.employee_active TO authenticated;

CREATE POLICY "Employee viewers can read profiles"
ON public.users
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users AS viewer
        WHERE viewer.id = auth.uid()
          AND viewer.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.view'
    )
);

GRANT UPDATE (name, email, role, service_date, separation_date, is_deleted) ON public.users TO authenticated;

CREATE POLICY "Employee editors can update profiles"
ON public.users
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users AS viewer
        WHERE viewer.id = auth.uid()
          AND viewer.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.edit'
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.users AS viewer
        WHERE viewer.id = auth.uid()
          AND viewer.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.edit'
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_email_unique
ON public.users (lower(email))
WHERE email IS NOT NULL;

CREATE OR REPLACE FUNCTION public.soft_delete_employee(p_employee_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_employee public.users;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'An authenticated user is required.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid()
          AND role IN ('superadmin', 'admin')
    ) AND NOT EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_id = auth.uid()
          AND right_code = 'employees.delete'
    ) THEN
        RAISE EXCEPTION 'Employee delete right is required.'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.users
    SET is_deleted = true,
        separation_date = COALESCE(separation_date, CURRENT_DATE)
    WHERE id = p_employee_id
      AND is_deleted = false
    RETURNING * INTO v_employee;

    IF v_employee.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'not_found');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'employee',
        jsonb_build_object(
            'id', v_employee.id,
            'name', v_employee.name,
            'email', v_employee.email,
            'role', v_employee.role,
            'created_at', v_employee.created_at,
            'service_date', v_employee.service_date,
            'separation_date', v_employee.separation_date,
            'is_deleted', v_employee.is_deleted
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_employee(p_employee_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_employee public.users;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'An authenticated user is required.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid()
          AND role IN ('superadmin', 'admin')
    ) AND NOT EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_id = auth.uid()
          AND right_code = 'employees.restore'
    ) THEN
        RAISE EXCEPTION 'Employee restore right is required.'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.users
    SET is_deleted = false,
        separation_date = NULL
    WHERE id = p_employee_id
      AND is_deleted = true
    RETURNING * INTO v_employee;

    IF v_employee.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'not_found');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'employee',
        jsonb_build_object(
            'id', v_employee.id,
            'name', v_employee.name,
            'email', v_employee.email,
            'role', v_employee.role,
            'created_at', v_employee.created_at,
            'service_date', v_employee.service_date,
            'separation_date', v_employee.separation_date,
            'is_deleted', v_employee.is_deleted
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_employee(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.restore_employee(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_employee(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_employee(UUID) TO authenticated;
