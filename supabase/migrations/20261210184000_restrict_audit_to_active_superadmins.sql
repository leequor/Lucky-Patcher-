DROP POLICY IF EXISTS "Superadmins can read audit log" ON public.audit_log;
CREATE POLICY "Superadmins can read audit log"
ON public.audit_log FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role = 'superadmin'
          AND users.account_status = 'active'
          AND users.is_deleted = false
          AND (users.separation_date IS NULL OR users.separation_date > CURRENT_DATE)
    )
);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_log FROM anon, authenticated;
