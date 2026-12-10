# Disposable payment HTTP acceptance

The remaining paid journey requires real GoTrue, Next, PostgREST and PostgreSQL. Production payment writes remain prohibited: paid sales cannot be deleted and receipts have no reversal route. Use the separate local stack below. Offline tests of the runner do not establish this integration result.

![Disposable stack, real transport and independent database checks](local-http.svg)

At **2026-12-11 06:36 +08:00**, the bounded readiness check found **228.93 MiB free RAM**, no Docker Linux engine and an unknown image cache. No stack, build, Auth fixture or payment was started. The existing production deployment and data remain outside this preparation.

The [reviewed preparation](http://127.0.0.1:43179/open/1d8a25db-0c40-428a-8064-58c8c70df4f3/reviewed-preparation-20261211.safe.json) records project `hope-erp-http-0d735d6b79444b039158e81c507d1914`, configuration hash, all **202 current source files** and **42 byte-identical migration copies**. The files live under the task's existing local artifact directory, in `stack-0d735d6b79444b039158e81c507d1914`. The runner compares actual source/configuration/binary bytes before execution. The preceding `stack-01a2621a80517a32bea7fb119639f33e` remains preserved with its stale source binding and must not be used for the corrected runner.

| Component | Prepared setting |
|---|---|
| API / database / shadow | `127.0.0.1`, ports `61521 / 61522 / 61520` |
| Separately built Next application | `127.0.0.1:61540` |
| PostgreSQL | Major version 17; record the actual full runtime version |
| Optional services and seed data | Disabled; no imported or demo data copied |
| Auth | Public signup disabled, email confirmations retained; isolated synthetic actor uses explicit local admin provisioning |
| Link / environment files | No hosted project link, `.env` or production credential copied |
| ERP source copies | `erp-migrations/`; normal `supabase/migrations/` remains empty |

Before starting, recheck free memory, disk, excluded/reserved ports and the existing Docker Linux engine. The previous 1 GiB free-memory threshold is a minimum gate, not evidence that the complete stack and Next compilation fit. Inventory cached images and their actual requirements before downloading. Preserve unrelated processes, stacks and production settings.

The saved scratch stack already has a preparation marker and generated SQL. After the Windows build-cleanup correction and source review, the coordinator independently matched its configuration, all 42 raw migration copies, 202 source files and both executable hashes; SQL reproduced byte for byte (655,446 bytes, SHA-256 `4afe63b094b6c4768831ccd7063e4d126a151b06116ed14bd105774b87b4b232`). The final repository suite has **291 passes, zero failures, six infrastructure skips and one native-process-probe skip** (298 tests). This includes **16 passing offline tooling checks**; the native synthetic root/child/grandchild probe requires explicit `ERP_LOCAL_HTTP_PROCESS_TEST=1` after a capacity review. Its prior author-reported three scenarios retain their separate scope. SQL application, real Next integration, payment acceptance and stack disposal remain unexecuted.

The following is the preparation command already run for the saved stack; do not rerun it there. A fresh owned stack needs a new project ID, unused ports and configuration before its own offline preparation. Preparation binds source, local configuration and application port without contacting or starting services, creates files exclusively and refuses to overwrite an existing marker:

```powershell
$stack = 'C:/Users/nekoc/AppData/Local/Temp/opencode/hope-erp-isolated-http/stack-0d735d6b79444b039158e81c507d1914'
$psql = 'C:/Users/nekoc/AppData/Local/Temp/opencode/hope-erp-postgres-17.12/pgsql/bin/psql.exe'
node scripts/test-erp-local-http.mjs --prepare --stack $stack --psql $psql --next-port 61540
```

Preparation emits `erp-local-http.prepared.json` and `erp-local-http.migrations.sql` in the scratch directory. The first records `runtimeAcceptance: NOT_RUN`; the second records syntax/operator compatibility as `UNEXECUTED`. Keep the ordinary CLI migration directory empty. The schema transaction checks the literal local host/port, PostgreSQL 17, database owner, empty Auth/business state and empty migration ledger before applying the exact 42 sources and their one-source ledger rows. It establishes the unique database comment in the same transaction and refuses repeated or partial application. It creates no synthetic Auth schema.

After the engine, images, capacity and exact scratch-project prerequisites are verified, start only this stack:

```powershell
& .\node_modules\.bin\supabase.cmd start --workdir $stack --exclude realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
```

Apply the generated schema separately with the scratch database's local password. Obtain it privately from the exact scratch CLI status; keep keys and status output out of receipts. The explicit password prompt overrides saved passwords, and clearing the two libpq routing overrides preserves the literal local target:

```powershell
$previousPgHostAddress = $env:PGHOSTADDR
$previousPgService = $env:PGSERVICE
try {
  $env:PGHOSTADDR = $null
  $env:PGSERVICE = $null
  & $psql -X -W -h 127.0.0.1 -p 61522 -U postgres -d postgres -v ON_ERROR_STOP=1 --file "$stack/erp-local-http.migrations.sql"
  if ($LASTEXITCODE -ne 0) { throw 'Local schema application failed; inspect before continuing.' }
} finally {
  $env:PGHOSTADDR = $previousPgHostAddress
  $env:PGSERVICE = $previousPgService
}
```

Then invoke the explicit execution mode. It first requires the exact source ledger, unique database comment and empty fixture/Auth tables; it applies no schema itself:

```powershell
node scripts/test-erp-local-http.mjs --run --apply --stack $stack --psql $psql
```

The runner derives local endpoints from the exact CLI project and verifies the container identities, signed local keys and owned Next listener. It compiles a scratch copy with local values at build and startup. On Windows, the build enters a kill-on-close Job Object while suspended, before workers can fork; completion requires proof of zero active processes in that job. Missing or malformed wrapper evidence leaves cleanup unconfirmed. It then obtains a genuine password-login bearer for its generated local actor. Every application operation uses the real HTTP routes. The isolated account is test bootstrap data, not proof of the normal emailed registration/approval/setup lifecycle.

| Observation | Total | Paid | Balance |
|---|---:|---:|---:|
| One line, quantity 1, saved price 100.00 | 100.00 | 0.00 | 100.00 |
| Cash receipt 25.00 | 100.00 | 25.00 | 75.00 |
| Cash receipt 75.00 | 100.00 | 100.00 | 0.00 |

Replay each exact request ID and payload, require the original receipt identity and only two persisted payments, and reject changed replay payloads and overpayment. Paid header, line and sale mutations must be denied without altering saved data. Reconcile both balance reports with snapshots and independent read-only PostgreSQL totals and actor-attributed audits. Record source hashes, build ID, service versions, request results and cleanup; exclude passwords, keys, bearer tokens and provider response bodies.

One runtime attempt is allowed per stack. Its durable started marker survives failure; an uncertain request is never automatically retried. The safe receipt records results while excluding passwords, keys, bearer tokens and raw error output. Aggregate cleanup requires both confirmed build-tree disposal and captured Next server shutdown; an absent server cannot mask unconfirmed build cleanup. Business rows remain until disposal of the entire disposable stack. Once the evidence is retained and the exact project is verified, remove only its containers and volumes with the installed CLI's scoped command:

```powershell
& .\node_modules\.bin\supabase.cmd stop --workdir $stack --project-id hope-erp-http-0d735d6b79444b039158e81c507d1914 --no-backup
```

Verify that this project's containers, volumes and owned listeners are absent. A runtime result without cleanup evidence is incomplete. No execution, cleanup or paid acceptance is claimed by this runbook. SMTP delivery, automatic Git deployment and genuine owner/team acceptance retain their separate gates in the [release register](release-evidence.md).
