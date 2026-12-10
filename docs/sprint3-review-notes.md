
# Sprint 3 Review Notes

## S3-DEV-07: Employee profile with job timeline

- Employee profiles show name, email, role, service date, and separation date in the Employees module.
- Each profile can expand its job history, ordered by effective date newest first, with job, department, action, and salary.
- Job history supports initial assignments, promotions, and transfers, with add, edit, and soft-delete actions gated by the corresponding employee history rights.
- The database enforces one active history row per employee and effective date.
- The employee profile and history schema are managed by migrations `20261202160000_add_employee_profile_fields.sql` and `20261202170000_add_employee_job_history.sql`.

### Verification

- `npm.cmd test` â€” passed; 59 tests.
- `npm.cmd run build` â€” passed.
- No live Supabase data or browser screenshot was captured for this review.

## S3-DEV-08: Restrict job history and salary visibility

- The employee timeline UI is rendered only when the user has `employees.history.view`.
- The history API checks that right before returning job rows, including salary.
- Row Level Security on `employee_job_history` uses the same view right for SELECT access.
- Add, edit, and delete endpoints continue to enforce their individual action rights and now return only a success indicator; they do not return salary or other history data.

### Verification

- `npm.cmd test` â€” passed; 59 tests.
- `npm.cmd run build` â€” passed.
- No live Supabase RLS query or browser screenshot was captured for this review.

## S3-DBA-01: Employee current job and department view

- Created `public.user_rights` to support permission-based database policies.
- Updated the employee profile migration to preserve the legacy employee view and provide the application-facing `employee_active` view.
- Created `public.employee_current_job` to retrieve each active user's latest effective job assignment and department.
- The view includes active accounts even when they have no job-history assignment.
- Preserved all 32 original legacy employee records.

### Verification

- Supabase SQL execution â€” successful.
- Original employee records â€” 32 preserved.
- Legacy active records â€” 32 preserved.
- Active user accounts â€” 4.
- Current-job view records â€” 4.
- Active job-history records â€” 0.
- Active jobs â€” 14.
- Active departments â€” 8.
- Profile names and emails are currently unpopulated, so those fields return NULL.
- Job and department values remain NULL until job-history assignments are recorded.

See `docs/DBA-EMPLOYEE-CURRENT-JOB.md` for the detailed implementation and verification results.

## S3-DBA-02: Job History Validation â€” No Duplicate Effective Dates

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

## S3-DBA-03 - Link app_user.empno to employee (#137)

**Status:** Completed

**Implementation:**
- Added nullable `empno` to `public.users`.
- Created foreign key `users_empno_fkey` referencing `public.employee(empno)`.
- Granted authenticated users UPDATE permission for `empno`.
- Updated `public.employee_active` to expose the employee number.
- Documented the implementation in `docs/DBA-USER-EMPLOYEE-LINK.md`.

**Verification:**
- Confirmed the new column exists.
- Confirmed the foreign key exists.
- Confirmed `employee_active` includes `empno`.
- Confirmed invalid employee numbers are rejected.
- Verified all 4 existing accounts were preserved.

**Note:** All 4 existing accounts remain unlinked until their corresponding employee records are identified.

## S3-DBA-06: Indexes and Backup/Restore Script (#140)

### Implementation

- Added a partial index on `public.department(deptname)` for active departments.
- Added a partial index on `public.job(jobdesc)` for active jobs.
- Created `scripts/backup-database.ps1` to export the database schema and data into timestamped backup folders.
- Created `scripts/restore-database.ps1` to restore schema and data from a selected backup directory.
- Added `backups/` to `.gitignore` to prevent database backup files from being committed.
- Added migration `20261210150000_add_department_job_active_indexes.sql`.

### Verification

- Confirmed both indexes exist in Supabase using `pg_indexes`.
- Confirmed both indexes use `WHERE is_deleted = false`.
- PowerShell syntax validation: backup script PASS.
- PowerShell syntax validation: restore script PASS.

**Limitations:**
- Actual backup and restore execution has not yet been tested.
- PostgreSQL client tools (`psql`, `pg_dump`, and `pg_restore`) are not currently available in the local environment.
- Remote backup execution is pending credential security review.

**Result:** Index implementation and script syntax validation completed. Actual backup/restore verification remains pending.
## S3-DBA-04: Employee, Department, and Job Child-Record Delete Checks (#138)

**Status:** Completed

### Implementation and Verification

- Verified foreign-key constraints for employee, department, and job relationships.
- Confirmed hard-delete protection triggers exist on all three tables.
- Confirmed soft-delete child-check triggers exist on all three tables.
- Inspected `trg_check_children()` and `trg_block_hard_delete()` function definitions.
- Executed six database tests covering hard and soft deletion.

### Test Results

| Test | Record | Result |
|---|---|---|
| Employee hard delete | 00001 | PASS |
| Department hard delete | ACT | PASS |
| Job hard delete | SA1 | PASS |
| Employee soft delete | 00001 | PASS |
| Department soft delete | ACT | PASS |
| Job soft delete | SA1 | PASS |

### Data Preservation

- Employee 00001 remained active.
- Department ACT remained active.
- Job SA1 remained active.
- All test operations left the selected records unchanged.

### Findings

- Active child records prevent soft deletion.
- Hard deletion is blocked by database triggers.
- `employee_job_history` is not currently included in the child-check trigger. Its active record count was zero during verification.

**Documentation:** `docs/DELETE-INTEGRITY-TESTS.md`

**Result:** PASS - all six tested deletion scenarios were successfully blocked, and the selected records remained unchanged.
## S3-DBA-05: HR Demo Data (#139)

**Status:** Completed

**Implementation:**
- Created reusable HR demo seed script at supabase/hr-demo-seed.sql.
- Added five fictional employee records (E9001-E9005).
- Used ON CONFLICT (empno) DO NOTHING to make the script safe to rerun.
- Relied on the existing database trigger to generate audit stamps.
- Documented the seed and its scope in docs/HR-DEMO-DATA.md.

**Verification:**
- Executed the seed script successfully in Supabase SQL Editor.
- Confirmed all five employee records exist.
- Confirmed all five records have is_deleted = false.
- Confirmed E9005 has a separation date while the other four are currently employed.

**Note:** No Auth accounts or job-history assignments were created because the current employee/job-history relationships do not support direct legacy employee assignments.

**Result:** PASS - five HR demo employee records inserted and verified.


## S3-DBA-05: HR Demo Data (#139)

**Status:** Completed

**Implementation:**
- Created reusable HR demo seed script at supabase/hr-demo-seed.sql.
- Added five fictional employee records (E9001-E9005).
- Used ON CONFLICT (empno) DO NOTHING to make the script safe to rerun.
- Relied on the existing database trigger to generate audit stamps.
- Documented the seed and its scope in docs/HR-DEMO-DATA.md.

**Verification:**
- Executed the seed script successfully in Supabase SQL Editor.
- Confirmed all five employee records exist.
- Confirmed all five records have is_deleted = false.
- Confirmed E9005 has a separation date while the other four are currently employed.

**Note:** No Auth accounts or job-history assignments were created because the current employee/job-history relationships do not support direct legacy employee assignments.

**Result:** PASS - five HR demo employee records inserted and verified.
