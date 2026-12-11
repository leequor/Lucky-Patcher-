CREATE TABLE IF NOT EXISTS public.user_rights (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    right_code TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT user_rights_user_right_unique
        UNIQUE (user_id, right_code)
);

CREATE INDEX IF NOT EXISTS user_rights_user_id_idx
    ON public.user_rights (user_id);

ALTER TABLE public.user_rights ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.user_rights TO authenticated;

CREATE POLICY "Users can view their own rights"
ON public.user_rights
FOR SELECT
TO authenticated
USING (user_id = auth.uid());