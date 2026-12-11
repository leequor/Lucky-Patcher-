# Exact-target ERP schema cutover

Prepared for Supabase project `yzdkyfdbgjyzfupmsjbx`, database/owner `postgres`, PostgreSQL **17.12**, and the **40** current 14-digit ERP migrations. This document and its Node checks are preparation evidence. They do **not** establish that hosted SQL ran.

![One transaction, two explicit endings](cutover.svg)

## Review and run

Run from this checkout. Offline preparation reads every migration and writes SQL plus a SHA-256 manifest without invoking the CLI:

```powershell
node --test --test-concurrency=1 tests/erp-cutover.test.mjs tests/erp-signup-ownership.test.mjs tests/public-upgrade-contract.test.mjs
node scripts/erp-cutover.mjs --prepare
```

Artifacts stay under `C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-cutover\run-*`. There is no arbitrary output, host, DSN, project-ref or migration-directory argument. SQL files contain repository migration source, not business rows or credentials. Files use exclusive creation and restrictive create modes; on Windows, access ultimately follows the task temp directory's NTFS ACLs. Nothing opens automatically.

Before execution, the coordinator must independently review the generated SQL/manifest, the populated snapshot preservation result, and the session's authorization. The intended checkout's normal Supabase link must match: `supabase/config.toml` declares `hope-inc-erp`, and the installed CLI 2.122 stores the fixed ref in `supabase/.temp/linked-project.json` under `ref`. Older `supabase/.temp/project-ref` metadata is also accepted. At least one format must exist; when both exist, both must match the fixed ref. Malformed JSON, a missing JSON ref, or conflicting/stale legacy metadata stops execution. The script reads only this nonsecret link metadata; it never reads `.env`, password files or API keys. The existing CLI handles its established authentication. The coordinator confirmed the current JSON link already matches; no relinking is required.

The read-only preflight command is:

```powershell
node scripts/erp-cutover.mjs --preflight
```

The default performs the full DDL rehearsal and **rolls it back**:

```powershell
node scripts/erp-cutover.mjs --dry-run
# Equivalent default:
node scripts/erp-cutover.mjs
```

Only after that run returns `rolled-back-verified`, use its exact private receipt for the explicit apply:

```powershell
node scripts/erp-cutover.mjs --apply --receipt 'C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-cutover\run-<dry-run>\receipt.private.json'
```

`--apply --prepare --receipt <receipt>` prepares a reviewable COMMIT artifact without executing it. The coordinator should execute through the script so link, source, preflight, and independent post-transaction checks all run. The generated SQL is not portable to another target: every CLI invocation uses the installed wrapper with this exact command contract:

```powershell
node node_modules/supabase/dist/supabase.js db query --linked `
  --project-ref yzdkyfdbgjyzfupmsjbx --file '<generated.sql>' `
  --output-format json --agent yes --log-level none
```

`--prepare` prints argv arrays for review; arrays are not shell strings. Do not concatenate or evaluate them as commands.

## Transaction and reconciliation

Preflight uses `REPEATABLE READ READ ONLY` and `ROLLBACK`. It returns schema identities and hashes, original table counts/MD5s, exact ledger-row hashes, and ERP source hashes only. The first run requires exactly these legacy versions, with no ERP ledger or canonical tables yet:

```text
202610260001
202610270001 .. 202610270008
202611231300
202611231400
202612100001
```

The initial public table inventory must be exactly `customers`, `devices`, `invoices`, `part_price_events`, `parts`, `profiles`, `ticket_events`, `ticket_parts`, and `tickets`. Original `public.handle_new_user()` and `auth.users/on_auth_user_created` must exist. A complete repeated cutover instead requires all 40 exact ERP ledger entries, all 22 ERP public tables, the three reference-staging tables, and the original private preservation receipt. Partial/unknown ledgers and canonical-table collisions fail closed; the tool never attempts ledger repair.

Hosted `auth.users` belongs to `supabase_auth_admin`; migration role `postgres` has TRIGGER privilege without ownership or membership in that role. ERP therefore creates `public.erp_handle_new_user()` and `auth.users/erp_on_auth_user_created` under those separate names from the initial migration. The three handler definitions and final privilege revocation all target the ERP function. The original Patchwork function and trigger keep their names, OIDs, definitions and privileges throughout. Both signup paths continue to run for new Auth users.

The five signup migration filenames remain in the 40-file chain. The early `preserve_patchwork_signup` file is now a read-only reserved-ERP-name guard; `restore_patchwork_signup` contains only the pending-User backfill and disabled-module insert. No migration renames, replaces, drops or alters the original signup objects. These source edits are valid for this target's verified unapplied ERP chain. The upstream payment-balance view is retained under unique version `20261211110000_payment_balance_compatibility.sql`, keeping cent-rounded canonical totals and direct application access revoked. Earlier generated SQL, source manifests and dry-run receipts are superseded; prepare and rehearse the current hashes again before apply. Existing Auth identities receive role `user`, status `pending`, password setup required and all five modules disabled, with no automatic legacy-role carryover.

The mutation SQL uses one transaction as database owner `postgres`, `READ COMMITTED`, transaction advisory lock `721904732`, `lock_timeout=5s`, `statement_timeout=120s`, and `idle_in_transaction_session_timeout=180s`. It locks `auth.users`, the nine original tables, and the migration ledger before taking its preservation baseline. `READ COMMITTED` avoids pinning a stale snapshot before those locks are obtained; the held table locks prevent original-table writes during the comparison. Lock contention can stop the command. Auth signups and original application writes may briefly wait, so the coordinator owns scheduling the operation.

Every original table's sorted PostgreSQL JSON text contributes to a row count and MD5 fingerprint. Original table metadata, columns/defaults/grants, constraints, indexes, policies and trigger inventories are hashed; public nonextension routines and their OIDs, definitions, owners and ACLs are hashed; original triggers, public-schema grants and applicable default ACLs are compared by identity/hash. The first baseline survives in the private receipt. Later runs compare original object identities against that baseline rather than accidentally treating new ERP routines as legacy.

Migration parsing consumes quoted identifiers, normal/escape strings, dollar bodies, line comments, and nested block comments before recognizing statement boundaries. Only a paired, bare top-level `BEGIN; ... COMMIT;` wrapper is removed. Inner function `BEGIN/END`, comments, and strings remain intact. Other transaction controls, procedure creation/calls, unsupported routine languages, psql commands, malformed quoting, concurrent indexes, and nonreviewed extensions are rejected. This is a deliberately bounded lexer for the reviewed chain, not a general SQL/security parser; arbitrary new dynamic SQL needs independent review.

Each pending migration executes its original statements in order. The same transaction inserts its `version`, filename-derived `name`, and a one-element `statements` array containing the **entire original UTF-8 file**, including comments, line endings and any wrapper. Receipts record the original bytes' SHA-256 and size. PostgreSQL independently hashes the ledger source for exact repeat detection. Altered bytes, changed names, missing bodies, or a different statements-array shape are mismatches. All 12 legacy ledger rows remain byte-for-byte represented by the same full-row JSON hashes before and after.

Before ending, SQL checks original fingerprints and object identities, all 52 ledger rows and 40 source hashes, final table inventories, the preserved legacy signup identity, the separate ERP signup routine, and the 41-right catalogue. The default ends in `ROLLBACK`; only explicit apply ends in `COMMIT`. The script then performs another read-only preflight to confirm persistent ledger/source hashes and original catalog identities. Only a successful confirmation produces `receipt.private.json` and a verified status. No raw row, Auth identity, routine body, ledger statement, provider error, stdout or stderr dump is written to a receipt or printed.

Row preservation is proved by the transaction's matching `before_fingerprints` and `after_fingerprints` while it still holds the original-table locks. After COMMIT or ROLLBACK releases those locks, normal application traffic may change rows before the independent read. Receipts retain the locked comparison unchanged and store that later observation under `confirmation_fingerprints`, with `rows_changed_after_transaction`; stdout reports `rowsChangedAfterTransaction` and the current counts/hashes. Later row changes do not invalidate a successful cutover. Ledger/source/catalog mismatches or a missing/mismatched locked preservation result still fail verification.

## Repeats and uncertain transport outcomes

With the private receipt, repeat preflight validates existing source bytes and preserved objects:

```powershell
node scripts/erp-cutover.mjs --preflight --receipt '<verified-receipt.private.json>'
```

A full exact match returns `already-applied`. A subsequent dry run/apply with that receipt reconciles existing state and skips all 40 migrations; it does not rewrite their ledger entries. Business rows may legitimately change between separate executions; each transaction compares its own before/after rows, while original object identities and legacy ledger hashes remain anchored to the first receipt.

If a CLI request times out, loses its response, or post-transaction confirmation fails, the outcome is **unknown**, not failed/rolled back by assertion. Keep the run directory and verified dry-run receipt. Use the read-only command with that receipt to distinguish 12 legacy entries from 52 exact entries before deciding what to do. Never rerun a write merely because a response was lost. The pre-dispatch `prepared.json` and SQL hash remain evidence, but a prepared record is not a verified receipt and cannot authorize apply. A committed receipt does not supply an automatic destructive reverse migration; post-COMMIT recovery requires a separately reviewed restoration/forward repair plan and the existing backup.

Failures after artifact creation report the retained run directory. CLI failures expose only allowlisted PostgreSQL SQLSTATE codes and known `CUTOVER_*` markers from structured JSON error fields, plus an exact current migration filename when supplied in a structured filename field. Bare logs, unknown tokens, paths, SQL bodies, message/detail text, stdout/stderr dumps and credentials stay withheld. If the CLI supplies no recognized structured diagnostic, the error remains generic; absence of diagnostics does not establish rollback. Query and main accept injectable boundaries for local regression tests, while normal commands always use the installed fixed-target runner. No failure triggers an automatic retry.

## Scope and limits

- The 12 hosted legacy migrations have no matching local migration files. This tool preserves that ledger and adds 40 source-backed entries. Stock `db push`/`migration repair` is **not** interchangeable with this cutover; do not mark the old versions reverted, skip history, or run `--include-all` to silence the discrepancy.
- This is schema/ledger work. It does not import Hope reference business data, choose/bootstrap an ERP owner, promote Patchwork administrators, change Auth settings/passwords, send email, deploy the application, or verify hosted app permissions. The backfill creates pending ERP profiles as specified by the reviewed migration.
- Catalog/row hashes do not prove application runtime behavior, full Supabase recovery, platform role configuration, Storage, Realtime, extension internals or external effects. Sequence counters, Auth data, and complete ERP catalog drift are not backed up by these receipts. PostgreSQL sequence operations and external effects are not generally transactional; the reviewed source must remain free of such calls against legacy data.
- Local Node tests exercise real migration parsing/assembly, the distinct signup-name contract and synthetic preflight/receipt guards. They do not parse SQL with PostgreSQL or execute the generated owner transaction. The existing disposable PostgreSQL 17.12 concurrency harness owns the separate nonowner Auth regression and negative control: legacy `ALTER TRIGGER` must fail with `42501` while the ERP chain succeeds. Its runtime result must be reported separately. The coordinator owns independent review, target-version rehearsal, dry run, apply and confirmation.

## Verified local ownership evidence

The separate concurrency worker completed the PostgreSQL **17.12** ownership fixture on 2026-12-11 at 01:25 +08:00. Its [saved result](http://127.0.0.1:43179/open/dd5e539f-b870-4a1e-be14-8b06323c44f8/result.json) has SHA-256 `ec950951a01262f6cf884df54a26f8ccfb2aabc26f0b9848682bb1c6c63ef7f1`. The cutover worker independently reread that receipt and matched all **40** migration filenames/hashes against the current sources.

All migrations succeeded as actual session/current role `postgres`, with superuser and BYPASSRLS disabled, no Auth-owner membership, and ordinary TRIGGER/REFERENCES privileges. Renaming the legacy Auth trigger failed with `42501`; original function OID `16421`, trigger OID `16422`, definitions, owner, ACL and enabled state matched before/after. The existing synthetic Auth row, including a nonempty opaque password hash, retained its complete row hash. New signup with hostile metadata created both the legacy profile and a pending ERP User requiring setup, no approval and five disabled modules; the existing Auth identity backfilled pending. The ERP function/trigger coexisted under their separate names. All eight concurrency schedules passed with seven observed lock barriers, and the temporary cluster was stopped and removed. This is local synthetic ownership/concurrency evidence; populated-snapshot preservation and hosted cutover execution have separate receipts and remain coordinator-owned.

## Incremental reference workflow release

The original cutover loader is frozen at the 40 sources ending in `20261211110000_payment_balance_compatibility.sql`. Use [erp-reference-upgrade.mjs](../../scripts/erp-reference-upgrade.mjs) for `20261211120000_reference_workflow_parity.sql`. It expects the 52 existing ledger entries and replaces only six reviewed routine definitions; it adds one ledger entry. It changes no business row, Auth credential or original migration source.

```powershell
node scripts/erp-reference-upgrade.mjs --preflight
node scripts/erp-reference-upgrade.mjs --dry-run
node scripts/erp-reference-upgrade.mjs --apply '<exact rolled-back-verified receipt.json>'
```

Artifacts use `reference-upgrade-*` directories under the same approved cutover root. Apply requires the exact reviewed source manifest, target project and rehearsal baseline. The SQL locks Auth, all original/ERP/reference tables and the ledger, then compares data hashes, table inventories, catalog/RLS/ACL/trigger hashes, legacy ledger entries and all routine contracts. It separately compares all six target definitions before replacement. After replacement it verifies preservation and the 53-entry ledger, then independently confirms either rollback or commit. An already-applied preflight checks all 41 source hashes and never resubmits a schema write. An uncertain transport outcome requires read-only reconciliation before any retry.

The six replacements enforce required customer fields on create/edit, retain imported history actions on authorized edits, expose actual payment stamps only to elevated roles and return search-scoped elevated status counts for Sales, Employees, Jobs and Departments. Historical missing customer fields survive no-op and separate lifecycle operations. Imported rows, saved monetary values and unknown historical stamps stay intact. Local contract checks and independent source review passed; the release evidence records the separately observed PostgreSQL and hosted receipts.

Preservation arrays use explicit `COLLATE "C"` ordering for schema identities and routine identities. This matches the original catalog's byte order even when production's default text collation treats punctuation differently; comparison scope and hashes are unchanged. The original mismatch was observed before any routine replacement, then the corrected read-only projection and hosted rollback rehearsal both passed.

## Account email delivery

The live project's read-only SMTP inspection on 2026-12-11 found custom SMTP
disabled, with no host, port, sender address or username. The task's local and
saved production environment files also contain no mail-provider configuration.
Supabase's [built-in sender restrictions](https://supabase.com/docs/guides/auth/auth-smtp)
limit delivery to project-team addresses. A successful Auth response accepts a
request; it does not establish inbox delivery.

Configure the operator's verified sender privately in the project's
[SMTP settings](https://supabase.com/dashboard/project/yzdkyfdbgjyzfupmsjbx/auth/smtp):
host, port, username, password, verified From address and sender name. Keep
credentials out of Git, chat, evidence files and command arguments. Retain the
production Site URL and `https://patchwork-production.vercel.app/**` redirect
allowlist. The operator must verify sender/domain setup with the chosen provider
and then check a real registration confirmation, approved password-setup link
and ordinary recovery message. No automatic email-confirmation or password
bypass substitutes for this delivery check.

New registrations provide names and email first. After email confirmation and
Superadmin approval, the recipient chooses a password through the one-time
setup email; subsequent sign-ins reuse that email and password. Approval alone
retains pending access. An accepted request still needs an observed email and
successful setup before the normal journey can be marked verified.

An unresolved mail attempt requires inspection before another send. Known
provider rejection can release its matching reservation; a timeout or gateway
failure may have reached the provider and must remain unresolved. Never clear
or replace a pending attempt merely to force a retry. The account/version and
token checks prevent a late response from restoring an outdated setup link.
The release evidence records the separate database/application verification and
the outstanding sender prerequisite.

## Incremental password-setup release

The original 41 source files and their 53 hosted ledger entries remain immutable.
`.gitattributes` disables migration newline normalization so Git stores and
checks out their exact existing bytes, including historical mixed line endings.
Use `scripts/erp-mail-upgrade.mjs` for the additive
`20261211130000_password_setup_delivery.sql` release:

```powershell
node scripts/erp-mail-upgrade.mjs --preflight
node scripts/erp-mail-upgrade.mjs --dry-run
node scripts/erp-mail-upgrade.mjs --apply '<exact rolled-back-verified receipt.json>'
```

The default is read-only preflight. The operator requires the fixed linked
project, PostgreSQL 17.12, owner `postgres`, the exact 41-source baseline and an
unchanged rehearsal receipt before applying entry 54. It preserves all 35
existing table fingerprints and unrelated catalogue/security objects. The
transaction adds one private reservation table and three authenticated,
Superadmin-guarded delivery routines, replaces the three reviewed setup/Auth
routine bodies, and revokes direct application use of the old issuance routine.
Auth credentials and business rows are not migration targets.

A setup request reserves without replacing the current application token,
contacts the provider, then publishes only after acceptance and an unchanged
account/setup state. Publication replay preserves progress. A known provider
rejection cancels only its exact reservation; an uncertain outcome stays
unresolved for operator inspection. Recovery verification that clears an Auth
password cannot count as installing the recipient's chosen password. Completion
also requires a current nonblank Auth hash and post-issuance password progress.

Artifacts use `mail-upgrade-*` beneath the approved cutover root. A lost response
requires a new read-only preflight and inspection of the retained artifacts;
never retry a schema write blindly. This release changes no SMTP configuration
and does not establish inbox delivery. Actual local and hosted outcomes belong
in the release evidence after their commands finish.

## Screenshot-fix release: 54 to 60 entries

Use `scripts/erp-followup-upgrade.mjs` for the six additive sources dated
`20261211140000` through `20261211145000`. Keep the existing 42 sources and
54 ledger entries unchanged. The new release covers HR account isolation,
Sales lookups, report export snapshots, whole sale quantities, product inventory
and employee archive guards.

```powershell
node scripts/erp-followup-upgrade.mjs --preflight
node scripts/erp-followup-upgrade.mjs --dry-run
node scripts/erp-followup-upgrade.mjs --apply '<reviewed receipt.json>' '<reviewed SHA256>'
```

The operator binds the exact project, PostgreSQL version, source/helper hashes,
catalogue contracts, permissions and every current table fingerprint. Apply
requires the independently reviewed `rolled-back-verified` receipt and its
SHA-256. The locked transaction refuses drift and confirms all 60 ledger entries
with a fresh read. New stock tables start empty: existing products remain
**Not counted** until an administrator records a physical count.

If live account/setup activity changes the baseline before transaction assembly,
inspect the saved read-only preflight, then obtain a fresh rollback receipt and
review. If a transaction response is uncertain, inspect the actual ledger and
retained artifacts before taking further action; never repeat a write blindly.
Promote the matched application only after database confirmation. Record the
provider/source/alias, protected reads and final preservation in
[release evidence](release-evidence.md), alongside its
[verification diagram](release-evidence.svg).

## Broader reversible archive release: 60 to 62 entries

Use `scripts/erp-archive-upgrade.mjs` for the two additive sources
`20261211150000_hr_reversible_archive.sql` and
`20261211151000_customer_reversible_archive.sql`. The48 already-applied sources
and60 ledger rows remain unchanged. Only nine existing routine bodies may change;
owners, identities, signatures, grants, tables, views, policies and triggers stay
bound to the full catalogue snapshot. All38 current table fingerprints, including
stock/allocation, Auth and reference tables, must match inside the locked transaction.

```powershell
node scripts/erp-archive-upgrade.mjs --preflight
node scripts/erp-archive-upgrade.mjs --dry-run
node scripts/erp-archive-upgrade.mjs --apply '<reviewed receipt.json>' '<reviewed SHA256>'
```

Apply requires the exact independently reviewed rollback receipt and digest, all50
source hashes and six helper hashes, an unchanged fresh60-entry baseline and a
fresh62-entry readback. Partial ledgers and uncertain results require read-only
reconciliation; no automatic write retry is permitted. The release preserves
existing child records and financial amounts. Existing debt remains collectible
after customer archive; new sales/header changes still require active parents.
Promote the matching application after verified database completion. Record the
actual outcome in [release evidence](release-evidence.md).

## Business timezone configuration

The authorized database default is now `Asia/Manila` (UTC+8). The fixed-target
`scripts/set-erp-timezone.sql` persisted this setting without changing existing
timestamp values or migration ledger entries; it has already been applied.
Protected ERP API clients also request `Prefer: timezone=Asia/Manila` per database
request, covering previously established PostgREST pool sessions. Date-only
business records stay unchanged. Display formatting is handled separately by
`app/lib/business-time.mjs`; raw audit JSON retains the original evidence.

The December 11 authorized60→62 release is already installed and independently
read back. Do not repeat its apply. The retained committed receipt is
`archive-OlXPWI/receipt.json`, SHA-256
`549768c3e798bca12d71ec72fb471101d331ade199219adabc367d5bb5f3c549`;
`archive-bCz1WI` confirms the already-applied62-entry state. Follow the release
register for the matching application deployment and later preservation reads.
