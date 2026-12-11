
CREATE TABLE IF NOT EXISTS public.sale_detail (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    saleno TEXT NOT NULL REFERENCES public.sale(saleno) ON DELETE CASCADE,
    prodcode TEXT NOT NULL REFERENCES public.product(prodcode),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unitprice NUMERIC(12, 2) NOT NULL CHECK (unitprice >= 0),
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS sale_detail_active_sale_product_key
ON public.sale_detail (saleno, prodcode)
WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS sale_detail_saleno_idx
ON public.sale_detail (saleno)
WHERE is_deleted = false;

ALTER TABLE public.sale_detail ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.sale_detail TO authenticated;

CREATE POLICY "Sale detail viewers can read details"
ON public.sale_detail
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'sales.view'
    )
);

CREATE POLICY "Sale detail adders can insert details"
ON public.sale_detail
FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'sales.add'
    )
);

CREATE POLICY "Sale detail editors can update details"
ON public.sale_detail
FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'sales.add'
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
          AND user_rights.right_code = 'sales.add'
    )
);

CREATE POLICY "Sale detail deleters can delete details"
ON public.sale_detail
FOR DELETE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'sales.add'
    )
);

CREATE OR REPLACE VIEW public.sale_details
WITH (security_invoker = true) AS
SELECT id, saleno, prodcode, quantity, unitprice, is_deleted, stamp
FROM public.sale_detail
WHERE is_deleted = false;

GRANT SELECT ON public.sale_details TO authenticated;

CREATE OR REPLACE FUNCTION public.audit_sale_detail_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_before JSONB;
    v_after JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'An authenticated user is required.'
            USING ERRCODE = '42501';
    END IF;

    IF TG_OP <> 'INSERT' THEN
        v_before := to_jsonb(OLD);
    END IF;

    IF TG_OP <> 'DELETE' THEN
        v_after := to_jsonb(NEW);
    END IF;

    INSERT INTO public.audit_log (
        entity_type, entity_id, action, actor_id, details
    ) VALUES (
        'sale_detail',
        COALESCE(v_after ->> 'id', v_before ->> 'id'),
        lower(TG_OP),
        auth.uid(),
        jsonb_build_object('before', v_before, 'after', v_after)
    );

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_sale_detail_change()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sale_detail_audit_changes
ON public.sale_detail;

CREATE TRIGGER sale_detail_audit_changes
AFTER INSERT OR UPDATE OR DELETE ON public.sale_detail
FOR EACH ROW
EXECUTE FUNCTION public.audit_sale_detail_change();
