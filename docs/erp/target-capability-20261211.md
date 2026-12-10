---
date: 2026-12-11
tags: [erp, deployment, capability]
status: done
---

# Target capability receipt

Historical capability inspection before cutover. [Current release evidence](release-evidence.md) records the later saved configuration, hosted migration/import and deployment; the earlier observations below retain their original scope and time.

![Current release verification boundaries](release-evidence.svg)

Checks on 2026-12-11, local time, followed by an explicitly authorized normal Vercel CLI credential refresh. No deployment, project/env/DB mutation, email, account creation, push, PR or snapshot read/write occurred. Credential values and provider response bodies are excluded.

Checkout: `C:\Users\nekoc\.local\share\opencode\worktree\4a74c0\hope-erp-design-20261210`.

| Capability | Observed result |
|---|---|
| Authorized Vercel link | `C:\Users\nekoc\patchwork-rebuilt\.vercel\project.json` matches project `prj_MeMzKoTCzVZLAT3Os2kYc1pdWl6B`, org `team_Qiz73f5QuUDfY7iOXA9LEZgo`, name `patchwork-production`. This checkout has no `.vercel/project.json`. |
| Vercel credential store | `C:\Users\nekoc\AppData\Roaming\com.vercel.cli\Data\auth.json` exists. Initially expired; normal CLI refresh now saved a valid access credential and retained a refresh credential. Stored user ID unchanged; later processes successfully reused the saved login. |
| Vercel project API | Initial HTTP 403 resolved after supported CLI refresh. Exact-project GET now returns HTTP 200 and matches both authorized IDs. Current account `leequor`; team slug `vercel-6d39`. Project/framework `patchwork-production` / `nextjs`, root directory null, configured Node.js `26.x`. Write permission remains untested. |
| Verified domain | Exact-project `/domains` GET returned HTTP 200: `patchwork-production.vercel.app`, verified=true, no further pages. This does not establish ERP application health. |
| Vercel executable | CLI 68.9.0 installed only under `C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-vercel`. Entry: `node_modules\vercel\dist\vc.js`; command shim: `node_modules\.bin\vercel.cmd`. No Vercel dependency added to the ERP checkout. |
| Supabase local link | `supabase/.temp/linked-project.json` exists and its `ref` matches `yzdkyfdbgjyzfupmsjbx`. The older `project-ref` filename is absent. |
| Supabase credential store | Windows Credential Manager entry `Supabase CLI:supabase` exists and has a credential blob. Verified by native `CredEnumerateW` restricted to `Supabase CLI*`; blob contents were not read. The fallback `C:\Users\nekoc\.supabase\access-token` is absent. |
| Supabase executable | Installed CLI 2.122.0: `node_modules/supabase/dist/supabase.js`, backed by `node_modules/@supabase/cli-windows-x64/bin/supabase.exe`. |
| Supabase SQL access | Explicitly targeted `db query --linked --project-ref yzdkyfdbgjyzfupmsjbx` succeeded. Queries used `BEGIN READ ONLY`, bounded statement timeouts and `ROLLBACK`; `transaction_read_only=on`, PostgreSQL 17.12. |
| Supabase identity command | `whoami` returned `WhoamiUnexpectedStatusError`; SQL/config read capability is independently verified. Do not infer missing credentials from this command. |
| Supabase Auth configuration | Read-only `config diff --project-ref ...` succeeded and reported the exact authorized target. Email confirmations enabled, OTP length 8, site URL configured and five redirect entries. URL values and other configuration values are omitted; redirect wildcard coverage was not assessed. |
| Current checkout private env | `.env.local` contains only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; URL matches the authorized Supabase ref. No local service-role key, APP_URL or site URL is configured there. |
| Other scoped env | `C:\Users\nekoc\patchwork-rebuilt\.env.local` has a service-role key and an expired Vercel OIDC token, but its Supabase URL does not match the authorized ref. Reuse is not established. The OIDC token is not an authenticated Vercel project-API credential receipt. |

The hosted database has nine public tables. Exact counts only:

| Table | Rows |
|---|---:|
| customers | 13 |
| devices | 13 |
| invoices | 6 |
| part_price_events | 14 |
| parts | 12 |
| profiles | 5 |
| ticket_events | 49 |
| ticket_parts | 10 |
| tickets | 15 |

Hosted ledger: 12 versions, `202610260001`, `202610270001` through `202610270008`, `202611231300`, `202611231400`, `202612100001`. The checkout has 36 migration versions and zero exact overlaps with the hosted ledger. `erp_auth_account_event` is absent. A clean ERP rebuild does not establish an upgrade path from this live Patchwork schema.

Existing helpers:

- `C:\Users\nekoc\AppData\Local\Temp\opencode\patchwork-hope-audit-20261210\verify-live.mjs`: browser login/route evidence helper; loads Patchwork's different-project private env and writes evidence. Not executed.
- `scripts/public-snapshot.mjs`: hardcodes the authorized Supabase ref and creates private capture files; not executed. Existing private captures were untouched.
- `scripts/check-public-snapshot.mjs`: disposable restore checker; not executed.
- `scripts/backup-database.ps1`: uses `db dump --linked` and writes under checkout `backups`; not executed. It is not the targeted, outside-checkout preservation helper.

Primary's next action: reconcile the 12 hosted ledger entries and nine existing tables with the ERP migration chain in a reviewed cutover artifact. Existing credentials already permit this bounded SQL inspection without a database password:

```powershell
node node_modules/supabase/dist/supabase.js db query --linked `
  --project-ref yzdkyfdbgjyzfupmsjbx --output-format json --agent yes --log-level none `
  "BEGIN READ ONLY; SET LOCAL statement_timeout='10s'; SELECT version FROM supabase_migrations.schema_migrations ORDER BY version; ROLLBACK;"
```

The Vercel credential refresh and exact-target read verification are complete; see the follow-up below. Production env key presence is verified; values and their Supabase target association remain unverified. Vercel write permission remains untested.

Installed `db push --help` confirms `--project-ref`, `--dry-run` and `--skip-vault` exist. After the cutover path is reviewed, use those explicit flags for a captured dry run in the primary workflow. The stock package scripts omit explicit target and `--skip-vault`; no push, migration repair, include-all or dry run was executed in this task.

## Authorized Vercel follow-up — 00:32 +08:00

Installed `vercel@latest` (resolved version 68.9.0) using `npm --prefix C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-vercel`, with cache inside that directory, no project dependency changes, no lifecycle scripts/audit/funding, a 256 MB Node heap and at most two download sockets. The first installation exceeded its 55-second wrapper timeout after 169 successful fetches and no recorded fetch/OOM error. A longer background installation completed in 31 seconds, PID 22292. No build or PGlite ran.

Normal `whoami --json --non-interactive --global-config C:\Users\nekoc\AppData\Roaming\com.vercel.cli\Data --scope team_Qiz73f5QuUDfY7iOXA9LEZgo` exited 0 and refreshed the existing stored credential. Account username is `leequor`, team ID is the authorized org, team slug is `vercel-6d39`, stored user ID is unchanged. No browser/device login was needed. A separate supported `projects list --query patchwork-production --limit 1 --json` process exited 0 and returned the exact authorized project.

GET `/v10/projects/prj_MeMzKoTCzVZLAT3Os2kYc1pdWl6B/env?teamId=team_Qiz73f5QuUDfY7iOXA9LEZgo&decrypt=false` returned HTTP 200. Only key names and targets were emitted; no env values were saved. No hidden production env entries or further pages were reported:

| Key | Targets |
|---|---|
| SUPABASE_SERVICE_ROLE_KEY | production |
| NEXT_PUBLIC_SITE_URL | production |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | production |
| NEXT_PUBLIC_SUPABASE_URL | production |

Next safe command for the primary is supported, explicitly scoped project inspection. It reads the refreshed store without passing a token in arguments:

```powershell
& 'C:\Program Files\nodejs\node.exe' --max-old-space-size=256 `
  'C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-vercel\node_modules\vercel\dist\vc.js' `
  project inspect prj_MeMzKoTCzVZLAT3Os2kYc1pdWl6B `
  --scope team_Qiz73f5QuUDfY7iOXA9LEZgo `
  --global-config 'C:\Users\nekoc\AppData\Roaming\com.vercel.cli\Data' --non-interactive
```

Deployment preparation still needs a privately verified production env-to-Supabase association and a reviewed migration cutover. No service key was copied from the differently configured Patchwork env. Official command contracts consulted: [whoami](https://vercel.com/docs/cli/whoami), [project](https://vercel.com/docs/cli/project), [API](https://vercel.com/docs/cli/api), and [global options](https://vercel.com/docs/cli/global-options).
