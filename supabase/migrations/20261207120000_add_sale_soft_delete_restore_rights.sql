DROP POLICY IF EXISTS "Sales editors can update sales" ON public.sale;
CREATE POLICY "Sales editors and lifecycle users can update sales"
ON public.sale
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code IN ('sales.add', 'sales.delete', 'sales.restore')
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code IN ('sales.add', 'sales.delete', 'sales.restore')
    )
);

DROP POLICY IF EXISTS "Sale detail editors can update details" ON public.sale_detail;
CREATE POLICY "Sale detail editors and lifecycle users can update details"
ON public.sale_detail
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code IN ('sales.add', 'sales.delete', 'sales.restore')
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code IN ('sales.add', 'sales.delete', 'sales.restore')
    )
);
