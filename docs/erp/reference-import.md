# Complete Hope reference import

[`scripts/import-hope-reference.sql`](../../scripts/import-hope-reference.sql) applies all **928 authoritative sample rows** to the canonical ERP tables. It requires the new [`20261211100000_reference_import_compatibility.sql`](../../supabase/migrations/20261211100000_reference_import_compatibility.sql) and format 2 of [`supabase/reference-data.sql`](../../supabase/reference-data.sql). SQL execution remains with the primary; the implementation and Node checks do not constitute a database receipt.

![Hashed source, private staging and controlled canonical import](reference-import.svg)

The primary explicitly approved legacy-data compatibility: preserve source facts and anomalies, reserve `legacy` for a fact **unspecified in the source**, and keep normal new-entry validation strict. The importer does not ask for new source facts or stop at staging. `readyForApplication: true` in the pinned format-2 manifest means the generator found no unresolved structural incompatibility under this approved policy; it does not mean SQL was executed.

| Source property | Value |
| --- | --- |
| Supplied extracted file | `C:\Users\nekoc\AppData\Local\Temp\opencode\patchwork-hope-audit-20261210\reference\Hope ERP\HopeDB_audit.sql.txt` |
| Bytes | 77620 |
| Source SHA-256 | `6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7` |
| Format-2 payload SHA-256 | `163716a095f52827ba09ebb1dfea700104ac5b365dc7d77c186b7736eb7c7b3a` |
| Literal source audit stamps | 0 |
| Non-data statements ignored | 33 |

The primary supplied the extracted file as matching the authoritative ZIP. This work verifies that file's hash; it does not independently re-extract the ZIP. Existing unrelated demo seeds are neither read nor imported.

| Source → canonical table | Rows | Mapping |
| --- | ---: | --- |
| employee → employee | 32 | Preserve empno, names, gender, birth/hire/separation dates. |
| department → department | 8 | Preserve deptcode/deptname. |
| job → job | 14 | Preserve jobcode; jobdesc maps to jobtitle. Generated canonical jobdesc is not written. |
| jobhistory → jobhistory | 54 | Preserve `(empno,jobcode,effdate)`, salary and deptcode; deterministic technical UUID; `action='legacy'`. |
| customer → customer | 82 | Preserve codes, names, addresses and literal payment terms. |
| product → product | 57 | Preserve codes, descriptions including trailing whitespace, and literal units. |
| pricehist → pricehist | 79 | Preserve every effective date/product/price row. |
| sales → sale | **124** | transno → saleno; salesdate → saledate; empno → salesperson_empno. Preserve `TR...` identifiers. salesperson_id stays null. |
| salesdetail → sale_detail | **313** | Preserve `(transno,prodcode)` and quantity; deterministic UUID; persist the inclusive dated source price, with derivation evidence. |
| payment → sale_payment | **165** | orno → receipt_no; transno → saleno; preserve paydate/amount; deterministic technical id/request_id; `method='legacy'`, reference null. |

All requested sales counts match. No Auth account or profile is created. Codes retain leading zeros. Source numeric lexemes remain decimal text in provenance; canonical insertion casts through the actual row type, so `48000` and `48000.00` compare as the same numeric fact. Money calculations use integer arithmetic and round each extended line to cents before summation.

The target contracts were traced through `20261101000000_business_prerequisites.sql`, the original HR/catalogue/sale table migrations, HR `20261210174000`/`20261210175000`, catalogue `20261210172000`–`20261210172200`, sales `20261210180000`, and reports `20261210182000`. Employee identity is canonical `employee.empno`, history is canonical `jobhistory.empno`, and sales use `salesperson_empno`; unrelated plural tables and profile-backed history are not substituted. Current catalogue checks accept literal source terms `30D/45D` and units `ea/pc`, so those values are preserved.

The compatibility migration expands only the history action/payment method checks to include `legacy`, adds guards against introducing that value outside the actual owner import context, and explicitly validates the four ordinary actions in `save_employee_history`. The existing payment RPC still accepts only cash/card/bank_transfer/check/other. Both normal RPCs therefore reject new `legacy` input, even when called from an owner session with an import flag. Unchanged legacy values can survive unrelated lifecycle edits. No prior migration, application component, ordinary grant or RLS policy is edited.

`legacy` was chosen over nullable action/method because both canonical columns already have required-value contracts and application projections. It means **unspecified in source**, not an inferred initial assignment or payment channel. This meaning is recorded in column comments and per-row `evidence.action/method` in restricted staging.

All 313 detail prices use the latest nondeleted source price effective **on or before the unchanged sale date**. All lines have price coverage. These are derived snapshots, not prices stored in the original detail table. Each row records the price-history source line, effective date, sale date and extended line amount. Later price changes do not reprice the imported lines.

Technical UUID bytes are the first 16 bytes of SHA-256 over UTF-8 `hope-reference:v1:<type>:<JSON natural-key array>`, with UUIDv8/variant bits set. Types are `jobhistory`, `salesdetail`, `payment`, and `payment-request`. IDs depend on natural keys, not amounts or file order. The original natural key is also stored. The import audit uses deterministic UUID `74ccd545-66f5-8ddc-bf1a-65d9fb6db332` for this source/format.

Source metadata is preserved explicitly. Every staged row has `sourceData` and `sourceMetadata: {stamp:null, actor:null, timestamp:null}` for this file. The original script's later executable `now()` stamp/audit setup is not historical data and is never executed. Canonical `stamp` is nullable and imported as null; sale stamp_actor/stamp_action also remain null. A future literal source stamp would stay verbatim in provenance and require reconciliation rather than be cast into an invented timestamp/actor. Normal business triggers continue to stamp subsequent real changes.

Known anomalies are grandfathered as source facts:

| Receipt / source line | Original receipt date | Sale / source line | Original sale date |
| --- | --- | --- | --- |
| OR000001 / 785 | 2010-06-20 | TR000001 / 265 | 2010-06-27 |
| OR000044 / 828 | 2010-10-01 | TR000041 / 305 | 2010-10-05 |
| OR000051 / 835 | 2010-10-30 | TR000042 / 306 | **2020-10-25** |

The 2020 date is retained. `TR000093` has a derived sale total **5953.08**, payments **6953.08** and credit balance **-1000.00**. Its details at source lines 687–689 are `MD0002: 10 × 164.99`, `NH0003: 2 × 171.69`, and `PC0002: 20 × 197.99`; receipts OR000124 and OR000130 are 4000 and 2953.08. No receipt is reduced, omitted, moved or redated. The 37 historical headers associated with now-separated employees remain linked to those employees; the importer does not replay live create/edit RPCs that require current employment.

The manifest retains warnings for 54 unspecified history actions, 165 unspecified payment methods, the three earlier receipts, one credit balance, 37 current-employment conflicts, and derivation of all 313 line prices. No missing parent, duplicate natural key, unsupported numeric, invalid calendar date or same-employee/effective-date collision was found in this source. These are source checks; the importer separately validates actual target row types, physical constraints and conflicts.

The expected canonical reconciliation is:

| Measure | Expected |
| --- | ---: |
| Sales revenue | **688935.47** |
| Payments | **665326.58** |
| Net balance, including credit | **23608.89** |
| TR000093 balance | **-1000.00** |

Generate/check and test from this checkout:

```powershell
$source = 'C:\Users\nekoc\AppData\Local\Temp\opencode\patchwork-hope-audit-20261210\reference\Hope ERP\HopeDB_audit.sql.txt'
node --max-old-space-size=128 scripts/hope-reference.mjs $source --check
# Explicit regeneration writes only supabase/reference-data.sql:
node --max-old-space-size=128 scripts/hope-reference.mjs $source --write
$env:HOPE_REFERENCE_SOURCE = $source
node --max-old-space-size=128 --test --test-concurrency=1 tests/hope-reference.test.mjs
```

The command rejects a different source SHA before writing. Parsing accepts only literal, allow-listed top-level INSERT VALUES tuples; expressions/casts/INSERT SELECT/trailing clauses fail. Comments and dollar-quoted bodies are opaque. Source DROP, functions, audit routines and all unlisted tables are never copied into executable SQL. Format 2 retains its exact serialized rows; the SQL verifies each serialized JSON equals staged data and checks SHA-256 over newline-joined serialized rows in ordinal order. This binds the canonical mappings and raw facts to the approved payload as well as the source hash.

For an already provisioned disposable local PostgreSQL 15+ database with the ERP migrations and compatible auth roles, the primary runs the new migration once, then staging/application. `ERP_TEST_ACTOR_UUID` must identify an **existing active admin/superadmin with completed setup**, and the connection must be the actual database owner. `hope.reference_target` is the explicit target approval and must exactly match `current_database()`.

```powershell
# Apply once through the primary's normal migration runner, or standalone:
psql -X -h 127.0.0.1 -p 5432 -U postgres -d erp_reference_test -v ON_ERROR_STOP=1 -f supabase/migrations/20261211100000_reference_import_compatibility.sql

$actor = $env:ERP_TEST_ACTOR_UUID
if ($actor -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') { throw 'Set an existing test actor UUID.' }
$context = "SET hope.reference_target = 'erp_reference_test'; SET hope.reference_stage = 'approved'; SELECT set_config('request.jwt.claim.sub', '$actor', false), set_config('request.jwt.claims', jsonb_build_object('sub','$actor','role','authenticated')::text, false);"
psql -X -h 127.0.0.1 -p 5432 -U postgres -d erp_reference_test -v ON_ERROR_STOP=1 -c $context -f supabase/reference-data.sql -f scripts/import-hope-reference.sql
# Repeat the preceding psql invocation to verify an identical replay.
```

Both data/application scripts are ordinary SQL with no psql metacommands. An existing portable runner may read each path and call its `db.exec(sql)` on the same owner connection after parameterized `set_config` calls for `hope.reference_target`, `hope.reference_stage`, `request.jwt.claim.sub` and claims. Do not wrap the scripts' own BEGIN/COMMIT in another transaction. On failure, stop and roll back or close that connection; do not continue an aborted import. A different approved target uses its explicitly named connection and matching target setting, not a value inferred from the connected database.

The staging transaction commits only owner-private `hope_reference.batches/rows`. Format 1 is retained unchanged; format 2 adds serialized-row integrity data. App-role access is explicitly revoked. The application transaction locks the ten canonical tables and staging/receipt tables to serialize comparison and inserts, locks the active actor against concurrent disabling, validates pinned source/payload/counts, and processes dependency order. It compares mapped canonical fields after casting through the actual table type. Original natural keys and deterministic UUID/receipt/request identities must resolve to one identical row. Matching rows are skipped; any differing identity, business field or metadata fails with no overwrite. After a completed application, missing rows also fail rather than silently repairing drift.

Only triggers calling the named known HR/sales/catalogue stamp/audit functions are suspended inside that application transaction. This includes the catalogue guard because it writes stamp; the pinned validated facts still pass physical field/check/FK constraints and active-parent guards. Internal FK triggers, lifecycle guards, reserved-value guards, unknown triggers, RLS and grants remain intact. Original trigger modes **O/D/R/A** are restored and checked before commit. PostgreSQL transactional DDL restores them on an aborted import as well. No broad `DISABLE TRIGGER ALL`, replication-role switch or policy change is used.

After insertion the script compares every imported sale with `erp_sale_totals`, checks the grand totals/credit, and checks normal history/payment RPC rejection of `legacy`. It appends one current audit event classified `legacy_reference_import`, with real actor/import time, source/payload hashes, source counts, actually inserted counts and anomaly summary. That is an import event, not a historical action. A restricted `hope_reference.applications` receipt points to the same event. Replay verifies those records and emits no duplicate audit.

The primary can inspect restricted source provenance and independently verify report totals:

```sql
SELECT data->>'sourceTable', data->'sourceKey', data->'sourceData',
       data->'sourceMetadata', data->>'targetTable', data->'targetData', data->'evidence'
FROM hope_reference.rows
WHERE source_sha256='6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7'
  AND format_version=2 ORDER BY ordinal;

SELECT count(*) AS sales, sum(total) AS revenue, sum(paid) AS paid, sum(balance) AS balance
FROM public.erp_report_sale_totals WHERE saleno BETWEEN 'TR000001' AND 'TR000124';
SELECT * FROM public.erp_sale_totals('TR000093');
```

Verification here: **12/12 Node tests passed**, including the original source, full payload reproduction, literal/code separation, exact rounding, source identity mapping, normal-RPC source validators and import-script safeguards. No PostgreSQL/PGlite, build, hosted operation or commit ran. The primary still needs to apply the migration, run import twice, test denial/conflict/rollback behavior, and verify report totals in its isolated database. Worker creation was denied by this session's tool permissions, so no independent child review is claimed.
