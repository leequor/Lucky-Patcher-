# Catalogue implementation handoff

Branch: `feat/erp-catalogue-20261210`, isolated worktree `C:\Users\nekoc\.local\share\opencode\worktree\4a74c0\hope-erp-catalogue-20261210`, baseline `46e387a201af21bca307ccbde9b8b3c83ecabfec`. Implementation and targeted Node verification are ready for primary review. **Database and rendered acceptance are deferred.** No installation, build, server, browser, PGlite, hosted write, merge, push or PR ran.

![Catalogue access, lifecycle and price authority](catalogue-flow.svg)

## Integration contract

- Apply the access agent's `public.erp_has_right(p_code text)` before the catalogue migrations. The shared JS access helper remains access-agent owned. Catalogue policy checks use that SQL function, including active admin/account/module behavior.
- Four new migrations, in order: `20261210172000_catalogue_guards.sql`, `20261210172050_catalogue_field_capacity.sql`, `20261210172100_catalogue_read_and_write.sql`, `20261210172200_catalogue_api_privileges.sql`. No old migration was edited. No replacement business schema was created.
- The active application, existing sales routes and original report path use `customer`, `product`, `pricehist`. These remain authoritative. `customers`, `products`, `product_prices` are independent retained datasets; they are guarded without copying, merging or discarding their data. `products_effective` is a date-aware projection for that separate plural dataset. The stale plural cache column is no longer granted as a price authority.
- **Primary integration action:** sibling sales work currently defines a plural-first pricing resolver in `20261210180000_sales_atomic_money_and_reads.sql` (the resolver near lines 196–232, as inspected during this session). A duplicate code can therefore produce a sale price different from catalogue/report. Route that consumer through the legacy-authoritative `get_product_price_as_of(varchar,date)` or record a shared reconciliation decision before acceptance. No sale file was edited here. Sibling report SQL currently reads `pricehist` for Product Master, which agrees with catalogue.
- `get_product_price_as_of` keeps its existing arguments/result columns. It returns the latest **active** price on or before the date for an active legacy product; no match yields zero rows. Sales detail rights are allowed independently. A Product Master report-only grant permits today's price, not arbitrary history. `product_current_price` and the product list resolve today's price through this function. Future activation is a read-time date decision, with no timer required.
- The FK parent guard attaches to declared references to both catalogue schemas, including legacy/current sales tables. It validates/locks active parents on child creation/update/restore; optional null foreign keys remain allowed. Primary must integrate and test trigger ordering with sales changes.

## API and data defenses

Existing URLs and business-field response names remain. Security changes deliberately remove `is_deleted`, `stamp`, `status`, and `deleted_at` from ordinary catalogue list/lifecycle/mutation responses. Admin list metadata is produced only by a gated RPC; raw metadata columns are not granted to the shared authenticated role.

| Surface | Contract |
|---|---|
| `GET /api/customers`, `GET /api/products` | Existing search/filter/page/pageSize/status parameters. `erp_catalogue_list` supplies rows, selected total and matching status `counts` from one snapshot; stable name/code sorting. Non-admin `all`/`deleted` returns 403. Search is a literal substring, including commas, quotes, `%`, `_` and backslashes. |
| Customer/product POST/PATCH | Existing validation and independent Add/Edit rights; identities immutable; duplicate normalized codes rejected; only business columns selected. PATCH does not replace a product's price with null. |
| Customer/product DELETE/restore | Existing lifecycle helper/RPC names now act on the singular tables. Deletion blocks every active declared FK child; restore requires active elevated role. State changes cannot be combined with business-field edits. |
| `GET /api/products/:id/prices` | `status=active` default; `deleted`/`all` for elevated roles, descending effective dates, optional metadata and `scheduled` hint. Missing/inaccessible parent does not silently look like empty history. |
| Price POST/PATCH/DELETE | Independent `products.price.add/edit/delete` checks plus SQL validation. Original decimal text is checked before conversion; amount is `0..9999999999.99`, at most 2 decimals. Dates are real calendar dates in `0001..9999`; year zero fails. Price writes lock the active parent. |
| **`POST /api/products/:id/prices/:priceId`** | Restore deleted price at the same identity/date, using elevated role plus `products.price.edit`. This adds P07 without inventing a new right. No JSON body needed. Parent must be active; active-day collision returns 409 with no partial/audit mutation. |
| Raw PostgREST/SQL | RLS policies replaced on the six owned tables so an old permissive policy cannot bypass checks. Column grants omit lifecycle metadata and forbid identity/state/cache writes. All direct price writes are revoked; only bounded price RPC is granted. Hard delete/truncate are ungranted; row trigger additionally rejects DELETE. Old lifecycle overloads are revoked. |
| Audit/stamps | Existing singular audit function records before/after, actual `auth.uid()` and action; no-op writes preserve stamp and create no false audit entry. Admin list stamps combine latest action, actor UUID and UTC time from the existing entity audit log. Plural changes have equivalent audit coverage. |

`pricehist` has a composite `(effdate, prodcode)` identity in source SQL. An existing deleted identity is preserved: add on that same key is rejected and the administrator can restore it. The active-date unique index and locked write routine independently reject active-day collisions. No key/index is dropped to manufacture multiple historical identities for the same source day.

## Source value mappings and preservation

Original `HopeDB_audit.sql.txt` lines 165–169, 391–394 and 953–957 define shorter fields and coded terms/units. Existing migration `20261126160000...` already rewrote known codes to human labels. This work does **not** repeat that data update. New validation, read projections and filters understand both code/label representations; raw stored values and linked identities remain intact until an explicit user edit.

| Original code / accepted spelling | Canonical app label |
|---|---|
| `30D`, `45D`, `COD` | `Net 30`, `Net 45`, `COD` |
| `pc`, `ea` | `piece`, `each` |
| `mtr`, `metre` | `meter` |
| `pkg`, `ltr`, `litre` | `pack`, `liter`, `liter` |

`Prepaid` and the expanded existing unit choices remain supported. `Net 15` from `asd.html` is added. New constraints accept canonical labels and known source codes without rewriting rows (`NOT VALID` preserves pre-existing rows for inspection). The capacity migration only widens narrower legacy columns to existing API limits: customer 10/100/200, product code/description 20/200, price product-code 20 and `numeric(12,2)`. It snapshots/recreates the known catalogue views in order and uses **no CASCADE**. An unknown dependent view blocks the transaction for primary review instead of being removed. Existing over-limit/unknown data is never truncated or silently normalized.

The zero-price conflict is resolved in favor of the HTML and existing API: zero is valid; the original `unitp_ck > 0` constraint is replaced by non-negative bounds. No-price remains `null`/“No price set,” distinct from zero. Customer address/payment terms remain optional as in the existing application contract; code/name remain required.

## Acceptance coverage

Compared with sibling `hope-erp-acceptance-20261210/docs/erp/acceptance-map.md` at `68a32d8`. These are implementation dispositions, **not** database/browser passes.

| IDs | Implemented behavior / evidence | Remaining primary proof |
|---|---|---|
| C01 / B07 | Number/name/address search as typed, exact normalized terms filter, stable pagination, server counts, stale fetch response guard. | Rendered keyboard/mobile checks, filtered counts on a persistent dataset. |
| C02 | Create/edit, immutable code, normalized duplicate key guard, label/code compatibility and legacy field widening. | Save/reload and imported-schema migration. |
| C03 | Singular lifecycle RPCs and all declared active FK child checks. | Active legacy `sales` and current `sale` separately; concurrent add/delete race. |
| P01 | Code/description typed search, normalized unit filter, dynamic current price and clear no-price state. | Rendered results and DB date boundaries. |
| P02 | Product CRUD, immutable key, validated units, no form price writes or false null current price. | Save/reload and independent price retention. |
| P03 | Both active price history and sale-line FKs block deletion; inactive children excluded; history retained on restore. | Both legacy `salesdetail` and current `sale_detail` plus concurrency. |
| P04 | Selected-product history, descending dates, elevated metadata/status filters. | All-role direct REST/RPC and rendered checks. |
| P05/P06 | Exact decimal/calendar checks; independent Add/Edit/Delete; future-price marker; date collision handling. | DB maximum/zero/duplicate/future activation assertions. |
| **P07** | Restore endpoint + elevated UI action; active/deleted/all filters and counts; parent/role/unique-day checks. Node checks cover route dispatch and 403/409 mapping. | Run the provided SQL script, concurrent duplicate/restore test, rendered restore flow. |
| P08 | Shared legacy as-of RPC and current-price view; authoritative no-prior/exact/future/deleted rules. | Resolve sibling sales plural-first conflict; reconcile sales + reports with the same fixture. |
| P09 | Existing seed/index files retained; no unrequested seed/import run. | Seed twice on disposable DB; inspect actual query plans and dataset sizes. |
| B05/B06 | Column/RLS defense, ordinary metadata omission, elevated projection, actor-attributed audit and no-op suppression. | All-role hosted-equivalent API/REST and actual trigger/audit schema checks. |

## Verification and commits

Executed under Node `v24.21.0` with a 128 MB heap and serial tests:

```powershell
node --max-old-space-size=128 --test --test-concurrency=1 tests/catalogue-routes.test.mjs tests/price-boundaries.test.mjs tests/price-validation.test.mjs tests/customer-query.test.mjs tests/customer-validation.test.mjs tests/customer-lifecycle.test.mjs tests/product-query.test.mjs tests/product-lifecycle.test.mjs
```

Result: **32 passed, 0 failed**. Route tests load the real handler source, stub only authorization/Supabase boundaries, and use the actual validation/response helpers. They do not test Supabase, RLS or PostgreSQL. The year-zero test first failed against baseline (`0000-01-01 → true`), then passed with the guard. All **27 changed JavaScript/JSX modules and tests**, including the five JSX components, parsed with the already-installed `C:/Users/nekoc/patchwork-rebuilt/node_modules/@babel/parser`; no install occurred. `git diff --check` passed. Each commit used explicit staged paths and a bounded Node staged-path/credential/conflict-marker scan; no sensitive paths or token-shaped additions were found by that narrow scan.

Prepared, **not executed**: `tests/catalogue-integrity.sql`. It rolls back its fixtures and audit rows. It exercises no-prior/exact/future/deleted price selection, zero/max/negative/precision/date limits, duplicate/restore rejection, no-op audit, parent deletion/restore, role projection and direct column/write privilege catalog assertions. It requires existing disposable active admin/User IDs; never run it against a hosted project here.

Primary additional SQL checks: inspect all existing policy/view/routine grants; verify source audit schema matches the entity-style current migrations; test unknown view dependency handling and normalized-code duplicates before applying the widening/index migration; run concurrent parent/price/restore cases on two connections; verify sales/report reads and all new migrations on the baseline agent's clean prerequisite schema. Build and browser checks must wait until host resources permit them.

| Local commit | Review unit |
|---|---|
| `ba3fd47` | SQL action/parent guards, field capacity, safe projections, price restore, direct API privileges, deferred rollback-only SQL checks. |
| `cb8226c` | Catalogue API/helper boundaries and real-handler Node regressions. |
| `67582a0` | Typed search, counts, native details, metadata hiding, elevated history filters/restore and immutable form codes. |

This handoff and its SVG form the final documentation commit. No integration operations are performed by this branch. A harness server restart occurred after the first two commits; status confirmed them intact and work resumed without repeating finished checks.
