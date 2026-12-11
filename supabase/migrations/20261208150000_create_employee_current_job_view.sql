CREATE OR REPLACE VIEW public.employee_current_job
WITH (security_invoker = true) AS
SELECT
    e.id AS employee_id,
    e.name AS employee_name,
    e.email,
    e.role,
    e.service_date,
    e.separation_date,
    jh.jobcode,
    j.jobdesc AS jobtitle,
    jh.deptcode,
    d.deptname,
    jh.effective_date,
    jh.action
FROM public.users AS e
LEFT JOIN LATERAL (
    SELECT
        history.jobcode,
        history.deptcode,
        history.effective_date,
        history.action
    FROM public.employee_job_history AS history
    WHERE history.employee_id = e.id
      AND history.is_deleted = false
      AND history.effective_date <= CURRENT_DATE
    ORDER BY history.effective_date DESC
    LIMIT 1
) AS jh ON true
LEFT JOIN public.job AS j
    ON j.jobcode = jh.jobcode
   AND j.is_deleted = false
LEFT JOIN public.department AS d
    ON d.deptcode = jh.deptcode
   AND d.is_deleted = false
WHERE e.is_deleted = false;

GRANT SELECT ON public.employee_current_job TO authenticated;