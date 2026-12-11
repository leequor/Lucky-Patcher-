# Hope Inc. ERP

Permission-aware customer, product, people, sales, payment, reporting, and audit workspace built with Next.js App Router, React, Tailwind CSS, and Supabase.

**Patchwork site:** [https://patchwork-production.vercel.app](https://patchwork-production.vercel.app) — currently serving Hope ERP.

**Business time:** Asia/Manila (UTC+8) · **Full submission acceptance:** HOLD — [remaining evidence](#verification-and-acceptance).

[Quick start](#quick-start) · [Modules](#modules-and-permissions) · [Accounts and email](#accounts-and-email) · [Verification](#verification-and-acceptance) · [Database](#database-migration-setup) · [UI references](#ui-reference) · [Team workflow](#team-workflow)

## Quick start

Use Node.js **20.9 or later**, npm, Git, and the team's provisioned Supabase development project. Database operations also require the Supabase CLI. New registrations require superadmin approval before ERP access.

From the repository root:

```bash
npm ci
cp .env.example .env.local
```

Fill in `.env.local` using the team's configuration:

| Variable | Purpose | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Public browser configuration |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public Supabase client key | Public browser configuration |
| `SUPABASE_SERVICE_ROLE_KEY` | Protected Auth administration, including administrator email changes | Server only |
| `APP_URL` | Canonical deployed HTTPS origin for password setup links | Server configuration |

Keep credentials out of Git. Never expose the service-role key through `NEXT_PUBLIC_*` or browser code. Allow the app origin's `/reset-password` URL in Supabase Auth.

Start the application:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The `/api/health/supabase` endpoint checks connectivity for the configured environment; authenticated workflows have separate verification. These steps start the app against an existing database. Use the [reviewed database runbook](docs/erp/cutover.md) for schema setup.

## Accounts and email

### Registration and approval

The registration page is available at `/register`. Registration collects **first name, last name and email only**; applicants do not choose a password or role. Each name accepts 1–50 characters, with a combined limit of 100 characters including the separating space; overlong names are rejected rather than truncated. New accounts start `pending` with password setup required. The neutral `202` response is identical for an eligible new address and an existing address; **request accepted does not mean email delivered**. The handler uses Supabase signup, so confirmation email and the later setup email are separate provider requests.

A superadmin approves or disapproves registrations from Users (`POST /api/users/[id]`). Approval saves the decision, then reserves the one-time setup request before contacting Auth. The link is published only if the account identity, version and setup state still match. Known send rejections release the matching reservation; an uncertain send requires operator inspection before another attempt. A superadmin can resend (`PUT /api/users/[id]`) only while the approved account is still pending setup. Provider acceptance is reported as `setupEmailStatus: "accepted"`, not inbox delivery. The applicant verifies the link and installs a password through `/api/users/setup/verify` and `/api/users/setup` before signing in at `/login`. Pending, disapproved and setup-incomplete accounts have no ERP access.

### Confirmation, setup and recovery email

Configure a verified **custom SMTP sender** privately in Supabase Dashboard → Authentication → Email → SMTP settings: host, port, username, password, sender address and sender name. Verify the sender/domain with the provider, keep email confirmation enabled, set the canonical `APP_URL`, and allow `<app-origin>/reset-password` in Auth redirects. Never place SMTP credentials in this README, Git or public environment variables.

Supabase's built-in sender currently allows **two emails per hour per project** across email-sending Auth endpoints and restricts recipients to the Supabase organization's authorized team addresses. ERP users are not automatically members of that organization. Upgrading the Supabase plan alone does not raise this built-in limit. Configure custom SMTP and check the effective Auth email rate limit and provider allowance; setup/recovery requests also have a default 60-second per-user cooldown. See [Supabase SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp) and [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), checked December 11, 2026.

The application surfaces sender restrictions and `429` limits without automatic resend loops. Approval can be saved while email fails; inspect Auth/provider logs and inbox/spam before an explicit resend. The December 11, 12:17 +08:00 read-only inspection confirms custom SMTP enabled with the required nonsecret settings present; the owner subsequently reported registration resolved. Full confirmation/setup/recovery inbox acceptance remains separate. The default **two-emails-per-hour limit is unrelated to the app's one-hour setup-token expiry**. Follow the [release evidence register](docs/erp/release-evidence.md) for current delivery status.

Approved registration links use **Set password** in the email subject, heading, button and setup page. Forgotten-password recovery retains **Reset password**. Both use the existing protected `/reset-password` route; the setup query changes wording, not authorization. The saved template is `supabase/templates/recovery.html`, declared in `supabase/config.toml`.

### Forgotten passwords

Users who forget their password can request a reset email at `/forgot-password` and choose a new password at `/reset-password`. In the Supabase dashboard, add the app's origin to the Auth redirect URL allow list; reset emails redirect to `<app-origin>/reset-password`. The reset form requires an active Supabase recovery session, so expired or already-used links must be requested again. Recovery captures the original account in an isolated memory session and clears URL fragments before displaying the form; another tab's login cannot change the password-update or sign-out target. Its shared stored session stays separate.

## Business timezone

Hope ERP uses **Asia/Manila (UTC+8)** for displayed timestamps, audit/catalogue/HR stamps, report generation times, sale/payment date defaults and today's validation/access checks. Protected database requests explicitly select the same timezone, and the database default is persisted as `Asia/Manila`. Existing timestamps keep their original instants; date-only business records are not shifted. Raw audit JSON remains source evidence. The fixed-target `scripts/set-erp-timezone.sql` changes configuration only and does not add migration-ledger entries.

## Modules and permissions

Ordinary users need both an enabled module and its matching permission grants. Active Admin and Superadmin roles inherit module/action access; restoration is administrator-only. Only Superadmins approve registrations, manage elevated accounts and view the Audit Log. Backend and database checks enforce these rules.

| Area | Available workflows |
| --- | --- |
| Customers | Search, payment terms, add/edit, archive and restore |
| Products | Catalogue, dated prices, physical stock counts, archive and restore |
| Human resources | Employees, departments, jobs, separation and job history |
| Sales and payments | Sale headers, whole-quantity lines, dated pricing, payments and balances |
| Reports and audit | Permission-gated reports, snapshot PDF exports and superadmin audit history |

### Customers

Users with the `customers.view` right can open the Customers page from the dashboard. The list defaults to active customers and supports searching by customer number, name, and address, payment-term filtering, and pagination. Active customer records are retrieved through the `customer_active` database view, which excludes soft-deleted records. Users need matching `customers.add`, `customers.edit`, `customers.delete`, or `customers.restore` rights to use those actions. The server checks permissions, while database policies control row access.

Customer archiving preserves the original record and related history; **its code stays reserved**. `Active (0)` means no active records match the current filters. An authorized administrator can select **All records** or **Deleted**, search the code and **Restore** that same customer. **Find existing customer** clears stale filters for that lookup; a different customer needs a different code. The archive release removes linked-sales blockers, keeps historical financial report rows and permits collection of existing debt. New sales still require an active customer. Its verified database/runtime identities are recorded below.

### Products and prices

Users with the `products.view` right can open the Products page from the dashboard. The list defaults to active products and supports searching by product code and description, unit filtering, and pagination. Active product records are retrieved through the `product_active` database view, which excludes soft-deleted records. Current prices come from the latest non-deleted `pricehist` entry effective on or before today; products without a matching row show “No price set.” Deleted product records require the appropriate restore permission.

Products support reversible archiving, explicit Active/Deleted status actions and restoration of the same product code. Archiving preserves stock, price history and sale lines. **RESTORED** identifies the last recorded restore action; it is not a third business status. **Stocks left** shows **Not counted** until an authorized administrator records a whole physical count with a reason. Subsequent counted sales allocate/release units atomically; stale counts and insufficient stock are rejected. These controls require the matching inventory migration and application release.

Users with the `products.price.view` right can expand a product's dated price history. The `products.price.add`, `products.price.edit`, and `products.price.delete` rights control price mutations independently of product edits. The `20261124180000_finish_customer_product_price_audit.sql` migration creates the current-price view, rejects duplicate active effective dates, and audits customer, product, and price-history changes with the acting user. Product creation and updates do not directly set prices; use dated price history instead.

### Employees, departments and jobs

Users with the `departments.view` right can open the Departments page from the dashboard. The module supports department code/name/description search, active and deleted status filters, pagination, and add/edit/delete/restore actions according to the matching department rights.

Users with the `jobs.view` right can open the Jobs page from the dashboard. The module supports job code/title/description search, active and deleted status filters, pagination, and add/edit/delete/restore actions according to the matching job rights.

Users with the `employees.view` right can open the Employees page from the dashboard. Employee records are standalone master records (employee number, first and last name, gender, birth date, hire date, and optional separation date) and can exist without login accounts. Login accounts are managed separately on the Users page and may optionally link to an existing employee number. The list supports search and pagination; active/deleted/all record filters and restoration are available to administrators. Users with `employees.add` can create employee records, `employees.edit` can update them, and `employees.delete` can soft-delete them. Deletion and restoration preserve employment dates. Email, role, password, and account-status fields are ignored on employee input.

The employee Job History panel records promotions, transfers, and initial assignments with an effective date, job, optional department, and salary. Matching `employees.history.view`, `employees.history.add`, `employees.history.edit`, and `employees.history.delete` rights control access to history actions.

The archive release lets authorized administrators archive employees, jobs and departments independently of retained history and sales. Restore acts on the selected master only; individually deleted history remains deleted. **Separate** records an employment end date independently of archive status. Existing dates, amounts, linked login accounts and grants are preserved. New assignments require available employees/jobs/departments, and new sales require an available salesperson. HR employee rights alone do not grant access to login-account metadata. Its matching additive migrations are installed on the authorized target.

### Sales and payments

Users with the `sales.view` right can open the Sales page from the dashboard. The page lists sales with transaction, customer, salesperson, and sale-date fields and supports transaction/customer-code search. Users with `sales.add` can create a new sale from customer and salesperson dropdowns; the database sequence generates the next `S000001`-style transaction number. The `20261204120000_create_sales_header.sql` migration creates the sale table, active view, indexes, Row Level Security policies, transaction-number function, and audit trigger.

The Sales details panel checks independent `sales.detail.view`, `sales.detail.add`, `sales.detail.edit`, and `sales.detail.delete` rights. New line items and quantity/product changes require a **positive whole-number quantity**; fractional items are rejected by shared API validation and the installed `20261211143000_whole_sale_quantities.sql` database trigger. That migration preserves existing historical quantities and totals. Unit price comes from dated product price history for the sale date; each line extension rounds to cents before totals are summed. Atomic database functions protect mutations and preserve uncertain payment attempts for an unchanged retry.

The Sales payment panel records payments against a transaction for users with `sales.add`. Payments receive a unique receipt number and require a date, positive amount, method, and idempotency key; optional references are supported. The locked payment function rejects a date before the sale or an amount above the remaining balance, while replaying the same request returns its original receipt. Existing debt can still be collected after the salesperson leaves.

Sales support active, deleted, and all status views. Users with `sales.delete` can soft-delete sales, while `sales.detail.delete` controls line-item deletion; the matching restore rights restore them. The status and updated stamp are shown with lifecycle actions. The `20261207120000_add_sale_soft_delete_restore_rights.sql` migration grants update access to the delete and restore roles.

Recorded stamps/actions/actors are displayed only when their source exists. Legacy rows without that metadata show an empty marker (`—`); the UI does not invent a creator, action or modification timestamp from unrelated dates.

### Reports and audit

Reports require the `reports.view` right plus the right for each individual report: Top Customers (`reports.topCustomers`), Product Master List (`reports.productMaster`), Top Products (`reports.topProducts`), Active Employees (`reports.activeEmployees`), All Employees (`reports.allEmployees`), Employee Job History (`reports.empJobHistory`), and Top Sales (`reports.topSales`, which also covers the transaction and customer balance reports). Module view rights such as `products.view` or `employees.view` do not grant report access on their own. Both rights are enforced in the database by the protected report projections (`20261210182000_report_projections.sql`), not only in the API. Reports provide a browser Print / Save PDF action.

Report export makes one authenticated `export=all` API request to the `STABLE` `erp_report_export` RPC from the installed `20261211142000_report_export_snapshot.sql`. All internal report pages share one database statement snapshot, retaining report, employee and salary permission checks and a 10,000,000-row cap. Normal screen pagination is unchanged; printing does not assemble independent browser snapshots. The release register records the matching runtime and bounded GET verification; earlier hosted PDF receipts retain their own source boundaries.

Only superadmin users can open the Audit Log page. The viewer supports entity, action, and entity-ID search, paginated results, and expandable JSON change details. The `20261207130000_add_audit_log_superadmin_view.sql` migration grants superadmin read access to `audit_log`.

### Customer and product search indexes

The database migration `20261122160000_customer_product_active_indexes.sql` creates the `customer_active` and `product_active` views and supporting indexes for active customer and product searches.

- Customer search indexes support customer number and customer name searches.
- Product search indexes support product code and description searches.
- Partial indexes exclude soft-deleted records.
- The migration uses conditional extension and index creation so it can be safely replayed.
- Query plans were checked using `EXPLAIN`. Customer name and product description searches used sequential scans on the small measured dataset, even though supporting indexes exist. This is a benchmark observation, not a claim that the indexes are ineffective at production scale.

## Development checks

Run the repository's Node tests, then create a production build:

```bash
npm test
npm run build
```

After building, run the production server locally with `npm start`. Database fixtures and browser suites have separate operators and environment requirements documented in the [release evidence register](docs/erp/release-evidence.md); the default Node command does not establish hosted or inbox acceptance.

### Project layout

| Path | Contents |
| --- | --- |
| `app/` | Pages, layouts and API routes |
| `app/components/` | ERP interface components |
| `app/lib/` | Shared validation, permissions, time and data helpers |
| `supabase/migrations/` | Reviewed SQL migrations |
| `supabase/templates/` | Auth email templates |
| `tests/` | Node regressions and SQL fixtures |
| `scripts/` | Cutover, verification and browser operators |
| `docs/erp/` | Runbooks, acceptance map and release evidence |

## Verification and acceptance

The application is deployed and the repository contains scoped database, import, browser, PDF, and preservation evidence. Full acceptance of the supplied Hope ERP ZIP remains **HOLD** until real confirmation/setup/recovery email delivery, the isolated paid HTTP journey, persistent Vercel Git routing, and genuine teammate/roster/ceremony/peer acceptance are evidenced. See [the release evidence register](docs/erp/release-evidence.md) for the current boundaries; passing local or synthetic checks are not a substitute for those gates.

![Evidence boundaries from references through local checks to hosted delivery and human records](docs/erp/release-evidence.svg)

| Release evidence | Recorded result |
| --- | --- |
| Deployed application source | `ecc8bd1db99ca2022029eeb1042a93c2c2f74b7e` |
| Vercel deployment | `dpl_8gYCPJZjQufX7FjXyAaXXBvKuCSH` |
| Final local Node run | **393 passed / zero failed / seven explicit skips** |
| Production build | Passed on the deployed application source |
| Promotion readback | Six checks and 16 assets verified |
| Live password pages | Setup **Set password**; recovery **Reset password** |
| Database release | **50 exact ERP migration sources / 62 ledger entries** |

The deployed release includes sitewide UTC+8, stock counts, product/customer/HR archive and restore, whole sale quantities, report snapshots, permission fixes, Sales pagination and recovery-account binding. Preservation receipts retain the original/imported records and financial totals. The **122-case three-role browser sweep** retains its earlier build boundary; later checks do not imply a repeated full sweep. Documentation-only commits do not change the deployed application identity.

## Database Migration Setup

For the authorized Hope target, use the [reviewed cutover runbook](docs/erp/cutover.md) rather than the generic Supabase migration commands. Stock `supabase db push` is not interchangeable with the preserved migration ledger.

Read-only preflight:

```bash
node scripts/erp-cutover.mjs --preflight
```

### Rollback rehearsal and apply

Run the reviewed rollback rehearsal first; it exercises transactional changes and rolls them back, so it is separate from the read-only preflight:

```bash
node scripts/erp-cutover.mjs --dry-run
```

Apply only with the exact verified rollback receipt and the required operator authorization:

```bash
node scripts/erp-cutover.mjs --apply --receipt <exact-verified-receipt.json>
```

For later reference-workflow, password-setup and archive releases, use their dedicated operators and exact receipts described in the runbook. The authorized target already has the installed release recorded above; these commands are operator instructions, not a request to reapply it. Do not run `npm run db:migrate` against the shared Hope target; it bypasses the preserved-ledger safeguards.

### Migration Guidelines

- Store migration scripts in `supabase/migrations/`.
- Use unique timestamp-based filenames, such as `20261026120000_example_change.sql`.
- Review migration SQL before applying it.
- Use the exact-target operator and an independently reviewed receipt for shared-target changes.
- Keep database schema creation and sample data in their assigned tasks.
- Never commit passwords, service-role keys, or other secrets.

### Database Performance Report

The Sprint 2 database search and index performance measurements are documented in [DBA Performance Report](docs/DBA-PERFORMANCE-REPORT.md).

The report includes:

- Customer, product, and price-history query benchmarks.
- EXPLAIN ANALYZE execution plans.
- Index tuning and verification results.
- Before-and-after performance measurements.

### Demo Data Setup

The project includes a reusable demo data seed script at
`supabase/seed.sql`.

The script inserts:

- 5 demo customers
- 5 demo products
- 2 dated price history records per product

#### Running the Demo Seed

1. Create a **disposable local/test database** and rebuild it with the reviewed migration chain.
2. Verify that its target is disposable and that the `D9001`–`D9005` customer codes and `DM9001`–`DM9005` product codes are not real records.
3. Inspect `supabase/seed.sql`, its target schema, constraints and the database's current data before running it there.
4. Run the SQL only on that confirmed disposable target, then read back the expected codes and prices. Keep seed execution separate from production acceptance.

The seed uses dedicated demo record codes and `ON CONFLICT DO NOTHING` to skip existing keys. That makes compatible disposable replays repeatable; it does **not** establish target safety, identical existing values, authorization or compatibility with every database version. A colliding code can remain different from the example while related price inserts still target it. Do not run this seed through the shared production Dashboard or use it as the preserved-reference import operator.

Expected demo records:

- 5 customers
- 5 products
- 10 price history records

The script contains no delete or overwrite statements, but inserts can invoke database constraints and audit triggers. Production/reference data follows the separately reviewed [cutover runbook](docs/erp/cutover.md) and exact-target receipts.

<a id="ui-reference"></a>

## UI/UX reference — Hope ERP

The expandable screens below are **historical design/mockup references**, retained with their original descriptions and images. Their field lists, navigation, approval roles, stamps and sample values describe the designs, not a claim that every depicted feature exists in the current source or deployed application. In particular, current registration uses separate first/last names, employee records are separate from login accounts, and actual report access follows the rights described above. Use the release register for implemented/tested/deployed evidence. Expand a section to view its screens; open an image to view it full size.

<details>
<summary><strong>UI/UX reference — Hope ERP</strong> (click to open)</summary>
<br>

### Overview

<details>
<summary><strong>01 · Landing, roles & dashboard</strong> — 3 screens</summary>

#### Landing
<img width="2003" height="1080" alt="Hope ERP · Landing" src="https://github.com/user-attachments/assets/e995e488-88ad-48b7-ab73-f2015bae8642" />


#### About and roles
<img width="2003" height="1080" alt="Hope ERP · About and roles" src="https://github.com/user-attachments/assets/87a8a2af-425b-46bb-af6c-f65f215a789a" />

#### Dashboard
<img width="2003" height="1080" alt="Hope ERP · Dashboard" src="https://github.com/user-attachments/assets/d4871ba1-4925-403c-a0a9-640c2f374a6e" />

</details>

### Authentication & access

<details>
<summary><strong>02 · Sign in, registration & password recovery</strong> — 6 screens</summary>

#### Sign in
<img width="2003" height="1080" alt="Hope ERP · Sign in" src="https://github.com/user-attachments/assets/a57ddb63-f9d7-4194-ba47-fdf668bf702a" />

#### Register
<img width="2003" height="1080" alt="Hope ERP · Register" src="https://github.com/user-attachments/assets/05f682d5-ac3f-4674-8c9f-4448080b844a" />

#### Forgot password
<img width="2003" height="1080" alt="Hope ERP · Forgot password" src="https://github.com/user-attachments/assets/94d6a91b-bb13-4d12-9116-1dfbb370f175" />

#### Password reset — Awaiting approval
<img width="2003" height="1080" alt="Hope ERP · Password reset · Awaiting approval" src="https://github.com/user-attachments/assets/711c58bf-7f62-46f0-aa1e-c339d53654d1" />

#### Password reset — Approved
<img width="2003" height="1080" alt="Hope ERP · Password reset · Approved" src="https://github.com/user-attachments/assets/0d05a062-31a9-48ef-9cb8-2481f8f1a08d" />

#### Password reset — Complete
<img width="2003" height="1080" alt="Hope ERP · Password reset · Complete" src="https://github.com/user-attachments/assets/97dbd86a-86ac-43bb-bbd8-904a26591d3e" />

</details>

<details>
<summary><strong>03 · Account approvals</strong> — 2 screens</summary>

#### Superadmin
<img width="2003" height="1080" alt="Hope ERP · Account approvals · Superadmin" src="https://github.com/user-attachments/assets/3b9175ba-94a7-408a-bc17-5ec8aed74b0e" />

#### Admin
<img width="2003" height="1080" alt="Hope ERP · Account approvals · Admin" src="https://github.com/user-attachments/assets/fc515b38-ac84-49ca-b43e-95a79e49d041" />

</details>

### Workspace

<details>
<summary><strong>04 · Products, human resources & sales</strong> — 3 screens</summary>

#### Products
<img width="2003" height="1080" alt="Hope ERP · Products" src="https://github.com/user-attachments/assets/5a42d79a-22d5-40f3-a954-d7043cf4433f" />

#### Human resources
<img width="2003" height="1080" alt="Hope ERP · Human Resources" src="https://github.com/user-attachments/assets/25312d7b-9e5f-4628-9ad1-0e189205961b" />

#### Sales
<img width="2003" height="1080" alt="Hope ERP · Sales" src="https://github.com/user-attachments/assets/7e814984-4f5a-470c-85bd-e28bb8678ae7" />

</details>

<details>
<summary><strong>05 · User management</strong> — 2 screens</summary>

#### Superadmin
<img width="2003" height="1080" alt="Hope ERP · User Management · Superadmin" src="https://github.com/user-attachments/assets/8a190510-0710-493d-81a0-76d53ffe1538" />

#### Admin
<img width="2003" height="1080" alt="Hope ERP · User Management · Admin" src="https://github.com/user-attachments/assets/829950f0-def7-495d-af67-2cf8c8a785ff" />

</details>

### Customer Relations

<details>
<summary><strong>06 · Customer management</strong> — 5 screens</summary>

**Scope:** Customer list, search and filters, add/edit forms,
customer details, and delete confirmation.

#### Customer list
<img width="2003" height="1080" alt="Hope ERP · Customers" src="https://github.com/user-attachments/assets/b6365c92-408e-402a-b88c-4d7bae2d9f11" />

#### Add customer
<img width="2003" height="1080" alt="Hope ERP · Add customer" src="https://github.com/user-attachments/assets/8a5fba22-60ae-4da5-b901-f6c09c3c2a07" />

#### Edit customer
<img width="2003" height="1080" alt="Hope ERP · Edit customer" src="https://github.com/user-attachments/assets/399ee34f-4057-44aa-9504-536a5de25a92" />

#### Customer details
<img width="2003" height="1080" alt="Hope ERP · Customer details" src="https://github.com/user-attachments/assets/1566f7ce-366a-442b-9b1d-a33de354344c" />

#### Delete customer confirmation
<img width="2003" height="1080" alt="Hope ERP · Delete customer confirmation" src="https://github.com/user-attachments/assets/1a8ebee3-41cd-4a7a-9309-3d157c4b30d1" />

</details>

### Product management & price history

<details>
<summary><strong>07 · Product management</strong> — 5 screens</summary>

**Scope:** Product details with price history, add/edit product forms,
and add/edit dated price dialogs with scheduled-price handling.

#### Product details and price history
<img width="2003" height="1080" alt="Hope ERP · Product details and price history" src="https://github.com/user-attachments/assets/3905b9ab-46b5-417c-a2c0-4872a982994a" />

#### Add product
<img width="2003" height="1080" alt="Hope ERP · Add product" src="https://github.com/user-attachments/assets/0ebf1a19-a2af-431c-87b0-626fb3fffee5" />

#### Edit product
<img width="2003" height="1080" alt="Hope ERP · Edit product" src="https://github.com/user-attachments/assets/59f2a3ef-091d-45d3-b1b8-e7426675dcca" />

#### Add dated price
<img width="2003" height="1080" alt="Hope ERP · Add dated price" src="https://github.com/user-attachments/assets/0fca8f1f-04ec-4f75-bd1a-1da2a8565a5d" />

#### Edit dated price
<img width="2003" height="1080" alt="Hope ERP · Edit dated price" src="https://github.com/user-attachments/assets/57789ce4-b6ab-453d-a497-519e9c5462d9" />

</details>

### Empty, error and confirm-delete states
<details> 
<summary><strong>08 · Customer and product states</strong> — 9 screens</summary>

**Scope:** Empty and no-results states for the customer and product lists (searches for “Northwind” and “wireless keyboard”), validation errors on the Add customer and Add product forms, a delete confirmation for a product with no linked records, and blocked-delete dialogs when a customer has linked sales records or a product has linked dated prices.

#### Customers · Empty list
<img width="2003" height="1080" alt="Hope ERP · Customers · Empty list" src="https://github.com/user-attachments/assets/15909f0d-408b-40db-a0be-f48bb00981a3" />

#### Customers · No search results
<img width="2003" height="1080" alt="Hope ERP · Customers · No search results" src="https://github.com/user-attachments/assets/e4fd0f14-9217-4def-b396-a16a5ee3ccaa" />

#### Products · Empty list
<img width="2003" height="1080" alt="Hope ERP · Products · Empty list" src="https://github.com/user-attachments/assets/b0402b56-6712-4e3d-914f-608cdca01dbe" />

#### Products · No search results
<img width="2003" height="1080" alt="Hope ERP · Products · No search results" src="https://github.com/user-attachments/assets/eceb4e70-59f4-47d0-93ac-7cf00fb08f94" />

#### Customer · Validation errors
<img width="2003" height="1080" alt="Hope ERP · Customer · Validation errors" src="https://github.com/user-attachments/assets/d3e25c11-d5ac-439b-8bfa-813710d12ba2" />

#### Product · Validation errors
<img width="2003" height="1080" alt="Hope ERP · Product · Validation errors" src="https://github.com/user-attachments/assets/a07938d0-46e2-4a5d-9c84-d60aaade3872" />

#### Customer · Delete blocked by linked records
<img width="2003" height="1080" alt="Hope ERP · Customer · Delete blocked by linked records" src="https://github.com/user-attachments/assets/9f8511ad-aa35-4902-81ad-18840c336bc2" />

#### Product · Delete confirmation
<img width="2003" height="1080" alt="Hope ERP · Product · Delete confirmation" src="https://github.com/user-attachments/assets/ac149257-216a-4d53-b80a-3ac4d66aa72e" />

#### Product · Delete blocked by linked records
<img width="2003" height="1080" alt="Hope ERP · Product · Delete blocked by linked records" src="https://github.com/user-attachments/assets/480e6492-6d82-42bb-87a7-acf173c25e80" />

</details>

### Department and job screens
<details>
<summary><strong>09 · Department and job screens</strong> — 6 screens</summary>

**Scope:** Human Resources department and job screens. The Departments list has summary cards and a department directory with search, a status filter and the columns Department, Code, Department lead, Employees, Status and Actions. The Add department and Edit department forms cover department name, code, lead, status, description and parent department. The Jobs list has summary cards and a job catalog with search, department and status filters. The Add job and Edit job forms cover job title, code, department, grade, reports to, status, responsibilities and employment type. Each form has a "Before you save" guidance panel.

#### Departments
<img width="2003" height="1080" alt="S3 · Day 2 · Departments" src="https://github.com/user-attachments/assets/f3a29cec-8eeb-46bb-9065-8d10e622251c" />

#### Add department
<img width="2003" height="1080" alt="S3 · Day 2 · Add department" src="https://github.com/user-attachments/assets/8851a4f8-ed54-44a9-af89-f4efd57c5709" />

#### Edit department
<img width="2003" height="1080" alt="S3 · Day 2 · Edit department" src="https://github.com/user-attachments/assets/6586a542-ec04-48d1-8504-821651cf446b" />

#### Jobs
<img width="2003" height="1080" alt="S3 · Day 2 · Jobs" src="https://github.com/user-attachments/assets/a0398bee-3cb4-4ffb-a8b0-8bdabd136e64" />

#### Add job
<img width="2003" height="1080" alt="S3 · Day 2 · Add job" src="https://github.com/user-attachments/assets/4e33f307-810c-47eb-a419-86956deab19d" />

#### Edit job
<img width="2003" height="1080" alt="S3 · Day 2 · Edit job" src="https://github.com/user-attachments/assets/69b297b7-fbc3-4f92-a5a8-e74ea89b4582" />

</details>

### Employee and job history screens
<details>
<summary><strong>10 · Employee and job history screens</strong> — 6 screens</summary>

**Scope:** Human Resources employee screens and the job history timeline. The Employees list has summary cards (total employees, active employees, departments) and an employee directory with search by name, employee ID or email, department and status filters, pagination and the columns Employee, Department, Job title, Status and Actions (View profile, Edit). The Add employee form creates an employee record and their first job assignment: first and last name, work email and phone number, department then job title, employment type, start date, manager and office location, with an "Initial job assignment" guidance panel. The Employee profile has an Overview tab with contact details and employment details, a latest job change banner and a "View full timeline" action. The Edit employee profile form updates contact details, employment type, status, manager and office location. Department and job are read-only there, because promotions and transfers are recorded as dated changes in job history. The Employee job history screen lists assignments newest first with Current and Past states, plus a current assignment panel and an "Add job change" action. The Job timeline components frame documents the reusable timeline event and its Current, Past, Scheduled and Empty states.

#### Employees
<img width="2003" height="1080" alt="S3 · Day 3 · Employees" src="https://github.com/user-attachments/assets/1aa128e1-dda7-417b-925e-e522151113e3" />

#### Add employee
<img width="2003" height="1080" alt="S3 · Day 3 · Add employee" src="https://github.com/user-attachments/assets/91f12925-57b9-4350-9f79-df45f4756ab5" />

#### Employee profile
<img width="2003" height="1080" alt="S3 · Day 3 · Employee profile" src="https://github.com/user-attachments/assets/37b9e059-f349-47ee-9435-77cdbf70b93e" />

#### Edit employee profile
<img width="2003" height="1080" alt="S3 · Day 3 · Edit employee profile" src="https://github.com/user-attachments/assets/deeaed47-b19a-4f7e-af6e-f3d982432697" />

</details>

### Job timeline screens
<details>
<summary><strong>11 · Job timeline screens</strong> — 2 screens</summary>

**Scope:** The job timeline component and the Employee job history screen that uses it. The Employee job history screen shows an employee's assignments newest first, with Current and Past states, each showing the job title, date range, department, grade and change reason. A current assignment panel shows the active role, department, grade, employment type and effective date. An "Add job change" action records a promotion, transfer or reassignment with an effective date and change reason, and past entries stay visible. The Job timeline components frame documents the reusable timeline event: its anatomy (job title and state, effective date or date range, department, grade and change reason), its four states (Current, Past, Scheduled and Empty) and its editable properties (Role, Date and Detail as text, State as a variant).

#### Employee job history
<img width="2003" height="1080" alt="S3 · Day 4 · Employee job history" src="https://github.com/user-attachments/assets/628cb237-ab27-469d-a735-e18180bee86a" />

#### Job timeline components
<img width="2003" height="1080" alt="S3 · Day 4 · Job timeline components" src="https://github.com/user-attachments/assets/d1d0da23-a00c-4147-b7ed-8fede8d362ff" />

</details>

### Sales screens
<details>
<summary><strong>12 · Sales entry and line items</strong> — 5 screens</summary>

**Scope:** Sales screens for entering a sale and reviewing sales. The Sales directory has Sales, Payments and Customer balances tabs, summary cards (total sales, payments received, outstanding balance) and a directory with search by sale number or customer, a date filter and a payment status filter. Its columns are Sale / date, Customer, Total, Paid, Balance, Status (Paid, Partially paid) and Action (View), with pagination. The New sale screen has a sale information form (customer, sale date, customer reference, notes), a line items table (product, quantity, unit price, line total, remove) and a sale summary with line item count, units, total in PHP and Save sale and Cancel buttons. Its empty state shows "Start with a product" with an "Add line item" action and a disabled Save sale button. The filled state shows two line items and the calculated total. The validation state shows a message above the table and a highlighted quantity field when a quantity is zero, and Save sale stays disabled. The Sale details screen shows a partially paid sale with its line items, payment history and a sale balance (sale total, previously paid, amount due) with "Record payment" and "View customer balance" actions.

#### Sales directory
<img width="2003" height="1080" alt="S4 · UIX-01 · Sales directory" src="https://github.com/user-attachments/assets/fda4fd83-09bd-48c7-9442-763036b04e9f" />

#### New sale · Empty
<img width="2003" height="1080" alt="S4 · UIX-01 · New sale · Empty" src="https://github.com/user-attachments/assets/891b2a43-2e65-4365-b3c4-9e866545a12b" />

#### New sale · Line items
<img width="2003" height="1080" alt="S4 · UIX-01 · New sale · Line items" src="https://github.com/user-attachments/assets/9338636a-ead1-4a9b-871b-be1eb3722fc0" />

#### New sale · Validation
<img width="2003" height="1080" alt="S4 · UIX-01 · Sale validation" src="https://github.com/user-attachments/assets/4266b51b-b7bb-4cda-946c-e5f95201c932" />

#### Sale details · Partial payment
<img width="2003" height="1080" alt="S4 · UIX-01 · Sale details · Partial payment" src="https://github.com/user-attachments/assets/581b0b2b-f9ec-4064-a613-1d3df01d4963" />

</details>

### Payment and balance screens
<details>
<summary><strong>13 · Payment and balance screens</strong> — 5 screens</summary>

**Scope:** Screens for recording payments and tracking customer balances. The Record payment form applies a payment to a sale. It has a read-only customer, a sale selector that shows the balance, payment amount in PHP, payment date, payment method, payment reference and notes. A sale balance panel shows the sale total, previously paid amount, amount due and payment status, and an "After this payment" panel previews the new balance before recording. The validation state shows a payment that exceeds the balance: the amount field turns red with a message stating how much it exceeds the balance, the Record payment button is disabled, and a "Payment not applied" panel asks for an amount within the outstanding balance. The Payment recorded screen confirms the payment with a receipt (payment number, customer, sale, date, method, reference, recorded by, amount and notes), the remaining sale balance, a reconciliation of previous and current payments, and "View sale" and "Back to sales" actions. The Customer balances tab has summary cards (total sales, payments received, outstanding balance) and a "Balances by customer" table with search by name or ID, an "As of" date filter and a balance filter. Its columns are Customer, Total sales, Paid, Balance, Status (Outstanding, Settled) and Action (View statement), with pagination. The Customer statement shows an account activity table (date, activity and reference, sale, payment, running balance) with a date range filter, an activity filter and a closing balance. An open sale panel offers "Record payment" and "View sale", and a customer contact card sits below.

#### Record payment
<img width="2003" height="1080" alt="S4 · UIX-02 · Record payment" src="https://github.com/user-attachments/assets/199d037c-c2d6-4945-a17a-b6f7123890b0" />

#### Payment validation
<img width="2003" height="1080" alt="S4 · UIX-02 · Payment validation" src="https://github.com/user-attachments/assets/672ad552-3ee3-4a88-bac0-4842fe8f82f7" />

#### Payment recorded
<img width="2003" height="1080" alt="S4 · UIX-02 · Payment recorded" src="https://github.com/user-attachments/assets/4d6ccd4a-5bd5-434d-af80-f7e0638fdc2b" />

#### Customer balances
<img width="2003" height="1080" alt="S4 · UIX-02 · Customer balances" src="https://github.com/user-attachments/assets/138f1583-07fe-4292-a656-2be070ea0f99" />

#### Customer statement
<img width="2003" height="1080" alt="S4 · UIX-02 · Customer statement" src="https://github.com/user-attachments/assets/19a76b43-6998-480e-9690-7fb665cbeafb" />

</details>

### Report screens and audit log
<details>
<summary><strong>14 · Report screens and audit log</strong> — 9 screens</summary>

**Scope:** Seven desktop report views, a print layout and the audit log viewer. Every report page has a side list of the seven reports, a "Report scope" panel, a record count and a "Print / Save as PDF" button. Product Master List shows catalog code, description, unit and current unit price. Active Employees and All Employees show name, email, role, service date and status, and All Employees includes inactive records. Employee Job History shows recorded assignments by effective date with job, department, action and salary. Top Customers, Top Products and Top Sales rank by revenue or transaction total and have start date, end date and Top N filters (default 10) with a "Reset filters" action. The Print / Save as PDF layout shows the report title, date range, filters, results table and record count without the app sidebar or buttons. The Audit Log is superadmin only and read-only: it has search, entity type and action filters, a newest-first table (timestamp, entity, entity ID, action, actor, details) and an expandable row that shows the before and after values of a change.

#### Product Master List
<img width="2003" height="1080" alt="S4 · UIX-03 · Product Master List" src="https://github.com/user-attachments/assets/9d6d3be1-83b7-4912-b0a3-1e306e1fd026" />

#### Active Employees
<img width="2003" height="1080" alt="S4 · UIX-03 · Active Employees" src="https://github.com/user-attachments/assets/3bad42aa-c484-4dca-a10a-015700cb2845" />

#### All Employees
<img width="2003" height="1080" alt="S4 · UIX-03 · All Employees" src="https://github.com/user-attachments/assets/a63b66cb-3ddb-450b-ae6e-8ad3f7d6f94b" />

#### Employee Job History
<img width="2003" height="1080" alt="S4 · UIX-03 · Employee Job History" src="https://github.com/user-attachments/assets/e4a8e49f-8224-40e7-bf54-b36c48382b2b" />

#### Top Customers
<img width="2003" height="1080" alt="S4 · UIX-03 · Top Customers" src="https://github.com/user-attachments/assets/36aa56cf-f5e3-4cb5-8e33-25e4ec5a34b4" />

#### Top Products
<img width="2003" height="1080" alt="S4 · UIX-03 · Top Products" src="https://github.com/user-attachments/assets/fbad529b-ed96-406d-834c-93a88fbc4b8c" />

#### Top Sales
<img width="2003" height="1080" alt="S4 · UIX-03 · Top Sales" src="https://github.com/user-attachments/assets/e6bbc0b7-773f-4545-9209-4e27ae4482ba" />

#### Print / Save as PDF
<img width="1020" height="1080" alt="Save as PDF" src="https://github.com/user-attachments/assets/f8c54601-67b7-404b-8ac5-2fcd49b1f4c4" />

#### Audit Log
<img width="2003" height="1080" alt="S4 · UIX-03 · Audit Log" src="https://github.com/user-attachments/assets/b4142014-2cb3-46c8-a02f-3ba90f44f7e4" />

</details>

</details>



## Team workflow

1. Pick an issue on the project board and move it to In Progress
2. Create a branch (never work on main)
3. Open a PR and write "Closes #<issue number>"
4. A teammate reviews it (1 approval required)
5. Merge after approval, and the card moves to Done

## Rules

- Never commit keys, passwords, or .env files
- Nobody approves their own PR
<img width="498" height="333" alt="angry-cat-meme-cat" src="https://github.com/user-attachments/assets/8899ccef-9f30-4d45-81d4-affbd527bd0a" />
