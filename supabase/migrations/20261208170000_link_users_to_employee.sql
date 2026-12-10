
-- S3-DBA-03: Link application users to employee records.

-- 1. Add an optional employee number to each application account.
ALTER TABLE public.users
ADD COLUMN empno VARCHAR;

-- 2. Enforce referential integrity with the employee master table.
ALTER TABLE public.users
ADD CONSTRAINT users_empno_fkey
FOREIGN KEY (empno)
REFERENCES public.employee(empno)
ON UPDATE CASCADE;

-- 3. Allow authorized application users to update the employee number.
GRANT UPDATE (empno)
ON public.users
TO authenticated;

-- 4. Include the employee number in the active employee profile view.
CREATE OR REPLACE VIEW public.employee_active
WITH (security_invoker = true) AS
SELECT
    id,
    name,
    email,
    role,
    created_at,
    service_date,
    separation_date,
    is_deleted,
    empno
FROM public.users
WHERE is_deleted = false;

-- 5. Preserve access to the employee profile view.
GRANT SELECT
ON public.employee_active
TO authenticated;

-- 6. Document the relationship.
COMMENT ON COLUMN public.users.empno IS
'Optional employee number referencing public.employee.empno.';
