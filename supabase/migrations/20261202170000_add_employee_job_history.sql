CREATE TABLE IF NOT EXISTS public.employee_job_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    jobcode TEXT NOT NULL REFERENCES public.job(jobcode),
    deptcode TEXT REFERENCES public.department(deptcode),
    effective_date DATE NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('promotion', 'transfer', 'initial')),
    salary NUMERIC(12, 2) NOT NULL CHECK (salary >= 0),
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS employee_job_history_employee_date_key
ON public.employee_job_history (employee_id, effective_date)
WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS employee_job_history_employee_date_idx
ON public.employee_job_history (employee_id, effective_date DESC)
WHERE is_deleted = false;

ALTER TABLE public.employee_job_history ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_job_history TO authenticated;

CREATE POLICY "Employee job history viewers can read history"
ON public.employee_job_history
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.history.view'
    )
);

CREATE POLICY "Employee job history adders can insert history"
ON public.employee_job_history
FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.history.add'
    )
);

CREATE POLICY "Employee job history editors can update history"
ON public.employee_job_history
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.history.edit'
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.history.delete'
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
          AND user_rights.right_code = 'employees.history.edit'
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.history.delete'
    )
);

CREATE POLICY "Employee job history deleters can delete history"
ON public.employee_job_history
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.users
        WHERE users.id = auth.uid()
          AND users.role IN ('superadmin', 'admin')
    )
    OR EXISTS (
        SELECT 1 FROM public.user_rights
        WHERE user_rights.user_id = auth.uid()
          AND user_rights.right_code = 'employees.history.delete'
    )
);
