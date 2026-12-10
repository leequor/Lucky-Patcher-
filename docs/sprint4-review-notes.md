# Sprint 4 Review Notes

## S4-DEV-01: Sales list and new sale header

- The Sales module is available from the dashboard only when `sales.view` is granted.
- The Sales list supports transaction/customer-code search, pagination, and displays transaction number, customer, salesperson, and sale date.
- New Sale requires the `sales.add` right and provides customer and salesperson dropdowns.
- The sale date is validated in the form and API.
- A database sequence and `next_sale_number()` function generate server-side `S000001`-style transaction numbers.
- Sale creation and updates are audited in `audit_log`.
- Sale detail line items support add, edit, and soft-delete actions.
- Line-item unit prices are resolved by `get_product_price_as_of()` using the sale date.
- The `20261206120000_create_sale_details.sql` migration adds the sale detail table, RLS, and audit trigger.
- Sale payments show transaction total, paid amount, and remaining balance.
- Recording a payment validates the date, positive amount, method, optional reference, sale date, and remaining balance.
- The `20261206130000_create_sale_payments.sql` migration adds the sale payment table, RLS, and audit trigger.
- S4-DEV-04 Reports includes Product Master List, Active Employees, All Employees, and Employee Job History.
- Reports are permission-gated and support browser printing or saving as PDF.
- S4-DEV-07 adds active/deleted/all sales status filters and updated stamps.
- Sales and sale line items use `sales.delete` and `sales.restore` rights for lifecycle actions.
- S4-DEV-08 adds a superadmin-only audit log viewer with filters and expandable details.

### Verification

- `npm.cmd test` — 69 tests.
- `npm.cmd run build` — passed.
- No live Supabase migration or browser screenshot was captured for this review.

## S4-DBA-01: Sales totals and line amounts

- Added read-only SQL queries in `supabase/sales-totals-and-line-amounts.sql`.
- Query 1 calculates individual sale line amounts using `quantity * unitprice`.
- Historical unit prices are selected from `pricehist_active` using the latest effective date on or before the sale date.
- Query 2 calculates the total amount per transaction.
- Both queries were executed successfully in Supabase SQL Editor.

## S4-DBA-06: Final database review, rebuild, backup, and documentation

- Added `docs/DBA-FINAL-REVIEW.md` documenting the remote schema review, migration-history drift, rebuild strategy, and backup status.
- Added `supabase/tests/final-db-review-test.sql` with read-only checks for sales relations, audit-log compatibility, important objects, RLS, and policies.
- Inspected the remote schema through Supabase SQL Editor catalog queries.
- Found that the remote database has legacy sales tables and a legacy `audit_log` structure that is incompatible with the newer sales audit triggers.
- The linked migration history reports only four of 21 local migration timestamps.
- A clean rebuild was not performed because Docker/Podman is unavailable. Production migration reconciliation was deliberately deferred.
- A production data backup was not independently verified; confirmation in Supabase Dashboard remains outstanding.
- No production database changes were made.
