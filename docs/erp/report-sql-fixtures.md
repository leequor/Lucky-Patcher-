# Report SQL fixtures required for integration

These are exact fixture values and expected results for the portable SQL harness. **No database execution is claimed.** Create them only in a disposable harness database after access, HR, catalogue, sales and report migrations. Use the harness's authenticated actor context so existing audit/guard triggers have a real actor; never disable production policies or triggers to make a test pass. Prefixes below are reserved examples; the harness may translate keys to match imported key-length constraints while preserving identities and amounts.

![Authenticated report projection flow](reports-flow.svg)

## Staff and history (R03–R05)

Use `public.employee` as the only employee source. All nondeleted employees have first/last name, gender, birth date and hire date. Use M/F as supported by the legacy master.

| Employee | Name | Birth | Hire | Separation | Deleted | Login mapping |
| --- | --- | --- | --- | --- | --- | --- |
| E901 | Ada / Report | 1990-01-01 | 2020-01-01 | NULL | false | Account U1 linked through the HR migration's authoritative mapping |
| E902 | Bea / Separated | 1991-01-01 | 2020-01-01 | 2026-10-31 | false | Optional account U2 |
| E903 | Cal / Deleted | 1992-01-01 | 2020-01-01 | NULL | true | Optional account U3 |
| E904 | Dee / Independent | 1993-01-01 | 2021-01-01 | NULL | false | **No auth account** |

Also create an auth account U0 with a name and dates but **no employee master record**, and a disabled/blocked account linked to E901. Account-state changes must not alter master employment dates/visibility.

Expected active report: E901 and E904 only. Expected all-employees report and history selector: E901, E902 and E904 only; U0 and E903 never appear. Fields equal the master values. A future nonnull separation date is still excluded from the Active Employees report because the reference rule is **no separation date**, not effective-date status.

Create active job J901 and department D901. Create history in HR's canonical **`public.jobhistory`**, with selected employee in `empno`, date in `effdate`, UUID `id` and `action` added by its forward migration. E901: initial `2024-01-01` salary `1000.00`; promotion `2026-06-01` salary `1250.00`; future transfer `2027-01-01` salary `1500.00`; deleted history `2026-08-01` salary `9999.00`. Create E902 history separately with distinctive salary `4321.00`. Create E904 history without an auth account. Report requests use plain `employeeId=E901` / `E904`.

E901's unfiltered report must return exactly its three nondeleted rows in descending effective date (including the future row; this is a history report, not current assignment). With `2024-01-01`–`2026-06-01`, return the two inclusive boundary rows. E902's salary/rows must never appear in E901 output. A deleted employee cannot be selected or retrieved by guessed ID. A history-report-only user gets **no `salary` key**; a user with the independent `employees.history.view` authority gets the real salaries; an active admin can see them. Verify E904's independent history after the HR contract is integrated.

## Product prices (R02)

Create active products P901, P902, P903, P904 and deleted P905, using an allowed unit such as `ea`. Prices:

| Product | Effective date | Price | Deleted |
| --- | --- | --- | --- |
| P901 | 2026-10-01 | 10.10 | false |
| P901 | 2026-12-01 | 12.00 | false |
| P901 | CURRENT_DATE + 1 day | 99.00 | false |
| P901 | CURRENT_DATE | 777.00 | true |
| P902 | 2026-10-01 | 5.25 | false |
| P903 | 2026-10-01 | 0.00 | false |

Keep P904 without a price. If the harness source date is before 2026-12-01, shift all historical dates consistently or pin its clock. At the current source date, P901's master price must be `12.00`, P902 `5.25`, P903 `0.00`, P904 `null`/dash, and P905 absent. Deleted/future prices cannot replace P901's current price. The effective date must agree with the chosen price.

## Sales and balances (R06–R08/R10/S11/S12)

Create two active customers C901 and C902. Use E901 as salesperson in the sales agent's **`sale.salesperson_empno`** column, and test E904 on a further sale without a login account. Preserve an old `salesperson_id -> users.empno` row as a compatibility case; the report resolves its master name. Persist the line prices shown below; these are snapshots of the `2026-10-01` effective prices. Report range: **2026-11-01 through 2026-11-30 inclusive**. The later December price change must not reprice these lines.

| Sale | Customer | Date | Active line(s), quantity × stored price | Total | Active payments | Balance |
| --- | --- | --- | --- | --- | --- | --- |
| S900001 | C901 | 2026-11-01 | P901: 3 × 10.10; P902: 2 × 5.25 | 40.80 | 10.00 + 6.00 | 24.80 |
| S900002 | C902 | 2026-11-30 | P901: 1 × 10.10; P903: 1 × 0.00 | 10.10 | 10.10 | 0.00 |
| S900003 | C901 | 2026-11-15 | P902: 4 × 5.25 | 21.00 | none | 21.00 |
| S900004 | C901 | 2026-10-31 | P901: 1 × 10.10 | 10.10 | none | 10.10 (outside range) |
| S900005 | C901 | 2026-11-10 | A valid stored line | any | any | **Deleted sale: excluded** |
| S900006 | C902 | 2026-11-20 | P903: 1 × 0.00 | 0.00 | none | 0.00 |

Add one deleted detail worth `999.00` and a deleted payment worth `888.00` to S900001 using fixtures that remain valid under the final lifecycle guards; neither affects totals. If guards prevent deleting a seeded row with descendants, seed the deleted state through the harness's supported fixture loader rather than weakening guards. Zero is permitted by the app/HTML policy; if the catalogue agent chooses otherwise, explicitly reconcile that decision before this fixture runs.

Expected Top N=100:

| Report | Expected order and values |
| --- | --- |
| Top Customers | C901 `61.80` (2 sales), C902 `10.10` (2 sales, including zero) |
| Top Products | P901 quantity `4`, amount `40.40`; P902 quantity `6`, amount `31.50`; P903 quantity `2`, amount `0.00` |
| Top Sales | S900001 `40.80`, S900003 `21.00`, S900002 `10.10`, S900006 `0.00` |
| Transaction balances | S900001 `24.80`, S900003 `21.00`, S900002 `0.00`, S900006 `0.00`; ties by sale number |
| Customer balances | C901 total `61.80`, paid `16.00`, balance `45.80`; C902 total `10.10`, paid `10.10`, balance `0.00` |

Cross-report sales total = **71.90**; total active payments = **26.10**; balance = **45.80**. Two detail rows and two payments on S900001 must not produce four joined copies. Payments change balances, never revenue rankings. Range filters select sale date; balances include **all current payments on those sales**, not a historical payment-as-of calculation.

Add equal-amount customer/product/transaction fixtures to prove code/transaction tie-breaks. With Top N=1, only the largest ranking row returns. With an empty range, arrays are empty and totals zero. Query the full balance views with `limit=1`: **it must not truncate them to Top 1**.

For pagination, add 120 distinct additional active customers, each with one valid unpaid sale in range. Assert `total=122` for customer balances and `total=124` for transaction balances, pageSize=100, pages contain 100 and 22/24 rows respectively with no duplication/omission. Page totals reconcile to the unpaginated SQL source aggregation. Do not rely only on small fixtures that could hide an accidental top-10/API-row-limit cutoff.

## Authorization and direct-RPC cases (R01)

For each of the seven exact codes in `reports-handoff.md`, use a separate ordinary user with `reports.view` + only that report grant and no customer/product/HR/sales grants. It can call only its report and cannot query raw report views. Test module-only, specific-only, neither, revoked/soft-deleted grant, module disabled, expired/no auth, blocked/deleted account, inactive admin and active admin. Expected SQLSTATE for denied report data/options RPC is `42501`; unavailable DB/RPC must produce an application error, never an empty authorized success.

Under `reports.view` + `reports.topSales`, both balance variants are allowed. Under only `sales.view`, both report balance variants are denied (the sales module's own ledger can use its separate sales authorization). Attempt direct `SELECT` on `erp_report_employee_records` and `erp_report_sale_totals`: authenticated ordinary users must be denied. Direct history RPC without report grant or guessed employee identifiers cannot bypass the same checks.

Test SQL input bounds independently: p_top_n 0/101/null; reversed dates; offset -1/10000001; page size 0/101/null; unknown report; missing employee. For HTTP tests also use impossible `2026-02-29`, `2026-04-31`, year 0000, repeated query keys, decimal/exponential N and excessive pagination. PostgreSQL's date type should reject impossible dates before function execution; the HTTP parser must reject them before database access.

## Harness integration dependencies

1. Portable base schemas and Supabase-compatible auth claims/roles must exist; final shared `erp_has_right(text)` controls active-role/module/action grants.
2. HR's updated contract is `employee.empno` and `jobhistory.empno`; its `20261210174000_hr_employment_history_guards.sql` adds UUID `id` and `action`, and copies explicitly linked profile-backed history non-destructively. Reports now use this canonical path. Apply that migration before reports and prove E904 history without an auth account. Never substitute auth accounts for employees.
3. Catalogue uses singular `product`, `customer`, `pricehist`, with source-date pricing and zero/missing semantics reconciled. Sales uses its final line-price, payment and salesperson mappings. Compare report arithmetic against the sale agent's authoritative total helper/API.
4. Apply the report migration after its dependencies; then execute fixtures and record actual candidate commit, SQL commands, actor/grants, assertions and outputs. The report branch's current checks are Node route/source checks, not a passing SQL harness receipt.
