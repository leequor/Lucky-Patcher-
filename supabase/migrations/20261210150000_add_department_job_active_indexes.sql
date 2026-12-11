-- S3-DBA-06: Add indexes for active department names and job descriptions.

CREATE INDEX IF NOT EXISTS idx_department_active_deptname
ON public.department (deptname)
WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_job_active_jobdesc
ON public.job (jobdesc)
WHERE is_deleted = false;