ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Superadmins can read audit log" ON public.audit_log;
CREATE POLICY "Superadmins can read audit log"
ON public.audit_log
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role = 'superadmin'
    )
);

GRANT SELECT ON public.audit_log TO authenticated;
