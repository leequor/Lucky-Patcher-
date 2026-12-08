
# DBA - User to Employee Link

## Sprint Task

- Plan ID: S3-DBA-03
- Issue: #137
- Role: Database Administrator
- Description: Link application users to employee records.

## Implementation

The existing application uses `public.users` for Supabase-authenticated application accounts. The requested `app_user` table does not exist in the current database, so the employee relationship was implemented using `public.users`.

Migration:
`20261208170000_link_users_to_employee.sql`

Changes:
1. Added nullable `empno` column to `public.users`.
2. Added foreign key `users_empno_fkey` referencing `public.employee(empno)`.
3. Enabled cascading updates when an employee number changes.
4. Granted authenticated users column-level UPDATE permission for `empno`.
5. Updated `public.employee_active` to include `empno`.
6. Added a column comment documenting the relationship.

## Verification

| Test | Result |
|---|---|
| `public.users.empno` column exists | PASS |
| Foreign key exists | PASS |
| `employee_active` includes `empno` | PASS |
| Invalid employee number rejected | PASS |
| Existing application accounts preserved | PASS |

## Existing Account Status

| Metric | Count |
|---|---:|
| Total accounts | 4 |
| Linked accounts | 0 |
| Unlinked accounts | 4 |

Existing accounts remain unlinked because their corresponding employee records have not yet been identified. No employee numbers were assigned automatically.

## Conclusion

S3-DBA-03 was implemented and verified successfully. Application user accounts can now be linked to valid employee records through `public.users.empno`, with referential integrity enforced by the database.
