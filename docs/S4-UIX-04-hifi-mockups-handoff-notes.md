# S4-UIX-04 Hi-fi mockups and handoff notes

- **Plan ID:** S4-UIX-04
- **Sprint:** 4, day 5
- **Role:** UI/UX Designer
- **Issue:** #180
- **Design file:** Hope ERP (Figma). Frame names below match the Figma page.

## 1. Mockup coverage

### Sales screens (S4-UIX-01)

| Screen | Figma frame |
|---|---|
| Sales directory | S4 · UIX-01 · Sales directory |
| New sale, empty | S4 · UIX-01 · New sale · Empty |
| New sale, line items | S4 · UIX-01 · New sale · Line items |
| New sale, validation | S4 · UIX-01 · Sale validation |
| Sale details, partial payment | S4 · UIX-01 · Sale details · Partial payment |

### Payment and balance screens (S4-UIX-02)

| Screen | Figma frame |
|---|---|
| Record payment | S4 · UIX-02 · Record payment |
| Payment validation | S4 · UIX-02 · Payment validation |
| Payment recorded | S4 · UIX-02 · Payment recorded |
| Customer balances | S4 · UIX-02 · Customer balances |
| Customer statement | S4 · UIX-02 · Customer statement |

### Report screens and audit log (S4-UIX-03)

| Screen | Figma frame |
|---|---|
| Product Master List | S4 · UIX-03 · Product Master List |
| Active Employees | S4 · UIX-03 · Active Employees |
| All Employees | S4 · UIX-03 · All Employees |
| Employee Job History | S4 · UIX-03 · Employee Job History |
| Top Customers | S4 · UIX-03 · Top Customers |
| Top Products | S4 · UIX-03 · Top Products |
| Top Sales | S4 · UIX-03 · Top Sales |
| Print / Save as PDF | S4 · UIX-03 · Print / Save as PDF |
| Audit Log | S4 · UIX-03 · Audit Log |

## 2. Design system

All frames use the Sprint 1 design system and the same app shell as the earlier sprints.

- App shell: dark-green sidebar (Sales is the active item for sales screens, Reports and Audit Log for the report screens), top bar with breadcrumb and signed-in user with Sign out.
- Primary actions: teal button, one per screen (New sale, Save sale, Record payment).
- Summary and total panels: mint panel for the total, amount due and remaining balance.
- Status pills: Paid and Settled (green), Partially paid and Outstanding (amber), Draft (grey), Recorded (green).
- Errors: red field border with a message, and a red "Payment not applied" panel.
- Components to reuse: primary and secondary buttons, text input, select, date select, status pill, summary card, data table with pagination, tabs, side report list.
- Spacing: use the Sprint 1 spacing tokens. Read exact values (page padding, card padding, field gaps, section gaps, sidebar width) in Figma Dev Mode on each frame.
- Currency: all amounts are in PHP, shown as ₱ with thousands separators and two decimals (for example ₱21,800.00).

## 3. Layout notes

**Sales directory**
- Tabs: Sales, Payments, Customer balances. Primary action "+ New sale" top-right.
- Three summary cards: Total sales, Payments received, Outstanding balance.
- Directory filters: search by sale number or customer, date filter (month), payment status filter.
- Columns in priority order: Sale / date, Customer, Total, Paid, Balance, Status, Action (View). Amount columns are right-aligned. Pagination shows "Showing 1–5 of 6 sales".

**New sale**
- Left: "Sale information" (customer, sale date, customer reference, notes) with a Draft pill, and a "Line items" table (product, quantity, unit price, line total, Remove) with "+ Add line item".
- Right: "Sale summary" (line items, units, total in PHP, Save sale, Cancel) and a "Before saving" panel.
- Unit prices are the product prices effective on the sale date, as stated under the table.

**Sale details**
- Header with the sale number, customer, date and currency, and a "Record payment" button.
- Cards for sale information, line items with a total, and payment history (payment, date, method, amount).
- Right: "Sale balance" (sale total, previously paid, amount due, status) with "Record payment" and "View customer balance", and a sale notes panel.

**Record payment**
- Left: payment details form. Right: "Sale balance" and an "After this payment" preview.
- Customer is read-only. The sale selector shows each sale with its balance.

**Payment recorded**
- A confirmation banner with the amount and the sale status, a payment receipt, the sale balance, a reconciliation (previous payment, this payment, total paid), and "View sale" and "Back to sales".

**Customer balances**
- Same summary cards as the directory. "Balances by customer" table with search, an "As of" date and a balance filter. Columns: Customer, Total sales, Paid, Balance, Status, Action (View statement).

**Customer statement**
- Header with the customer, ID and snapshot date, and a "Record payment" button. Summary cards, an "Account activity" table (date, activity and reference, sale, payment, balance) oldest first with a closing balance, an "Open sale" panel and a customer contact card.

**Reports**
- Every report has a side list of the seven reports, a "Report scope" panel, a results table, a record count and a "Print / Save as PDF" button.
- Product Master List: code, description, unit, unit price.
- Active Employees and All Employees: name, email, role, service date, status. All Employees includes inactive records.
- Employee Job History: employee, effective date, job, department, action, salary.
- Top Customers, Top Products and Top Sales: rank, name or transaction, sales or quantity, revenue or total. They have start date, end date and Top N filters and a "Reset filters" action.

**Print layout**
- Report header, title, date range, Top N and sort order, a note that data is illustrative, the results table and a footer with the record count and page number. No sidebar, top bar or buttons.

**Audit Log**
- Filters: search by entity type or ID, entity type, action, with Apply filters and Reset.
- Table columns: Timestamp, Entity, Entity ID, Action, Actor, Details. "View details" expands a row to show the before and after values, and "Hide details" collapses it. Pagination below.

## 4. States

| State | Behaviour |
|---|---|
| Draft sale | The sale shows a Draft pill until it is saved. |
| Empty line items | "Start with a product" with an "Add line item" action. Save sale is disabled. |
| Invalid quantity | A red message above the table, the quantity field has a red border and the line total shows ₱0.00. Save sale stays disabled. |
| Save sale ready | The button turns teal and the helper text reads "Ready to save. Payments are recorded separately." |
| Partially paid | An amber pill on the sale and the directory row. The amount due is shown in the balance panel. |
| Paid | A green pill and ₱0.00 balance. |
| Payment too high | The amount field turns red with "Payment exceeds the balance by ₱X. Enter ₱Y or less." The "Payment not applied" panel shows the amount, "Review required" and a hint. Record payment is disabled. |
| Payment ready | The "After this payment" panel shows the new balance and status. |
| Payment recorded | Confirmation banner, receipt and updated balance. |
| Customer balance | Outstanding (amber) or Settled (green) per customer. |
| Active tab | Mint background on the active tab. |
| Print | The sidebar and controls are hidden. Table headers repeat on later pages and rows do not split across pages. |
| Audit row expanded | Shows the change details for the selected row only. |

## 5. Validation rules

**Sale**
- Required: customer, sale date and at least one valid line item.
- Quantity must be greater than zero.
- Unit price is the product's price effective on the sale date. Line total = quantity × unit price.
- Optional: customer reference (for example a purchase order) and notes.
- Save sale is disabled until the sale is valid. Payments are recorded separately.

**Payment**
- Required: sale, payment amount, payment date and payment method. Payment reference and notes are optional.
- Amount must be greater than zero and no more than the sale's outstanding balance.
- Customer is read-only and comes from the selected sale.
- A recorded payment updates the sale's paid amount, balance and status (Partially paid or Paid) and the customer's balance.

**Balances**
- Customer balance = opening balance + sales − payments.
- The statement shows a running balance and a closing balance for the selected date range.

**Report filters**
- Start and end dates are inclusive.
- Top N defaults to 10 and accepts whole numbers from 1 to 100.
- Changing a filter refreshes the results. Reset removes the date bounds and returns Top N to 10.
- Show an inline error for an invalid range or Top N value, and a "no results" message when valid filters match nothing.

**Print / Save as PDF**
- Opens the browser print dialog for the active report.
- The output includes the report title, the applied filters, the result count and the table.
- Disable the button while the report is loading or unavailable.

**Audit Log**
- Read-only, newest first.
- Filter by entity type, action (Insert, Update, Delete, Restore) or entity type and ID search.
- Applying filters resets pagination.
- Expanding a row shows the change details. Collapsing it keeps the current page and filters.

## 6. Rights-based visibility

The mockups show the full-access view. These rules apply to every role, and the server must enforce them as well as the interface.

| Element | Rule |
|---|---|
| Sales directory and sale details | Show only to roles that can view sales. |
| New sale, Save sale | Show only to roles that can create sales. |
| Record payment (all entry points) | Show only to roles that can record payments. |
| Customer balances and statements | Show only to roles that can view customer balances. |
| Product Master List | Requires the product view right. |
| Active Employees and All Employees | Require the employee view right. |
| Employee Job History | Requires the employee history view right. The salary column is shown only to users with that right. |
| Top Customers, Top Products, Top Sales | Each requires its own view right. Hide reports the user can't open from the side list. |
| Audit Log | Superadmin only. |
| Controls a role can't use | Hide them, don't show them disabled. |

## 7. Not in the design notes

Design annotations in the frames, such as "S4-UIX-01 · Sales entry · Example prices in PHP", "Illustrative data", "Snapshot before final payment" and "This is the partially paid state before the final payment", are for reviewers. Don't build them into the pages.

## 8. Open items for the developer

These states and screens are not in the Sprint 4 mockups. Build them with the patterns from the earlier sprints until they are designed:

- Empty list and no-results states for the Sales directory, Customer balances and Audit Log.
- The Payments tab of the Sales directory.
- Report states: loading, invalid filter, no results and no access.
- Validation errors for the sale header (for example a missing customer).
- Pick one date display format across the sales and payment screens (the mockups show both "26 Nov 2026" and "26 November 2026").

## 9. Acceptance criteria

- [x] Hi-fi mockups delivered for the sales, payment, balance, report and audit log screens
- [x] Consistent with the Sprint 1 design system
- [x] Handoff notes cover layout, states, validation and rights-based visibility
