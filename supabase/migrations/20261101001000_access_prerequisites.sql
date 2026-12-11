-- Product-price policies refer to user_rights before its historical migration.
-- Declare the same real relations early; the original migrations still seed roles,
-- create signup behavior and install their policies/indexes without modification.
CREATE TABLE IF NOT EXISTS public.roles (
    name TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'user' REFERENCES public.roles(name),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_rights (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    right_code TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT user_rights_user_right_unique UNIQUE (user_id, right_code)
);

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_rights ENABLE ROW LEVEL SECURITY;
