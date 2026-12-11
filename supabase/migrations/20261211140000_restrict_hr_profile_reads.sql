-- Account metadata stays behind self/account-management access, including
-- PostgREST queries through the security-invoker account and legacy HR views.
-- Employee readers use the separate employee-master projections and HR RPCs.
BEGIN;

ALTER POLICY erp_read_profiles ON public.users USING (
  id = auth.uid() OR
  (public.erp_has_right('users.manage') AND (role <> 'superadmin' OR public.erp_has_right('audit.view')))
);

COMMIT;
