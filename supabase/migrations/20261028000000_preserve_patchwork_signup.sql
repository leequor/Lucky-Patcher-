-- ERP signup objects use separate names from their initial creation. Leave the
-- existing Patchwork function and Auth trigger untouched, including their OIDs.
-- Creating an additional trigger needs TRIGGER privilege, not Auth ownership.
DO $$
BEGIN
  IF to_regprocedure('public.erp_handle_new_user()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname='erp_on_auth_user_created') THEN
    RAISE EXCEPTION 'ERP signup name is already in use; reconcile the unapplied migration chain.'
      USING ERRCODE = '42710';
  END IF;
END;
$$;
