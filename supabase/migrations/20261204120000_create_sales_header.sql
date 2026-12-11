
CREATE SEQUENCE IF NOT EXISTS public.sale_number_seq;

CREATE TABLE IF NOT EXISTS public.sale (
    saleno TEXT PRIMARY KEY,
    custno TEXT NOT NULL REFERENCES public.customer(custno),
    salesperson_id UUID NOT NULL REFERENCES public.users(id),
    saledate DATE NOT NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sale_saleno
ON public.sale (saleno);

CREATE INDEX IF NOT EXISTS idx_sale_custno
ON public.sale (custno);

CREATE INDEX IF NOT EXISTS idx_sale_stamp
ON public.sale (stamp DESC);

ALTER TABLE public.sale ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.sale TO authenticated;

CREATE OR REPLACE VIEW public.sale_active
WITH (security_invoker = true) AS
SELECT saleno, custno, salesperson_id, saledate, is_deleted, stamp
FROM public.sale
WHERE is_deleted = false;

GRANT SELECT ON public.sale_active TO authenticated;

CREATE POLICY "Sales viewers can read sales"
ON public.sale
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

CREATE POLICY "Sales adders can create sales"
ON public.sale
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

CREATE POLICY "Sales editors can update sales"
ON public.sale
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

CREATE OR REPLACE FUNCTION public.next_sale_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_next BIGINT;
    v_number TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'An authenticated user is required.'
            USING ERRCODE = '42501';
    END IF;

    v_next := nextval('public.sale_number_seq');
    v_number := 'S' || lpad(v_next::TEXT, 6, '0');

    WHILE EXISTS (
        SELECT 1 FROM public.sale WHERE saleno = v_number
    ) LOOP
        v_next := nextval('public.sale_number_seq');
        v_number := 'S' || lpad(v_next::TEXT, 6, '0');
    END LOOP;

    RETURN v_number;
END;
$$;

REVOKE ALL ON FUNCTION public.next_sale_number()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.next_sale_number()
TO authenticated;

CREATE OR REPLACE FUNCTION public.audit_sale_change()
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
        'sale',
        COALESCE(v_after ->> 'saleno', v_before ->> 'saleno'),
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

REVOKE ALL ON FUNCTION public.audit_sale_change()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sale_audit_changes ON public.sale;

CREATE TRIGGER sale_audit_changes
AFTER INSERT OR UPDATE OR DELETE ON public.sale
FOR EACH ROW
EXECUTE FUNCTION public.audit_sale_change();
