# S2-UIX-03 Hi-fi mockups and handoff notes

- **Plan ID:** S2-UIX-03
- **Sprint:** 2, day 5
- **Role:** UIX
- **Issue:** #89
- **Design file:** Hope ERP (Figma). Frame names below match the Figma page.

## 1. Mockup coverage

### Customer screens

| Screen | Figma frame |
|---|---|
| Customers list (with data) | Hope ERP · Customers |
| Empty list | Hope ERP · Customers · Empty list |
| No search results | Hope ERP · Customers · No search results |
| Add customer | Hope ERP · Add customer |
| Edit customer | Hope ERP · Edit customer |
| Customer details | Hope ERP · Customer details |
| Delete confirmation | Hope ERP · Delete customer confirmation |
| Validation errors | Hope ERP · Customer · Validation errors |
| Delete blocked by linked records | Hope ERP · Customer · Delete blocked by linked records |

### Product screens

| Screen | Figma frame |
|---|---|
| Products list (with data) | Hope ERP · Products |
| Empty list | Hope ERP · Products · Empty list |
| No search results | Hope ERP · Products · No search results |
| Add product | Hope ERP · Add product |
| Edit product | Hope ERP · Edit product |
| Product details and price history | Hope ERP · Product details and price history |
| Add dated price | Hope ERP · Add dated price |
| Edit dated price | Hope ERP · Edit dated price |
| Validation errors | Hope ERP · Product · Validation errors |
| Delete confirmation | Hope ERP · Product · Delete confirmation |
| Delete blocked by linked records | Hope ERP · Product · Delete blocked by linked records |

## 2. Design system (Sprint 1)

All frames use the Sprint 1 design system.

- App shell: dark-green sidebar, top bar with breadcrumb and signed-in user with Sign out.
- Primary actions: teal button. One primary action per screen.
- Guidance panels: mint panel on the right of add and edit forms.
- Danger: red notice and red button (delete).
- Warning: amber panel (scheduled or overriding prices).
- Components to reuse: primary, secondary and danger buttons, text input, select, textarea, status pill, data table, modal with dimmed background, mint, red and amber panels.
- Spacing: use the Sprint 1 spacing tokens. Read exact values (page padding, card padding, field gaps, section gaps, sidebar width) in Figma Dev Mode on each frame.

## 3. Layout notes

- **List screens:** page title and description on the left, primary "Add" button top-right. Three summary cards, then the directory card with search box, filters and the table. Customers filter by account type and status. Products filter by category and status.
- **Customer table columns (priority order):** Customer, Contact, Account type, Status, Actions.
- **Product table columns (priority order):** Product, Current price, Effective from, Stock, Status, Actions.
- **Add and edit forms:** two-column field grid with the mint guidance panel on the right. Cancel (secondary) and Save (primary) sit bottom-right. Required fields are marked with *.
- **Customer details:** Primary contact, Address and Internal notes cards on the left. Account overview and the red "Delete this customer" card on the right.
- **Product details:** Product overview and a Current price card showing the price, its effective date and the next scheduled price. Below it, the price history table with a status pill per row (Scheduled, Current, Previous) and an Edit action.

## 4. States

| State | Behaviour |
|---|---|
| Default | Neutral input border. |
| Validation error | Red field border, a short red message under the field, and a notice at the top of the form telling the user to fix the highlighted fields. |
| Empty list | Table header stays. Centered "No customers yet" or "No products yet" message with an Add button. Summary cards show 0. |
| No search results | Search and filters stay visible with the typed value kept. "No customers found" or "No products found" message with a "Clear search and filters" button. |
| Delete confirmation | Modal over a dimmed page. Shows the record name and key details, Keep (secondary) and Delete (danger). |
| Delete blocked | Same modal. Red notice explains why nothing was deleted. Customer: has linked sales, offers "Review sales". Product: has dated prices, offers "Review price history". |
| Add and edit dated price | Modal with price amount, effective-from date and an optional reason. An amber panel appears when the date is in the future ("Scheduled") or replaces an existing price. |
| No current price | Product details show "No current price" and an empty price history. |

## 5. Validation rules

**Customer**
- Required: customer name, account type, contact name, email.
- Email must be a valid format.
- Optional: phone, address, internal notes.

**Product**
- Required: product name, SKU, category, unit of measure, opening stock, initial price, effective-from date.
- SKU must be unique.
- Opening stock cannot be negative.
- Price must be greater than zero.

**Dated price**
- Required: price amount and effective-from date.
- Price must be greater than zero.
- Currency is fixed to PHP.
- A future date is saved as Scheduled and does not change the current price until that date.
- The current price is the latest price dated today or earlier.
- On Edit product, the current price and its effective date are read-only. Prices are changed through the price history panel.

**Error messages:** short and specific, shown directly under the field, for example "Select an account type" or "Enter a price greater than zero".

## 6. Delete rules

- A customer with linked sales cannot be deleted.
- A product with linked sales or dated price history cannot be deleted until the blocking records are handled.
- Records with no links show the normal confirm dialog.
- Confirm dialogs state that the action cannot be undone.

## 7. Rights-based visibility

The mockups show the full-access view. These rules apply to every role.

| Element | Rule |
|---|---|
| Sidebar items | Show only the modules the role can open. |
| Add customer, Add product | Show only to roles that can create records. |
| Edit customer, Edit product, Add dated price, Edit dated price | Show only to roles that can edit. |
| "Delete this customer" card and Delete product | Show only to roles that can delete. Blocked-delete rules apply to every role. |
| Controls a role can't use | Hide them, don't show them disabled. The server must still refuse the action. |

## 8. Acceptance criteria

- [x] Hi-fi mockups for every customer and product screen
- [x] Consistent with the Sprint 1 design system (colors, type, components)
- [x] Handoff notes cover spacing, states, validation and rights-based visibility
