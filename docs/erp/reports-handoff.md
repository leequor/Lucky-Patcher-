# Reports integration handoff

Branch: `feat/erp-reports-20261210`. Baseline: `46e387a`.

## Permission contract (fixed for integration)

Every report requires **`reports.view` AND its individual code**. Active administrators may access every report through the access agent's authoritative `public.erp_has_right(p_code text)`. Underlying customer/product/employee/sales grants do not substitute for a report grant.

| Existing API report ID | Exact individual permission code | Required report |
| --- | --- | --- |
| `top-customers` | `reports.topCustomers` | Top Customers by Sales |
| `products` | `reports.productMaster` | Product Master List with current prices |
| `top-products` | `reports.topProducts` | Top Products by Sales Amount |
| `employees-active` | `reports.activeEmployees` | Active Employees (no separation date) |
| `employees-all` | `reports.allEmployees` | All Employees (including separated, excluding deleted) |
| `employee-history` | `reports.empJobHistory` | Employee Job History, selected employee |
| `top-sales` | `reports.topSales` | Top Sales transactions, including salesperson |

The reference does **not** define a Top Employees report. Customer balances are a separate sales requirement, preserved as `balances-transactions` / `balances-customers` views using `reports.view` + `reports.topSales`; they do not add permission codes to the 36-action catalogue.

Sources: `asd.html` lines 3190–3518; extracted `Hope_Inc_ERP_Student_Guide.pages.txt` section 3.7; `HOPE_Sprint_Task_Plan_revised.xlsx.cells.txt` S4-DEV-04/05/06, S4-DBA-03, S4-TST-03.

![Report request and permission flow](reports-flow.svg)

## Implementation and verification

Implemented within report routes, helpers, components, tests, this handoff and forward migration `supabase/migrations/20261210182000_report_projections.sql`. The existing `/reports` page still renders `ReportList`, now with all seven reports and the two balance views. The previously unreachable ranking component re-exports this same screen. No global/layout/home/shared registry edits. No installs, builds, servers, browser, PGlite, hosted writes, push, merge, PR or deployment. Targeted Node checks ran serially with `--max-old-space-size=128`.

Integration dependencies: apply access-agent migrations defining `public.erp_has_right(text)`, HR's `20261210174000_hr_employment_history_guards.sql` master/history migration and sales' `20261210180000_sales_atomic_money_and_reads.sql` employee-link migration before the report migration. This branch will not redefine those shared authorities.

## API and SQL contracts

`GET /api/reports/access` authenticates using the existing `getUserRights(request, { view: 'reports.view' }, 'Reports')` contract, then reads `erp_report_permissions()`. Response: `{ canViewReports: boolean, reports: string[] }`, with report **IDs** from the table above. An empty set returns `200` with `canViewReports: false`. Authentication/configuration failures retain `401` / `503`; unavailable report RPC fails closed. The dashboard integration should use this endpoint to decide Reports visibility, and avoid overwriting visibility from concurrent product/employee access requests.

`GET /api/reports?report=<id>&limit=10&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&employeeId=<id>&page=1&pageSize=100` calls exactly one data RPC:

```text
erp_report_data(
  p_report text,
  p_start_date date = null, p_end_date date = null,
  p_top_n integer = 10, p_employee_id text = null,
  p_offset integer = 0, p_page_size integer = 100
)
```

Returns `{ report, title, rows, total, filters, generatedAt, sourceDate, salaryVisible, employee }`. `filters` are the validated request values, `total` counts the report's matching records (capped at Top N for rankings), `generatedAt` and `sourceDate` come from the database statement. Dates are optional and inclusive. Real calendar dates (including leap days), ascending date range, whole-number Top N `1–100`, page `1–100000`, page size `1–100`, and nonduplicate filters are validated before data access. History requires an employee ID. Missing/invalid filters return `400`; denied report rights return `403`. SQL repeats authorization and bounds so direct RPC cannot bypass the route. Requests and responses use `private, no-store`.

`GET /api/reports/employees?search=<literal substring>&page=1` calls `erp_report_employee_options(p_search text = '', p_offset integer = 0, p_limit integer = 50)`. This is independently authorized by `reports.view` + `reports.empJobHistory`. It returns `{ rows: [{ id, code, name }], total, page, pageSize: 50 }`. Search is at most 100 characters, matched literally (no wildcard interpolation). Dropdown pages are bounded; the screen offers name/code search and previous/next results, without fetching all employees. Preserve the returned ID when requesting history.

| Report | Row fields and semantics |
| --- | --- |
| `top-customers` | `code`, `name`, `saleCount`, `revenue`; active customers ranked by total active sale-line amounts, then customer code. |
| `products` | `code`, `description`, `unit`, `unitPrice`, `priceEffectiveDate`; active products, code order; latest nondeleted `pricehist` row effective on/before database `CURRENT_DATE`; absent price is `null`, zero stays zero. |
| `top-products` | `code`, `name`, `quantity`, `revenue`; active products and sale lines, summed quantity and amount; revenue descending, then product code. |
| `employees-active` / `employees-all` | `id`, `employeeCode`, `name`, `firstName`, `lastName`, `gender`, `birthDate`, `serviceDate`, `separationDate`; excludes deleted records; active additionally requires **no separation date**. All includes separated staff. No email, account role/status or salary. |
| `employee-history` | `id`, `effectiveDate`, `jobCode`, `jobTitle`, `departmentCode`, `departmentName`, `action`; effective date descending then ID; only selected employee and nondeleted history. Salary key is omitted unless `erp_has_right('employees.history.view')` is true. Active admins obtain this via the same authority. |
| `top-sales` | `transaction`, `saleDate`, `customerCode`, `customerName`, `employeeName`, `total`, `paid`, `balance`; active transactions, total descending then transaction ID. Missing/deleted names remain `null` and render as unavailable, rather than querying hidden records. |
| `balances-transactions` | Same fields as Top Sales, balance descending then transaction; paginated. |
| `balances-customers` | `customerCode`, `customerName`, `saleCount`, `total`, `paid`, `balance`; active customers, balance descending then code; paginated. |

Staff reports and selector use **only `public.employee`** (`empno`, `firstname`, `lastname`, `gender`, `birthdate`, `hiredate`, `sepdate`, `is_deleted`). Login-account rows are never employee report rows, including accounts with names/dates but no master record. Hire/separation dates come from the employee master, not account state. Option/request IDs are plain **`empno` text**, `1–20` letters/digits/underscore/hyphen, matching the HR contract. Account blocking/deletion does not remove a real employee from the master report. This implements acceptance R03/R04.

History reads HR's canonical **`public.jobhistory(empno, id, jobcode, effdate, salary, deptcode, action, is_deleted)`**, filtered directly by the selected `empno`. An employee without a login can therefore have a real report/timeline. HR's forward migration adds compatibility `id`/`action` and copies only explicitly linked `employee_job_history` rows while preserving old UUIDs. Reports do not copy, invent or reassign legacy rows; unmatched profile history remains an HR migration reconciliation matter. This contract was read directly from HR's updated handoff and migration. Do not reintroduce auth users as employee rows or replace master history with profile history during integration.

Top Sales and transaction balances resolve salesperson names from **`sale.salesperson_empno -> employee.empno`**, added by the sales agent; old `sale.salesperson_id -> users.empno -> employee.empno` links remain a fallback. No auth-user name/email substitutes for a missing employee. This supports employees without accounts and keeps employment independent from account state.

Money is computed in PostgreSQL `numeric` from **persisted `sale_detail.unitprice`**, matching existing sale detail/payment APIs. It is returned as decimal text, then formatted without converting to floating point. Sale totals include all nondeleted lines on active transactions even when a product is later deleted, to preserve historical financial totals; deleted product identities are excluded from product rankings. Payments are aggregated independently before joining sale totals, so multiple lines and payments cannot multiply one another. Balance is total minus all current nondeleted payments; date filters restrict the **sale date**, not a historical payment-as-of date. Later product price changes do not reprice existing sales.

The two internal `security_invoker` projection views have all privileges revoked from PUBLIC/anon/authenticated. Only the authenticated, permission-checking report functions can expose report data. They use `SECURITY DEFINER`, fixed empty search paths and explicit fields. They do not grant access to raw tables or broaden existing RLS policies.

## Requirement coverage

- S4-DEV-04: Product Master, Active Employees, All Employees, selected Employee Job History, independent report grants, native print/PDF.
- S4-DEV-05: Top Customers, Top Products and Top Sales are reachable within `/reports`, with inclusive date range, bounded Top N and deterministic ordering.
- S4-DEV-06: transaction/customer balance views stay available under Top Sales permission without new catalogue entries.
- Privacy: ordinary report grants do not expose history salary; deleted staff/products/customers/history are excluded or their names suppressed as appropriate. Empty, error, denied and loading states are explicit.
- Print: the report component's own print CSS hides controls and the actual integration shell classes (`shell-sidebar`, `shell-topbar`, dialogs), removes scroll clipping, repeats table headings, avoids splitting rows and uses landscape pages. It prints the actual report title, applied filters, selected employee, generated/source date and page indicator. Nonranking reports are paginated; **print/PDF covers the displayed page**, stated beside pagination. Top N reports fit within the selected N. Print is disabled for loading/error results.

## Checks completed

```powershell
node --max-old-space-size=128 --test --test-concurrency=1 tests/report-ranking.test.mjs tests/report-format.test.mjs tests/report-contracts.test.mjs
```

Result: **14/14 passed**, 0 failures. The new contract tests exercise actual report/access route bodies with import-level stubs (no Supabase network/server): all seven IDs plus balances, module-and-specific permissions, raw-module denial, authentication/permission failures, bounded RPC arguments, impossible dates, employee validation/options, duplicate filters, missing/zero/large money values, salary-column boundaries and SQL source guardrails. SQL source checks are **not database execution**. The existing report-format and report-ranking regression checks also pass.

JSX/route/access syntax parsed successfully using the already installed Next Babel parser in the primary worktree (no build/installation):

```powershell
node --max-old-space-size=128 -e "const { parser } = require('C:/Users/nekoc/.local/share/opencode/worktree/4a74c0/hope-erp-design-20261210/node_modules/next/dist/compiled/babel/bundle.js'); const fs = require('node:fs'); const babelParser = parser(); for (const file of ['app/components/report-list.js','app/components/report-rankings.js','app/api/reports/route.js','app/api/reports/access/route.js','app/api/reports/employees/route.js','app/lib/report-access.js']) { babelParser.parse(fs.readFileSync(file,'utf8'), {sourceType:'module',plugins:['jsx']}); console.log('Syntax OK: '+file); }"
```

`git diff --check` also passes. An initial source-guard assertion incorrectly matched the words “grant SELECT” in a SQL comment; it now ignores comment lines. An initial syntax command used the compiled parser factory as a parser object; the corrected `parser().parse` command above passed. Neither failure required application changes.

## Required integration verification (not performed here)

1. Apply the access-agent, HR master/history and sales employee-link migrations first, then `20261210182000_report_projections.sql` in an authorized database environment. The baseline already relies on legacy employee/customer/product/price tables not created by this branch; HR adds canonical history UUID/action fields, and sales adds `sale.salesperson_empno`. Confirm migration application against the portable prerequisites; no database/PGlite was started here.
2. Under authenticated identities, execute each report RPC with module-only, specific-only, module+specific, inactive admin and active admin cases. Expect SQLSTATE `42501` for missing/disabled grants. Confirm the shared `erp_has_right` recognizes the seven exact codes and `employees.history.view`.
3. Verify report-only users can read their permitted projection despite no underlying module grants; direct SELECT on either internal view and unrelated report RPCs must fail. Verify the salary key is absent without history-view permission and present for authorized history viewers/admins. Check master employees with/without account links, exclude an account without employee master data, and check separated/deleted employee filters. Confirm `jobhistory.empno` selection for an employee with no auth account.
4. Use fixtures with two active sale lines and two payments, a deleted detail/payment, a zero-valued line and a later price-history change. Compare report totals to sale/payment APIs. Check boundaries on the first/last day, deterministic ties and N=1/100. Compare customer/product/sale totals when all corresponding entities are active; deleted entity names must stay hidden.
5. Primary agent should integrate `/api/reports/access` into home/session/navigation report visibility. Recheck this after its concurrent-effect fix. No changes to those primary-owned files are included here.
6. Once resources allow, open `/reports` for each permission combination, use selector search/pagination, switch reports during loading, submit invalid/valid filters, and inspect desktop/mobile layouts and native print/PDF. Ensure printed content is unclipped, controls/shell are hidden, repeated headings remain readable, applied filters/source date match, and only displayed-page rows are printed. No rendered-browser or physical PDF inspection has been claimed.

Concrete fixture values, expected rankings/balances, rights cases and harness requirements are in [report-sql-fixtures.md](report-sql-fixtures.md). This covers acceptance-map R01–R10 and S11/S12; execution remains with the database harness owner.
