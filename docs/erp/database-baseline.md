# ERP database prerequisite baseline

**Verified locally on 2026-12-10:** an empty disposable database applies the **two new prerequisite migrations plus all 21 unchanged historical migrations**, through `20261210150000_add_department_job_active_indexes.sql`. Twelve sequential database checks pass. This establishes a clean chronological schema rebuild at that cutoff, not production readiness or completion of the sibling domain migrations.

![Platform bootstrap, versioned prerequisites, unchanged historical chain and verification limits](database-baseline.svg)

Source baseline before this task: `68a32d80d9cc3f83acb2bc2e280e705406deaa1a` in `feat/erp-acceptance-20261210`. The earlier [acceptance map](acceptance-map.md) and [deployment audit](deployment-audit.md) are dated observations of `46e387a`, not current integration records. The deployment audit now states that the user's database/Vercel updates are already authorized once target identity is verified; it adds no permission gate. This task made no hosted connection/change.

Implementation commit: `ab1a8eb1f4268ab5c4921a17c9b0e5ee1ed2faa7`. Verification also exercised the explicit `--migrations` directory and exact `--through` arguments successfully. Git object/hash comparisons confirmed all **21 original migration files unchanged**, not merely unlisted by an unstaged diff. The authored SVG parsed as XML with accessible title/description and no active/external content; seven local links across this document and the updated deployment audit resolved.

After verification, the primary reported the user's **Replace Patchwork** selection, verified Vercel project `patchwork-production` and Supabase reference `yzdkyfdbgjyzfupmsjbx`. Primary owns that existing production schema/data compatibility. This clean-rebuild result must not be treated as permission to apply the early baseline blindly to that populated target. No hosted inspection/update or repeat PGlite run followed the server restart.

## What changed and why

| Owned file | Actual behavior |
|---|---|
| `supabase/migrations/20261101000000_business_prerequisites.sql` | Creates undeclared `customer`, `product`, `pricehist`, `employee`, `department`, `job` and obsolete plural `products`; real early active employee/department views; enables RLS on these tables. No policy grants business access here. |
| `supabase/migrations/20261101001000_access_prerequisites.sql` | Declares real `roles`, `users`, `user_rights` before old price-history policies resolve them. Definitions match their later `IF NOT EXISTS` migrations; original migrations still seed roles, create the signup trigger and install policies/indexes. |
| `scripts/erp-db.mjs` | Creates one disposable PGlite instance, emulates only the Supabase platform boundary, registers real `pg_trgm`, and applies actual versioned SQL files in sorted order. Exact inclusive cutoff and migration root are configurable. Failure closes the instance and reports filename/SQLSTATE with bounded text. |
| `scripts/test-erp-database.mjs` | Runs the schema/prerequisite assertions against the actual migrated DB; never skips missing tables. Defaults to the requested historical cutoff. Prints migration names, engine version and checks. Always closes in `finally`. |

All new timestamps precede the earliest original migration, `20261105160000`. The original 21 SQL files, shared `package.json`, root planning files, sibling scripts and sibling domain migrations are unchanged. No dependency was installed and no absolute local dependency path is committed.

The reference `HopeDB_audit.sql.txt` was read at the existing known location recorded in the [acceptance map](acceptance-map.md). It was **not executed**. The baseline adapts only the necessary field/key definitions from SQL lines 19–25 (employee), 62–64 (department), 77–78 (job), 165–169 (customer), 391–394 (product) and 953–957 (dated price). Key lengths are widened to 20 and text columns avoid importing the reference's small display limits; existing later migrations own terms/unit normalization. Price remains positive as in SQL:955–956, so the known zero-price UI/API discrepancy still needs a domain decision/fix.

`jobdesc` is a generated stored alias of `jobtitle` **on fresh baseline tables**. That preserves one source of truth while supporting the current CRUD spelling and later historical view/index spelling. An existing same-named table is not rewritten or backfilled. The obsolete plural `products` has only the `id/current_price` fields actually read by historical SQL; the old migration itself adds `deleted_at` and its own price table. It is kept separate from the singular live catalogue, without guessing how existing business rows should be merged.

## Every historical migration's prerequisite trace

All filenames below are under `supabase/migrations/`. `B` means `20261101000000_business_prerequisites.sql`; `A` means `20261101001000_access_prerequisites.sql`. Platform means the real Supabase installation in production or the explicit platform bootstrap in the disposable harness.

| Historical file | Required objects/columns/types before execution | Where supplied |
|---|---|---|
| `20261105160000_create_users_and_roles.sql` | `auth.users(id)`, `auth.uid()`, `authenticated`; compatible `roles/users` if preexisting. | Platform; A declares exact base tables. This file inserts three role values, adds profile RLS policies and signup trigger. |
| `20261120120000_add_product_lifecycle.sql` | `public.products(id,current_price)` and its composite row type; `auth.users`, `auth.uid()`. Dynamic child table lookups are optional and guarded by `to_regclass`. | B's real obsolete plural table; platform. This file adds `deleted_at`, creates entity-style `audit_log`, and declares old lifecycle functions. |
| `20261122160000_customer_product_active_indexes.sql` | `extensions` schema; real `pg_trgm` extension support; `customer(custno,custname,address,payterm,is_deleted,stamp)` and `product(prodcode,description,unit,is_deleted,stamp)`. | Platform/B schema; B tables. This file actually creates the extension, active views and trigram indexes. |
| `20261124170000_add_product_price_history.sql` | `products(id,current_price)`; `users(id,role)`; **`user_rights(user_id,right_code)` before its own later migration**; `audit_log` and auth functions; `gen_random_uuid()`. | B and A; prior audit migration; PostgreSQL/platform. This file creates legacy `product_prices` and its history/audit triggers. |
| `20261124180000_finish_customer_product_price_audit.sql` | Real `pricehist(prodcode,effdate,unitprice,is_deleted)` plus `customer/product`; entity-style `audit_log`, `auth.uid()`. | B; prior audit migration/platform. Creates current-price view, uniqueness and actor-attributed triggers. |
| `20261125000000_create_user_rights.sql` | `users(id)`; `authenticated`, `auth.uid()`; same-shaped `user_rights` if already present. | A, earliest original users migration, platform. Adds the original index/policy; does not need a harness business-table workaround. |
| `20261126080000_create_departments.sql` | **`department_active` is granted at line 12 before created at line 65**; compatible `department`, `users/user_rights`, audit schema. | B declares actual department and active view; prior access/audit migrations. This file installs its policies, RPCs and audit trigger. |
| `20261126090000_create_jobs.sql` | Compatible `job(jobcode,jobtitle,description,is_deleted,stamp)`; `users/user_rights`, audit schema. | B; prior migrations. This file creates job active view, policies, lifecycle RPCs and audit trigger. |
| `20261126100000_get_product_price_as_of.sql` | `pricehist` with date/price/key/deletion fields; `authenticated`. | B/platform. Actual SQL function chooses the latest active row on/before requested date. |
| `20261126160000_add_customer_payment_term_and_product_unit_constraints.sql` | Existing customer/product active views for unconditional DROP; `payterm/unit/is_deleted/stamp`; actor/audit trigger valid if conversion updates rows. | B and earlier active/audit migrations. This file normalizes terms/units, constrains them and recreates/grants the views. Empty rebuild needs no forged actor or sample rows. |
| `20261128210000_add_pricehist_product_date_index.sql` | `pricehist(prodcode,effdate,unitprice)`. | B. Real covering index created by unchanged SQL. |
| `20261202160000_add_employee_profile_fields.sql` | `users`, role/grant tables/functions and **an original employee active view for the legacy rename**. | A/platform; B's real view over `employee`. This file renames it to `employee_legacy_active`, creates the profile view and original lifecycle/policies. |
| `20261202170000_add_employee_job_history.sql` | `users(id)`, `job(jobcode)`, `department(deptcode)`; grant/role helpers. | A/B and prior policies/platform. This file creates `employee_job_history` with FK/unique-date constraints. |
| `20261204120000_create_sales_header.sql` | `customer(custno)`, `users(id,role)`, grants table, audit schema, auth functions. | B/A/prior migrations/platform. Creates sequence, real `sale`, active view, policies and audit trigger. |
| `20261206120000_create_sale_details.sql` | `sale(saleno)`, `product(prodcode)`, users/grants and audit schema. | Prior sales file/B/A. Creates actual detail/FKs/active uniqueness/policies/audit. |
| `20261206130000_create_sale_payments.sql` | `sale(saleno)`, users/grants, audit/auth. | Earlier migrations/platform. Creates payment/FK/checks/policies/audit. |
| `20261207120000_add_sale_soft_delete_restore_rights.sql` | `sale` and `sale_detail` plus role/grant tables. | Prior sales/detail/A. Replaces original update policies. |
| `20261207130000_add_audit_log_superadmin_view.sql` | Entity-style `audit_log`, users/role, auth. | Earlier audit/access/platform. Installs Superadmin read policy. |
| `20261208150000_create_employee_current_job_view.sql` | Users profile fields; `employee_job_history` dates/assignment; `job.jobdesc` **despite CRUD using jobtitle**; department fields/deletion flags. | Earlier HR/A/B; B's generated legacy alias supplies the otherwise undeclared column on a fresh rebuild. |
| `20261208170000_link_users_to_employee.sql` | `employee(empno)` and users profile; auth role. | B/A/HR. Adds optional actual employee FK and extends the profile view. |
| `20261210150000_add_department_job_active_indexes.sql` | `department(deptname,is_deleted)` and **`job(jobdesc,is_deleted)`**. | B/HR. Creates final original job-description index; no schema placeholder is injected by the harness. |

PL/pgSQL can defer some statement resolution until a function is called. Successful CREATE FUNCTION does not prove every existing lifecycle/guard branch is sound. The checks below deliberately exercise selected actual constraints, price lookup, signup trigger and compatibility behavior; they do not label every historical function accepted.

## Portable runner contract

Normal loading uses `import("@electric-sql/pglite")` and `import("@electric-sql/pglite/contrib/pg_trgm")`, respecting package exports. If the package cannot be resolved in this checkout, **explicit** `PGLITE_MODULE` may name an existing package directory containing `dist/index.js` and `dist/contrib/pg_trgm.js`. No autodiscovery across the machine, download or installation occurs. Node filesystem/path/URL modules handle paths; no shell text is evaluated.

`createDatabase({ migrationRoot, through })` returns `{ db, migrations, asUser, asService, close }`:

- `migrationRoot`: filesystem directory or directory URL; default is this project's `supabase/migrations/`, with optional `ERP_MIGRATIONS_DIR` override.
- `through`: exact inclusive migration filename. Omit it in the helper to apply every versioned SQL file. Unknown cutoff fails before opening a DB.
- `asUser(id, callback, extraClaims)`: transaction with `SET LOCAL ROLE authenticated`; null id uses `anon`. Extra claims cannot replace requested subject/role.
- `asService(callback, actorId)`: transaction with `service_role`/BYPASSRLS and optional subject for existing audit triggers.
- Use only the passed `tx` inside callbacks; nested helpers or raw `db` calls can deadlock on PGlite's single connection. Always call `close()` in `finally`.

Bootstrap creates only roles, schemas `auth/extensions`, a limited `auth.users`, JWT helpers and Supabase-style default public grants. **It creates no business tables, views or sample data.** Baseline tables enable RLS with no automatic allow policy; default grants must not mask missing RLS. JWT functions emulate trusted request claims; this is not a login, credential service, sandbox or cryptographic token validation. `session_user` remains `postgres` while `current_user` changes locally.

## Run the checked historical suite

Run from the ERP checkout. Ensure no other PGlite suite is active; keep every database command sequential. When reusing a package outside the checkout, set `PGLITE_MODULE` privately in the shell to its **existing package directory**, not to a credential or database URL. The task reused the authorized shared installation; no machine-specific dependency path is committed.

```powershell
# Only needed if ordinary package resolution is unavailable:
$env:PGLITE_MODULE = '<existing-package-directory>\@electric-sql\pglite'
node --max-old-space-size=256 --wasm-num-compilation-tasks=1 --liftoff-only scripts/test-erp-database.mjs
node --test --test-concurrency=1
```

The DB suite defaults to the exact historical cutoff, not whatever siblings may have added later. Node's normal test discovery reports this heavy suite as **explicitly skipped**, with the separate command shown, so `node --test` cannot accidentally create another PGlite instance. That skip is not counted as a database pass; the direct run above is required. The fixture uses reserved `.invalid` addresses, deterministic fake IDs and service-role transactions for data setup; it creates no actual remote accounts.

For another integrated checkout's migration directory:

```powershell
node --max-old-space-size=256 --wasm-num-compilation-tasks=1 --liftoff-only scripts/test-erp-database.mjs --migrations '<integrated-checkout>\supabase\migrations' --through 20261210150000_add_department_job_active_indexes.sql
```

To apply the **full integrated migration directory** after sibling integration, use `--through all` instead. This schema/fixture suite retains historical baseline assertions; a domain migration that deliberately changes those contracts may require an explicit test update. It is not a replacement for the siblings' domain/RLS/money suites. Each sibling can import `createDatabase({ migrationRoot })` and run its domain checks against the full integrated migrations with this same single-instance discipline.

```powershell
node --max-old-space-size=256 --wasm-num-compilation-tasks=1 --liftoff-only scripts/test-erp-database.mjs --migrations '<integrated-checkout>\supabase\migrations' --through all
# After that process exits, run each integrated domain DB test separately with the same flags.
```

No shared package script was changed, no full integrated suite was run here, and no passing result is inferred for migrations beyond the requested cutoff.

## Verification report

Local toolchain: **Node v24.21.0**, preserved **PGlite 0.6.3**, PostgreSQL engine **19.0** from `current_setting('server_version')`. The three requested memory/compiler flags were verified against `node --v8-options`. The 256 MB flag bounds Node's old-generation heap, **not total process/WASM memory**. The process check found no matching Node command line for PGlite/database suites before each run; that check is evidence at that instant, not a cross-process mutex. Primary had reserved the sequential slot until return.

| Check | Observed result |
|---|---|
| Before prerequisite SQL existed | Same direct suite failed **42P01** at `20261120120000_add_product_lifecycle.sql`: `relation "public.products" does not exist`. Failed instance closed. |
| Clean chronological migration application | **23/23 passed**: two new prerequisites and 21 unchanged originals through `20261210150000`. Unknown cutoff rejected before instance creation. |
| Required schema | All **16 named baseline/downstream tables exist**; assertions fail if any is absent. No fake conditional success for missing tables. |
| Source/demo preservation | Seven baseline business tables empty after migrations; no reference data or sample auth rows imported. |
| Trigram/index support | Actual extension installed in `extensions`; two representative GIN search indexes and final department/job indexes exist. |
| Signup trigger | Original historical trigger creates real public profile with User role. |
| Real constraints | Duplicate customer PK → **23505**; missing product price FK / missing account-employee link → **23503**; negative price → **23514**. |
| Historical price function | Product price at 2020-06-01 equals hand-checked **12.50**, excluding later rows. |
| Job compatibility | `jobdesc` initially equals jobtitle and follows an actual jobtitle update, without stale duplicate storage. |
| Request identity | Authenticated/anonymous `current_user`, `auth.uid()` and extra claims correct; forged subject/role extras cannot override requested identity. |
| Rollback and cleanup | Failed service transaction restores original customer name; subsequent owner call sees role postgres and null subject. |
| RLS boundary | anon cannot read `auth.users` (**42501**) and receives no baseline customer rows. No claim of complete historical RLS acceptance. |
| New baseline replay only | Existing customer/product/prices/employee/department/job/plural-product/accounts/roles/grants and later `employee_active` definition unchanged after replaying the two new files. Original full-chain replay is not claimed idempotent. |
| Existing Node tests | `node --test --test-concurrency=1`: **76 passed, 0 failed, 1 explicit heavy-suite skip**, 77 total / 24 suites. Existing auth-unit names do not establish hosted Auth behavior. |
| Script syntax | `node --check` passes for both owned runner files. No installation/build/browser test ran. |

The final direct DB run reported **12 passing check groups**. One database instance was active at a time and closed before ordinary Node tests. No source changes to the 21 originals were needed to make the chronological chain execute.

## Limits before a real deployment

This is an **additive clean-install prerequisite**, not automatic reconciliation of arbitrary live schemas. `CREATE TABLE IF NOT EXISTS` preserves existing relations/rows; it does not validate or repair their shape. Incompatible existing schemas must fail visibly. Baseline replay preserved populated fixtures on the compatible migrated shape; it does not prove every existing production upgrade. Enabling RLS changes access behavior and needs target-specific review even when rows are unchanged.

Legacy plural products, separate employee/auth models, privilege recursion, missing role/blocked/report controls and later guard/audit fixes remain domain integration work. The positive-price reference constraint still conflicts with the existing zero-price validator. Generated `jobdesc` exists only on a freshly created baseline table; preexisting legacy `jobdesc` data is not silently rewritten. No attempt was made to import missing legacy sales/payment/jobhistory sample tables merely to satisfy this bounded historical chain.

PGlite's **one connection** cannot prove competing transactions, lock scheduling, race prevention or multi-user behavior. PostgreSQL 19.0 here does not establish parity with the intended Supabase server/version/extensions, Auth/GoTrue, PostgREST, SMTP, JWT issuance, storage, networking or migration ledger. Confirm actual target identity and schema, backup, dry-run/rebuild/restore, integrated domain tests and provider receipts before the already-authorized hosted updates. Target verification is a prerequisite, not a new permission request.
