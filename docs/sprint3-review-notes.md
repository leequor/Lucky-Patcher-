# Sprint 3 Review Notes

## S3-DEV-07: Employee profile with job timeline

- Employee profiles show name, email, role, service date, and separation date in the Employees module.
- Each profile can expand its job history, ordered by effective date newest first, with job, department, action, and salary.
- Job history supports initial assignments, promotions, and transfers, with add, edit, and soft-delete actions gated by the corresponding employee history rights.
- The database enforces one active history row per employee and effective date.
- The employee profile and history schema are managed by migrations `20261202160000_add_employee_profile_fields.sql` and `20261202170000_add_employee_job_history.sql`.

### Verification

- `npm.cmd test` — passed; 59 tests.
- `npm.cmd run build` — passed.
- No live Supabase data or browser screenshot was captured for this review.

## S3-DEV-08: Restrict job history and salary visibility

- The employee timeline UI is rendered only when the user has `employees.history.view`.
- The history API checks that right before returning job rows, including salary.
- Row Level Security on `employee_job_history` uses the same view right for SELECT access.
- Add, edit, and delete endpoints continue to enforce their individual action rights and now return only a success indicator; they do not return salary or other history data.

### Verification

- `npm.cmd test` — passed; 59 tests.
- `npm.cmd run build` — passed.
- No live Supabase RLS query or browser screenshot was captured for this review.

## S3-DBA-02: Job History Validation — No Duplicate Effective Dates

### Implementation

- Verified the unique partial index `employee_job_history_employee_date_key`.
- Enforces one active job-history record per employee for each effective date.
- Soft-deleted records are excluded from the uniqueness rule.
- The employee job-history API handles PostgreSQL error `23505` and returns HTTP `409 Conflict` for duplicate dates.

### Verification

- Confirmed the unique index exists in Supabase.
- Checked for existing duplicate active employee/date groups: 0 found.
- Executed a transaction-based duplicate insertion test.
- Confirmed the duplicate insertion was rejected successfully.
- Rolled back the transaction so no test data remained.

**Documentation:** `docs/DBA-JOB-HISTORY-VALIDATION.md`

**Result:** PASS - duplicate active effective dates are prevented by the database.
