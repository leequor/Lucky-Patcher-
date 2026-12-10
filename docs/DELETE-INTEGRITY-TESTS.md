
# S2-DBA-04: Child-Record Delete Integrity Tests

**Issue:** #78
**Role:** Database Administrator
**Plan ID:** S2-DBA-04

## Objective

Verify that customers and products with active child records cannot be permanently deleted or soft-deleted.

## Test Records

| Record | Description | Active child records |
|---|---|---:|
| Customer C0001 | Globus Medical, Inc. | 3 active sales |
| Product AD0001 | Toshiba Canvio 1 TB | 2 active sales details, 1 active price history |

## Test Results

| Test | Result | Status |
|---|---|---|
| Customer hard delete | Blocked by hard-delete trigger | PASS |
| Customer soft delete | Blocked: 3 active related records | PASS |
| Product hard delete | Blocked by hard-delete trigger | PASS |
| Product soft delete | Blocked: 3 active related records | PASS |

## Actual Database Output

```text
Customer hard delete:
BLOCKED: Hard delete/truncate not allowed on customer.
Use UPDATE ... SET is_deleted = true.

Customer soft delete:
BLOCKED: Cannot delete customer row:
3 active related record(s) still exist.

Product hard delete:
BLOCKED: Hard delete/truncate not allowed on product.
Use UPDATE ... SET is_deleted = true.

Product soft delete:
BLOCKED: Cannot delete product row:
3 active related record(s) still exist.
```

## Data Preservation Verification

After testing, both records remained active:

| Record | is_deleted |
|---|---|
| Customer C0001 | false |
| Product AD0001 | false |

The test operations did not permanently modify either record.

## Findings

1. Hard deletion is prevented by the database's `trg_block_hard_delete()` trigger.
2. Soft deletion is prevented when active child records exist by `trg_check_children()`.
3. Customer deletion checks active sales records.
4. Product deletion checks active sales details and price history records.
5. The foreign keys also use `NO ACTION` as an additional protection against hard deletion.

## Conclusion

All four tests passed. The database successfully prevents hard deletion and prevents soft deletion of customers and products that still have active related records.

**Recommendation:** Keep these database protections in place. Application developers should also handle these database errors and display understandable messages to users.

---

# S3-DBA-04: Employee, Department, and Job Delete Integrity Tests

**Issue:** #138
**Role:** Database Administrator
**Plan ID:** S3-DBA-04

## Objective

Verify that employees, departments, and jobs with active child records cannot be hard-deleted or soft-deleted.

## Test Records

| Record | Active child records |
|---|---:|
| Employee 00001 | 2 active jobhistory records |
| Department ACT | 3 active jobhistory records |
| Job SA1 | 13 active jobhistory records |

## Test Results

| Test | Result | Status |
|---|---|---|
| Employee hard delete | Blocked by hard-delete trigger | PASS |
| Department hard delete | Blocked by hard-delete trigger | PASS |
| Job hard delete | Blocked by hard-delete trigger | PASS |
| Employee soft delete | Blocked by active child records | PASS |
| Department soft delete | Blocked by active child records | PASS |
| Job soft delete | Blocked by active child records | PASS |

## Database Verification

- Confirmed foreign-key constraints use NO ACTION for the legacy employee, department, and job relationships.
- Confirmed hard-delete triggers exist on employee, department, and job.
- Confirmed all three tables have BEFORE UPDATE child-check triggers.
- Inspected `trg_check_children()` and confirmed it checks active jobhistory records for all three parent types, plus active sales records for employees.
- Inspected `trg_block_hard_delete()` and confirmed it rejects hard deletion.

## Data Preservation Verification

After testing, all three records remained active:

| Record | is_deleted |
|---|---|
| Employee 00001 | false |
| Department ACT | false |
| Job SA1 | false |

The test operations did not permanently modify the records.

## Findings and Limitation

1. Hard deletion is blocked by `trg_block_hard_delete()`.
2. Soft deletion is blocked by `trg_check_children()` when active related records exist.
3. Soft-deleted child records are excluded from the child-count checks.
4. The trigger checks the legacy `jobhistory` table and, for employees, the `sales` table.
5. The separate `employee_job_history` table is not included in these trigger checks. Its active record count was zero during verification.
6. The foreign-key relationships provide additional protection against hard deletion.

## Conclusion

All six tested deletion scenarios passed. Employee, department, and job records with active related records were protected against hard and soft deletion.

**Recommendation:** Preserve the existing database protections. Review whether `employee_job_history` should also be included in child-record checks if it becomes part of the applicable employee, department, or job deletion lifecycle.
