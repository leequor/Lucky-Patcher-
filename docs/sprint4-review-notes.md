# Sprint 4 Review Notes

## S4-DEV-01: Sales list and new sale header

- The Sales module is available from the dashboard only when `sales.view` is granted.
- The Sales list supports transaction/customer-code search, pagination, and displays transaction number, customer, salesperson, and sale date.
- New Sale requires the `sales.add` right and provides customer and salesperson dropdowns.
- The sale date is validated in the form and API.
- A database sequence and `next_sale_number()` function generate server-side `S000001`-style transaction numbers.
- Sale creation and updates are audited in `audit_log`.

### Verification

- `npm.cmd test` — 65 tests.
- `npm.cmd run build` — passed.
- No live Supabase migration or browser screenshot was captured for this review.
