# DBA Job History Validation

## Issue

- **Issue:** #136
- **Plan ID:** S3-DBA-02
- **Task:** Job history validation — no duplicate effective dates
- **Role:** Database Administrator

## Validation Rule

The `employee_job_history` table enforces one active job-history record per employee for each effective date.

This is implemented through the unique partial index:

```sql
CREATE UNIQUE INDEX employee_job_history_employee_date_key
ON public.employee_job_history (employee_id, effective_date)
WHERE is_deleted = false;
```

This means:
- An employee cannot have two active job-history records with the same effective date.
- Different employees may have records with the same effective date.
- Soft-deleted records do not prevent a new active record from using that date.

## Application Handling

The employee job-history API handles PostgreSQL error code `23505` (unique violation) and returns HTTP `409 Conflict` with a message explaining that a record already exists for the employee and effective date.

## Database Verification

The live Supabase database was checked.

| Check | Result |
|---|---|
| Unique index exists | PASS |
| Duplicate active employee/date groups | 0 |
| Active job-history records at verification | 0 |

A transaction-based test was also executed:
1. Inserted a temporary job-history record.
2. Attempted a second record for the same employee and effective date.
3. Confirmed the duplicate was rejected by the unique constraint.
4. Rolled back the transaction so no test data remained.

**Test result:** Success. No rows returned.

## Conclusion

The database enforces the no-duplicate-effective-dates rule for active job-history records. The application also handles duplicate-key errors and returns a conflict response.

**Status:** Verified in the live Supabase database.