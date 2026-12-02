ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS name TEXT,
    ADD COLUMN IF NOT EXISTS email TEXT;

CREATE OR REPLACE FUNCTION public.handle_new_user()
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

CREATE OR REPLACE VIEW public.employee_active
WITH (security_invoker = true) AS
SELECT id, name, email, role, created_at
FROM public.users;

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
