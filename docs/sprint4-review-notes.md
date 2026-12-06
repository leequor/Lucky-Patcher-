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
