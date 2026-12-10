
CREATE TABLE IF NOT EXISTS public.sale_payment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    saleno TEXT NOT NULL REFERENCES public.sale(saleno) ON DELETE CASCADE,
    payment_date DATE NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    method TEXT NOT NULL CHECK (
        method IN ('cash', 'card', 'bank_transfer', 'check', 'other')
    ),
    reference TEXT,
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS sale_payment_saleno_idx
ON public.sale_payment (saleno)
WHERE is_deleted = false;

ALTER TABLE public.sale_payment ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.sale_payment TO authenticated;

CREATE POLICY "Sale payment viewers can read payments"
ON public.sale_payment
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

CREATE POLICY "Sale payment adders can insert payments"
ON public.sale_payment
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

CREATE POLICY "Sale payment editors can update payments"
ON public.sale_payment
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

CREATE POLICY "Sale payment deleters can delete payments"
ON public.sale_payment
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

CREATE OR REPLACE FUNCTION public.audit_sale_payment_change()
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
        'sale_payment',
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

REVOKE ALL ON FUNCTION public.audit_sale_payment_change()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sale_payment_audit_changes
ON public.sale_payment;

CREATE TRIGGER sale_payment_audit_changes
AFTER INSERT OR UPDATE OR DELETE ON public.sale_payment
FOR EACH ROW
EXECUTE FUNCTION public.audit_sale_payment_change();
