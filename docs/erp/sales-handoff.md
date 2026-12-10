# Sales implementation handoff

Historical specialist handoff. The primary subsequently integrated and verified this work; use [the current release evidence](release-evidence.md) for the current migration, database, build and deployment status. Restrictions and pending checks below describe the specialist's earlier task only.

Branch `feat/erp-sales-20261210`, baseline `46e387a`. Implementation in progress; no database/server/browser work has run. Sales owns migration `20261210180000_sales_atomic_money_and_reads.sql`.

![Sales concurrency and lifecycle verification](concurrency.svg)

## Cross-domain contract for primary integration

- **HR**: `sale.salesperson_empno TEXT REFERENCES employee(empno)` is the new salesperson identity. `salesperson_id UUID REFERENCES users(id)` becomes nullable and remains intact on historical rows. New sales and edited headers use `salesperson_empno` and do not create login accounts. JSON `salespersonId` is the employee number (`E-001`); historical user UUIDs can still resolve through `users.empno`. `erp_sales_options` projects only `employee.empno/firstname/lastname`, constrained by active state and employment dates, with no salary/birth/account fields.
- **HR integration**: employee inactivation checks `sale.salesperson_empno = OLD.empno AND NOT sale.is_deleted` as well as the legacy `sale.salesperson_id -> users.empno` path. This was confirmed in the HR worktree's `hr_employee_delete_guard` on 2026-12-10. Sales locks the employee row during writes. Do not infer employment from Auth account role/status. Historical rows that only reference a user UUID retain a guarded legacy fallback; new/edited headers always resolve to an employee master row.
- **Reports**: `sale.empno` is a generated alias of `sale.salesperson_empno` for new/edited headers. Historical rows keep `sale.salesperson_id`; join `users` on that UUID and resolve employee with `coalesce(sale.empno, users.empno)`. New sales have null `salesperson_id`. Persisted `sale_detail.unitprice` is the historical authority after saving; totals sum active line extensions rounded to cents, and payments sum active `sale_payment.amount` separately. The report agent owns full customer/transaction balance ledgers; Sales retains transaction totals and payment history only.
- **Catalogue**: `product` + `pricehist` is the sole application authority. Both price hints and new/repriced/restored lines call the delivered `get_product_price_as_of(varchar,date)` contract, matching catalogue and reports. Independent plural `products/product_prices` rows, including duplicate codes, cannot override or deactivate a singular product's sale price. No product migrations or plural data are changed here. Dependency commits supplied by primary: `ba3fd47`, `cb8226c`, `67582a0`, `d57187d`.
- **Access**: requires `public.erp_has_right(text)` before Sales migration. Exact action codes are `sales.view/add/edit/delete/restore`, `sales.detailView/detailAdd/detailEdit/detailDelete`; restore remains admin-only. Header Add does not grant detail mutation. No shared access/auth files were edited.

## Rules

- Every write uses one SECURITY DEFINER RPC with a private helper boundary and its caller JWT. Authenticated direct INSERT/UPDATE/DELETE privileges on sale/detail/payment are revoked. Module, active actor and action rights are checked in SQL and API.
- All line/payment/header operations lock the sale row. First active payment locks header and line edits/deletion/restoration. No refund/reversal UI is introduced.
- Active detail **or** payment blocks sale deletion (S08). Individually deleted detail rows stay deleted after header restoration. Restore checks active foreign keys.
- PostgreSQL numeric arithmetic is authoritative. Money leaves the API as fixed-decimal strings, never JavaScript float products/sums. Quantities accept up to 11 whole digits and 6 fractional digits; JSON carries them as decimal strings. Each quantity × saved unit price is rounded to cents per line before summing. Sale totals and payments are capped at 9999999999.99.
- Payment body requires a UUID `requestId`; identical retries return the same saved receipt. Reuse with changed fields fails. Nonempty reference duplicates on a sale fail. Generated unique `sale_payment.receipt_no` maps to the guide's ORNo; API exposes `receiptNumber`. Existing receipts receive `OR-LEGACY-<uuid>` without deleting data.
- Header date changes reprice active lines atomically, require `sales.edit` and `sales.detailEdit` when lines exist, and roll back the entire edit if any price is unavailable. Ordinary quantity edits keep saved prices. Product changes/new/restored lines use the sale-date price.

## Verification so far

`node --max-old-space-size=128 --test --test-concurrency=1 tests/sale-validation.test.mjs tests/sale-query.test.mjs tests/sale-detail-validation.test.mjs tests/sale-payment-validation.test.mjs tests/sale-money-security.test.mjs tests/sale-api.test.mjs` previously passed 21 tests before fractional quantity/report-contract updates; rerun pending.

Actual route-body tests inject only authorization/client boundaries; they exercise API right selection, rejected forged fields/invalid input, exact payment forwarding, ID validation, search/pagination, database-authoritative rights, fail-closed RPC errors and duplicate retry identity. PostgreSQL semantics/concurrency and rendered UI are **not** proven by those tests. SQL integration is deferred to primary per the host memory constraint.

## Remaining before handoff

Finish regression rerun, validate JSX/parser, complete exact API table and SQL acceptance steps, record natural commits and their hashes. No installs, Next builds, servers, browser, PGlite, hosted database, pushes, merges or PRs are authorized here.
