-- Signup identities are already separate. Backfill existing Auth identities only.
-- Legacy roles were once accepted from signup metadata and later bulk-approved.
-- Preserve identities, but require an owner-reviewed mapping for ERP elevation.
INSERT INTO public.users(id,role,name,email,account_status,password_setup_required)
SELECT a.id,'user',nullif(left(btrim(coalesce(a.raw_user_meta_data->>'name','')),100),''),a.email,'pending',true
FROM auth.users a WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=a.id);
INSERT INTO public.user_modules(user_id,module_code,enabled)
SELECT u.id,m,false FROM public.users u
CROSS JOIN unnest(ARRAY['customers','products','hr','sales','reports']) m
ON CONFLICT DO NOTHING;
