# Patchwork public-schema snapshot

Bounded, read-only preservation artifact for the existing Patchwork repair application. It is not a general-purpose Supabase backup and is not permission to mutate, restore over, or drop the linked project.

## Capture

From this checkout, first confirm the intended private backup directory exists outside every Git worktree. Then run:

```powershell
node scripts/public-snapshot.mjs `
  'C:\Users\nekoc\.local\share\opencode\worktree\4a74c0\hope-erp-design-20261210' `
  'C:\Users\nekoc\Patchwork Backups\2026-12-10 ERP redesign da1366'
```

The first path is the already-authorized primary checkout containing the existing Supabase CLI installation. The command checks that the second path is outside the primary checkout, current checkout and shared Git directory, creates a uniquely named directory, writes the SQL privately, and invokes only `supabase db query --linked --project-ref yzdkyfdbgjyzfupmsjbx --file <query>`. It does not accept a host, DSN, destination project, or restore command.

The SQL explicitly starts one `REPEATABLE READ READ ONLY` transaction. It sets a bounded query timeout and deterministic textual settings, snapshots all nine allow-listed public base tables in the same MVCC snapshot, and captures their JSON rows as text produced by PostgreSQL before the CLI parses its response. Validation requires `transaction_read_only=on`, `repeatable read`, the expected table and sequence inventories, exact row counts and MD5 row fingerprints. A SHA-256 covers the saved private snapshot file.

The returned console/manifest contain table names, counts, row fingerprints, schema object counts, file size/hash and paths only. Raw rows, the provider response and the snapshot are saved only in the chosen private backup directory with restrictive file-create modes. The pre-existing zero-byte `patchwork-hosted-public-schema.sql` is retained and never treated as evidence of a backup.

## Disposable restore check

After capture completes, with no other PGlite test active, run once:

```powershell
$env:PGLITE_MODULE = 'C:\Users\nekoc\AppData\Local\npm-cache\_npx\5451a941ffe99421\node_modules\@electric-sql\pglite'
node --max-old-space-size=256 --wasm-num-compilation-tasks=1 --liftoff-only `
  scripts/check-public-snapshot.mjs `
  'C:\Users\nekoc\Patchwork Backups\2026-12-10 ERP redesign da1366\<capture-directory>\snapshot.private.json'
```

The default mode accepts a snapshot file and performs the restore check only. It opens one temporary PGlite instance using the existing platform bootstrap, creates captured objects and imports exact row JSON via PostgreSQL, then compares recaptured row counts/fingerprints and supported catalog definitions. It has no network client, destination URL, or hosted write path. Temporary bootstrap files are removed in `finally`; the sanitized restore report stays beside the private snapshot.

## Optional populated ERP migration check

The primary can run this mode once, with no other PGlite process active:

```powershell
$env:PGLITE_MODULE = 'C:\Users\nekoc\AppData\Local\npm-cache\_npx\5451a941ffe99421\node_modules\@electric-sql\pglite'
node --max-old-space-size=256 --wasm-num-compilation-tasks=1 --liftoff-only `
  scripts/check-public-snapshot.mjs `
  'C:\Users\nekoc\Patchwork Backups\2026-12-10 ERP redesign da1366\public-snapshot-2026-12-10T13-43-40-105Z\snapshot.private.json' `
  --with-erp
```

Only after every existing restore/round-trip comparison passes, `--with-erp` reads all versioned `supabase/migrations/*.sql` files from this checkout in filename order and executes each against the same restored, populated database. It restores normal function-body validation and the `public` search path for migration execution. It does not create another database, restore the snapshot twice, skip a failed migration, or accept a separate migration directory.

After the last migration, it recaptures the original nine tables and compares row counts, independently recomputed JSON-byte fingerprints, column definitions and table metadata. Original tables must retain their complete captured constraint, index, policy and public-trigger inventories. Original routines, enum labels, sequence definitions/counters, ownership, object grants and default privileges are also compared using the same supported projections as the baseline check. New ERP objects are outside this preservation subset; their presence does not weaken the baseline check or excuse replacing an original object. This is not a general snapshot/export of the new ERP catalog.

Success adds an `erpUpgrade` section to the private restore report with migration filenames/SHA-256s and original table/object counts and hashes. A SQL error stops at its migration filename/SQLSTATE and any structured schema object identifiers supplied by PostgreSQL. A preservation mismatch reports only missing, added or changed schema object identities. Raw rows, routine bodies, constraint definitions, SQL error messages/details and provider responses are never printed or copied into the report. Failed combined checks produce no success report; the original snapshot and manifest remain unchanged.

Patchwork's `public.handle_new_user()` and `auth.users/on_auth_user_created` retain their original names, OIDs, definitions and privileges. The unapplied ERP chain now creates `public.erp_handle_new_user()` and `auth.users/erp_on_auth_user_created` from the initial ERP migration. Later ERP handler replacements and the final privilege revocation target only that ERP function. The early preservation file checks reserved ERP names without modifying schema objects; the final file backfills only pending User profiles with setup required and modules disabled. No legacy role is carried over automatically. The original-routine and trigger comparisons still reject any changed definition or privilege.

The coordinator's hosted catalog probe found `auth.users` owned by `supabase_auth_admin`, with migration role `postgres` lacking ownership/membership but holding TRIGGER privilege. The earlier rename workflow required table ownership and failed with `42501`; creating the separately named ERP trigger uses the granted privilege. A new lightweight source contract prevents legacy signup mutations. The disposable PostgreSQL 17.12 concurrency harness separately passed all 40 migrations as an actual nonowner, nonsuperuser migration role, preserving legacy signup identities and the existing synthetic Auth row hash while provisioning pending ERP accounts. Its saved receipt and current source-hash comparison are recorded in [the guarded cutover runbook and diagram](cutover.md). That local ownership proof is separate from populated-snapshot preservation: a populated result must match the current migration hashes before being used for this chain's acceptance. Hosted ledger reconciliation and rollback rehearsal remain coordinator-owned.

### Forward migrations and ledger limits

This mode deliberately replays every local versioned file. It does not restore or consult `supabase_migrations.schema_migrations`, calculate which versions a hosted project has applied, repair a migration ledger, or prove that edited historical migrations will run during a live upgrade. Passing a fresh-schema suite and passing this populated preservation check are separate requirements.

A hosted deployment still requires the primary to reconcile the real applied versions. The namespaced source edits apply to the target's verified unapplied ERP chain; already-applied ERP versions would require separately reviewed forward migrations. Renaming or replacing a Patchwork-owned routine/trigger, silently skipping its comparison, or marking a historical migration applied would not establish preservation. This checker neither performs nor authorizes that deployment or ledger change.

The Node-only contract check uses synthetic snapshots and an injected recording database; it never starts PGlite or reads the private backup:

```powershell
node --test --test-concurrency=1 tests/public-snapshot.test.mjs tests/public-upgrade-contract.test.mjs tests/erp-signup-ownership.test.mjs
```

## Verified capture

Captured on 2026-12-10 from PostgreSQL **17.12**, as role `postgres`, in read-only repeatable-read transaction, MVCC snapshot `2156:2156:`. The saved file is 328,478 bytes, SHA-256 `c9819aeaabc1b45ea57da760729d70bd667435ca74b77900e28b6ea35fad35d5`.

| Public table | Rows | MD5 of sorted PostgreSQL JSON text |
|---|---:|---|
| `customers` | 13 | `9ac9e60a5716299c835721dccc9b9979` |
| `devices` | 13 | `eae1453ab473acc07e958aae10e3fe17` |
| `invoices` | 6 | `71ef5cf6a9890529ab965b9bd74b6d55` |
| `part_price_events` | 14 | `3efcc0715beb2cf16c426d1db07368d1` |
| `parts` | 12 | `41ae8296f14a6edb88c8eb66d2806183` |
| `profiles` | 5 | `85c5a57efd10dde19ce488f034ee48a8` |
| `ticket_events` | 49 | `4b82be199d25c3bd48df7e1e2c4c3637` |
| `ticket_parts` | 10 | `84a44c0539a20f239b3646bad3add076` |
| `tickets` | 15 | `17ad828b9d2fd52e71d82767d2b44605` |

The PGlite disposable restore check completed using local PostgreSQL **19.0**. It verified those nine row fingerprints; table columns/defaults and table metadata; four enums; three sequences and values; 44 constraints; 26 indexes; 15 routines; 11 triggers; 14 RLS policies; 32 ACL objects and 306 ACL entries; and six default-privilege entries. The private report explicitly does **not** claim full Supabase recovery.

## Limits and handoff

- Sequence `last_value`/`is_called` are captured, but PostgreSQL sequence state is not MVCC. Concurrent `nextval` calls or cached allocations are not frozen by this read-only transaction. The values are point observations, not a no-write cutover guarantee.
- Auth records are not included in `public`. The disposable checker creates only ID stubs for profile foreign keys. It does not preserve password hashes, sessions, identities, MFA, email state, providers or GoTrue configuration.
- Supabase extensions and runtime services are inventoried but not reinstalled: PostgREST, Realtime/publications, Storage objects/settings, Vault secrets, networking, platform roles/memberships/attributes and migration history are outside this artifact.
- PostgreSQL 17.12 source versus local PostgreSQL 19.0 and single-connection PGlite do not prove target-version parity, concurrent transaction behavior, live RLS/runtime behavior, email delivery, or app-level routine/trigger execution.
- Physical storage, OIDs, optimizer statistics and database-wide settings are not portable schema definitions. Any unsupported public relation/type/column/grant shape is surfaced and blocks capture validation rather than being called a complete snapshot.
- The manifest and restore report contain hashes/counts only. Keep `snapshot.private.json` and `transport.json` private: they contain actual business and profile data. Do not paste them into logs or commit them.

This capture and local round-trip establish evidence for the bounded public schema/data artifact only. Preserve the original backup directory and zero-byte failure file. Primary still owns verifying the active production target and deciding how to map/rebuild/restore into the new ERP; the checker must never be pointed at a hosted database.
