# Employee Current Job and Department View

## S3-DBA-01: Employee Current Job and Department

### Purpose

Provide a database view that returns each active user account together with their latest effective job assignment and department.

### Database Objects

- `public.user_rights` — stores permission assignments for application users.
- `public.employee_active` — returns active employee profile records from `public.users`.
- `public.employee_current_job` — returns active user accounts with their current job and department information.
- `public.employee_job_history` — stores dated job assignments, promotions, and transfers.
- `public.employee_legacy_active` — preserves the original legacy employee view.

### Current Job View Logic

The view `public.employee_current_job`:

1. Starts with active records from `public.users`.
2. Finds the latest non-deleted job-history record for each user.
3. Includes only assignments whose effective date is not in the future.
4. Joins the matching active job and department records.
5. Retains employees even when they have no job-history record by using LEFT JOIN logic.

The view uses `security_invoker = true` so underlying table permissions and row-level security policies apply to the querying user.

### Verification Results

The following queries were executed successfully in Supabase SQL Editor.

| Verification | Result |
|---|---:|
| Original employee records | 32 |
| Preserved legacy active records | 32 |
| Active user accounts | 4 |
| Current-job view records | 4 |
| Active job-history records | 0 |
| Active jobs | 14 |
| Active departments | 8 |
| Users with populated names | 0 |
| Users with populated emails | 0 |

The current-job view returned all four active user accounts successfully.

Job, department, name, and email fields currently return NULL because the test accounts have no populated profile names or emails and no active job-history assignments. This is expected behavior and confirms that accounts without job-history records are still included.

### Legacy Data Preservation

The original `public.employee` table contains 32 records.

The previous `public.employee_active` view was renamed to `public.employee_legacy_active` before creating the new application-facing `public.employee_active` view.

Verification confirmed that all 32 legacy active records remain accessible through the preserved view.

### Related Migrations

- `20261125000000_create_user_rights.sql`
- `20261202160000_add_employee_profile_fields.sql`
- `20261208150000_create_employee_current_job_view.sql`
- `20261202170000_add_employee_job_history.sql`

### Current Limitation

The database view is operational, but populated employee profiles and job-history assignments are still needed to verify actual job and department values. No sample employee assignments were fabricated for this verification.