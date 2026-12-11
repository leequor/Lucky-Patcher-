# Lucky ERP deployment evidence audit

Current delivery is recorded in [release-evidence.md](release-evidence.md). Production is now [Hope ERP](https://patchwork-production.vercel.app); the dated findings below describe the earlier baseline. [Current release verification diagram](release-evidence.svg).

## Current production configuration — 2026-12-11

Vercel project `prj_MeMzKoTCzVZLAT3Os2kYc1pdWl6B`, team `team_Qiz73f5QuUDfY7iOXA9LEZgo`, production deployment `dpl_9Qbnsg4HSmTrbJCFRDSCiyXkRRSx`, source `5d6dcc4f49fc6a311dbc26cd620acb41839f7ced`. The saved production environment and ignored `.vercel/project.json` retain the exact target across CLI restarts. Supabase `yzdkyfdbgjyzfupmsjbx` has 42 exact migration sources / 54 ledger entries and all 928 imported authoritative rows. A fresh provider/alias check at **2026-12-10T20:49:20.203Z** confirmed READY, the exact source and production alias; six public/runtime checks and 16 assets passed, including connected database health. [Verification receipt](http://127.0.0.1:43179/open/ce80878e-9208-4356-884f-b026138a0348/deployment-verified.json). The release evidence separates hosted checks, synthetic fixtures and remaining account/human gates.

From this checkout, the supported direct deployment command is:

```powershell
node 'C:/Users/nekoc/AppData/Local/Temp/opencode/hope-erp-vercel/node_modules/vercel/dist/vc.js' deploy --prod --yes --project prj_MeMzKoTCzVZLAT3Os2kYc1pdWl6B --scope team_Qiz73f5QuUDfY7iOXA9LEZgo --global-config 'C:/Users/nekoc/AppData/Roaming/com.vercel.cli/Data' --non-interactive
```

Automatic Git deployment is blocked by Vercel HTTP 400: **“You need to add a Login Connection to your GitHub account first.”** The old Patchwork repository connection is disconnected; saved project readback is `gitLink=null`. The current deployed site remains live. Connect GitHub in the Vercel account's [login methods and connections](https://vercel.com/docs/accounts/create-an-account#login-methods-and-connections), grant Vercel access to `leequor/Lucky-Patcher-`, then run:

```powershell
$erpVercelCli = 'C:/Users/nekoc/AppData/Local/Temp/opencode/hope-erp-vercel/node_modules/vercel/dist/vc.js'
node $erpVercelCli git connect 'https://github.com/leequor/Lucky-Patcher-.git' --project prj_MeMzKoTCzVZLAT3Os2kYc1pdWl6B --scope team_Qiz73f5QuUDfY7iOXA9LEZgo --yes
if ($LASTEXITCODE -ne 0) { throw 'Git connection failed; inspect the saved project link.' }
node $erpVercelCli project update prj_MeMzKoTCzVZLAT3Os2kYc1pdWl6B --git-branch feat/erp-design-20261210 --scope team_Qiz73f5QuUDfY7iOXA9LEZgo
```

Verify the saved repository and Production Branch in project settings before relying on push-triggered deployments. Feature-branch production tracking needs no commit or merge to `main`. These routing commands are prepared; the account-level connection still requires the owner.

## Historical baseline audit

**The actual ERP Vercel project, production domain and hosted Supabase project are not established by the inspected evidence. No deployment or database update is claimed.** Audit date: 2026-12-10. Source baseline: `46e387a201af21bca307ccbde9b8b3c83ecabfec`, branch `feat/erp-acceptance-20261210`.

This is the dated baseline audit, not a current integration status record. Later prerequisite implementation and its bounded local SQL verification are recorded separately in [database-baseline.md](database-baseline.md). The user has already authorized database/Vercel updates once the intended target identity is verified; no additional permission gate is implied below. This delegated work still performs no hosted mutation.

Later integration update, supplied by the primary after its restart: the user selected **Replace Patchwork**. The primary reports verified Vercel project `patchwork-production` and Supabase reference `yzdkyfdbgjyzfupmsjbx`; it owns production data/schema compatibility and hosted updates. That explicit selection supersedes the earlier recommendation to keep the hosted targets separate. The findings below remain the original audit evidence; this subagent did not independently re-query or mutate those hosted targets.

![Acceptance evidence and separation of the unknown ERP target from preserved Patchwork backups](requirement-map.svg)

This audit read only the requested known configuration locations, GitHub metadata, supplied references and named backup manifest/files. It did not search other projects, credential stores or broad home/AppData directories. It did not install tools, start a server/browser/PGlite, run a build, connect to a database, deploy, push, create a PR, merge, alter a hosted setting or open generated files automatically. Environment inspection emitted names/presence only; no credential values were printed or saved.

## Target identity: verified facts and limits

| Evidence | Observed result | What it establishes / does not establish |
|---|---|---|
| Acceptance worktree | `C:\Users\nekoc\.local\share\opencode\worktree\4a74c0\hope-erp-acceptance-20261210`; branch and baseline above; clean before owned doc edits. | Isolated audit source, not the running redesign or an integrated release. |
| Git remote | `https://github.com/leequor/Lucky-Patcher-.git`. | Actual ERP source repository identity. Repository name does not identify a Vercel project. |
| `gh repo view leequor/Lucky-Patcher-` | Public repo, default branch `main`, empty homepage URL. | GitHub access works. No public app URL supplied by repository metadata. |
| Worktree `package.json:2`, `README.md:3` | Package `hope-inc-erp`, README identifies Hope ERP/Next.js/Supabase. | This baseline is the ERP application. It is distinct from Patchwork backup labels. Branding does not select a production project. |
| Worktree `.vercel/project.json` | Absent; `.vercel` directory absent. | No Vercel CLI project/team linkage here. A Vercel Git integration could exist elsewhere; absence is not proof no deployment exists. |
| Worktree `.env*` | Only `.env.example`; `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are empty at lines 3–4. | Required client configuration is not populated in this checkout. No secret file was read as text output. |
| Worktree `supabase/config.toml:2` | `project_id = "hope-inc-erp"`. | Local config project identifier only. It is not a hosted Supabase project reference or a verified DB target. |
| Worktree `supabase/.temp/project-ref` | Absent. | No linked hosted Supabase project receipt in this checkout. |
| Worktree `.github/workflows` | Absent. `.github` contains issue/PR templates and agent guidance. | No workflow file here demonstrates CI deployment or DB migration. Provider-side Git deployment is still possible. |
| Original `C:\Users\nekoc\Lucky-Patcher-` at the same paths | `.vercel/project.json`, `.env*`, `supabase/config.toml`, `supabase/.temp/project-ref`, `.github/workflows` absent. README contains only member names and an image (`:1–12`). | Original local directory does not resolve ERP deployment identity either. Only these requested paths were inspected. |
| Exact original env recheck, 17:00:25 +08:00 | `C:\Users\nekoc\Lucky-Patcher-\.env` **absent**; `C:\Users\nekoc\Lucky-Patcher-\.env.local` **absent**. Neither file supplies any public client key names. | These exact original-repo files cannot supply `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the integration worktree. No values emitted or files copied. Target-verified team configuration is still needed. |
| CLI discovery | `gh.exe`, `node.exe`, `uv.exe` found by `Get-Command`; `vercel` and `supabase` not found on PATH. Worktree `node_modules/.bin/{vercel,supabase}.cmd` absent. | Read-only GitHub metadata tools available. No installation attempted and no global Vercel/Supabase login state inspected. `supabase` remains declared as a dev dependency. |
| Current process env | Zero keys matching `^(VERCEL\|SUPABASE\|NEXT_PUBLIC_SUPABASE\|PG\|DATABASE_URL)`. | This process has no matching env entries. Says nothing about provider dashboards, encrypted stores or other processes. |
| GitHub deployments API | `GET repos/leequor/Lucky-Patcher-/deployments?per_page=100` returned `[]` / count 0. | No deployment records visible via this authorized API call. This cannot prove Vercel has never deployed the repo. |
| Baseline commit status | `GET …/commits/46e387a…/status`: `state=pending`, `total_count=0`, `statuses=[]`. Check-runs: `total_count=0`. | No visible commit-status/check-run receipt for this SHA. `pending` with zero statuses is not a failed or running deployment. |
| GitHub Pages API | `GET …/pages` returned HTTP 404. | No Pages metadata visible through this call. It does not identify Vercel or prove universal deployment absence. |

**ERP target vs Patchwork:** the only verified ERP target identity is the source repository above. The two Patchwork archive names are preservation evidence for a separate product; their filenames/manifest do not establish the current Patchwork domain, Vercel IDs, database or an ERP destination. Do not reuse a Patchwork project, domain, environment variables or database merely because its UI is the redesign reference. Neither product's hosted configuration was changed.

Integration follow-up: the primary agent reported that its shell build passed with public env unset. That is a reported build result, not evidence of a live Auth connection, working mail, the hosted DB target or a Vercel deployment. **No verified ERP Vercel hostname or linked project was found by this audit.** Obtain that identity before applying authorized hosted updates; primary integration owns any later local copy of verified public settings. This audit copies none.

## Backup preservation receipts

Known directory: `C:\Users\nekoc\Patchwork Backups\2026-12-10 ERP redesign da1366\`.

| File | Size (bytes) | SHA-256 verified in this audit | Manifest result |
|---|---:|---|---|
| `patchwork-production-custom-design.zip` | 7,274,383 | `bd053613731a5b0c2a7033f25ba0eb11066be35afd4ce06c61e1c27e94a87e5a` | Matches `manifest.json:3–6`; manifest records 312 entries. |
| `patchwork-staff-approval-source.zip` | 7,251,380 | `e7fd6f7e402f63518b293d051fe184b0d4df42231cb4505d7a4b906b84ab3da9` | Matches `manifest.json:9–12`; manifest records 288 entries. |
| `lucky-erp-before-redesign.zip` | 335,990 | Not hashed by this audit; not included in the two-record manifest. | File existence/size only; do not claim manifest verification. |

Only filenames/sizes/manifest/hash comparisons were used. Backups were not extracted, rewritten, uploaded or deleted. Matching hashes establishes byte preservation relative to this manifest, not that the archive can restore a production system; no restore rehearsal is claimed.

## Database release blockers visible in source

| Priority | Evidence at this baseline | Required resolution before a hosted migration |
|---|---|---|
| Blocking | `M/20261120120000_add_product_lifecycle.sql:1,23` alters/uses `public.products`, but no preceding migration creates it. Subsequent active views use `public.product/customer/pricehist`; those base CREATE TABLE statements are also absent from the migration chain. | Version a reviewed bootstrap/baseline and inventory actual hosted schema. Prove clean chronological rebuild on a disposable target. Do not apply the full reference SQL blindly to an existing DB. |
| Blocking | Catalogue lifecycle has plural `products/product_prices`; current app uses singular `product/pricehist`. HR uses `users/employee_job_history`, while reference uses `employee/jobhistory`; sales uses new `sale` rather than legacy `sales`. | Adopt an explicit, non-destructive mapping/migration for all ten reference entities, source data and relationships; verify every API/RPC points to the same data. |
| Blocking | `M/20261120120000…:4–12` creates UUID/entity-style `audit_log`; supplied SQL:1053–1062 creates bigint/table-style `audit_log`. `CREATE TABLE IF NOT EXISTS` does not reconcile existing columns. `/api/audit` expects entity columns and an actor/users relationship. | Inspect actual schema and choose compatible upgrade/view strategy, retaining history; verify actor relationship rather than assuming a join to `users` follows a FK to `auth.users`. |
| Blocking | `L/user-access.js:63–96` checks role/grants, not pending/blocked state. `M/20261202160000…:70–99` allows employee editors to update `role`; employee API accepts all three roles (`L/employee-validation.mjs:29–30`). | Repair account-state, target-account and role-promotion authorization in API plus RLS/RPC. Prove direct REST/RPC cannot bypass it. |
| Blocking | 36-right catalogue/module gates, last-enabled-Superadmin invariant and audited soft grant revocation missing from baseline; current `user_rights` is unconstrained text. | Integrate access branch, reconcile catalogue codes, and execute all allow/deny/last-admin/concurrent-change cases. |
| Blocking | Sales deletion directly changes `sale.is_deleted`; reference child guards apply to different legacy table names. New history permits hard DELETE. | Version exact child guards and append-only/hard-delete protections for the adopted schema, with allowed/denied SQL/API receipts. |
| Blocking | `soft_delete_employee` assigns a separation date; restore clears it (`20261202160000…:132–135,187–190`). | Preserve separation independently of deletion, including imported historic values. |
| Blocking | Four report handlers only; ranking and customer/transaction balance identifiers requested by UI are unsupported. Active Employees ignores separation; no server employee selector; grants are source-module rights. | Integrate completed reports/queries/rights and reconcile all money totals on a known fixture. |
| Needs proof | Payment amount is checked by a read before a separate insert; detail unitprice snapshots differ from the guide's derived pricing model. | Establish atomic money invariants, decimal policy and price-correction rules in DB; test concurrent writes and historical totals. |

`M/` abbreviates `supabase/migrations/`. The full source/citation/acceptance map is in [acceptance-map.md](acceptance-map.md). These are source findings, not claims about any unidentified hosted database's current schema.

## Legitimate target configuration and authentication needed

The primary owner must obtain these from the **intended ERP team's** existing dashboard/project access. Do not request secret values in chat or put them in documentation. The variable names below describe needs, not values or proof they are configured.

| Purpose | Required identity/configuration | Verification receipt |
|---|---|---|
| Select ERP web target | Vercel team/organization, project, bound Git repository and production branch, framework/root/build settings, intended production domain. | Project/team identity plus `leequor/Lucky-Patcher-` binding, current deployment SHA and production alias. Persist link in the actual startup/deploy configuration when implementation is authorized. |
| Authenticate to Vercel | Existing authorized dashboard/CLI login or secure `VERCEL_TOKEN`; CI may use `VERCEL_ORG_ID` / `VERCEL_PROJECT_ID`. Project/team IDs are identifiers, not authorization by themselves. | Presence/scope only; deployment read access first. Token value never logged. No assumption that the Patchwork login/project is suitable. |
| Select ERP DB | Hosted Supabase project reference, expected region/database and full current schema/migration ledger. | Dashboard/management project identity agrees with the configured public project URL and migration target; distinguish a label from a linked ref. |
| App connection | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` for this code; secure per-environment storage. | Authorized `/api/health/supabase` and authenticated role cases at the actual deployment. A public health success alone does not prove schema/rights. A differently named publishable-key variable would require a code change. |
| DB administration | Authorized Supabase dashboard or CLI login/PAT (`SUPABASE_ACCESS_TOKEN`) and secure database credential/connection access where migration tooling requires it. | Reviewed migration list/dry-run against the named ERP ref, pre-change backup and post-change migration/schema receipt. Do not expose connection strings/passwords. |
| Supabase Auth | Correct Site URL and allowed ERP `/reset-password` redirects; email confirmation, reset expiry/use guarantees, mail delivery/SMTP and rate-limit settings. | Real pending/approval/set/reset/reuse/expiry/blocked-session tests against an authorized test account, with email links/tokens redacted. |
| Server-side user admin, if required by chosen design | Narrowly scoped trusted server operation or reviewed authenticated DB RPC. A Supabase service-role secret is appropriate only if the implementation actually uses a server admin client. | API and direct DB tests demonstrate target-account restrictions. Never place a service-role key in `NEXT_PUBLIC_*`, client code or this repo. Baseline does not read a service-role env variable. |
| Backups/recovery | Intended ERP DB backup location, authorized owner and tested restore procedure. | Backup SHA/time/source ref; restore on a disposable target; row/constraint/rights reconciliation. Patchwork design archives are not database backups. |

## Remaining execution sequence for primary integration

1. Integrate sibling changes and record one release-candidate SHA. Re-audit the baseline-specific blockers; do not mark them fixed from branch names or PR titles.
2. Establish the actual ERP Vercel and Supabase targets through the team's existing access, keeping Patchwork separate. Record identifiers, repo binding and environment names without secrets.
3. Review complete migrations/data mapping, then prove clean rebuild and restore on a disposable Supabase-compatible target. Record schema, constraints, policies and all child-guard tests. Host memory limits may require an appropriate separate test environment; this audit starts none.
4. Take and verify the intended ERP pre-change backup. Inspect pending migrations/dry-run at the named target; resolve destructive/incompatible changes before authorized application.
5. Once the intended ERP target identity and reviewed candidate/migrations are verified, carry out the already-authorized DB changes and deployment to that preview/production project. Retain actual provider status, timestamp, SHA/domain/ref and migration ledger; do not label a build log as a deployment receipt. No additional user permission is required by this audit.
6. Execute authenticated and denied role journeys, live-table/reports/balance reconciliation, seven Print/PDF checks and full register→approve→assign rights→login→sell→pay→reports flow. Add candidate/environment-specific results and actual accountable review.
7. Verify persistent saved config and behavior after the relevant restart/redeploy. Preserve the dated Scrum records, private peer-evaluation boundary and both Patchwork backups. Only then reconcile release status with evidence.

These are pending implementation/release steps, not actions taken by this audit. Existing issue context: [#170 final DB review](https://github.com/leequor/Lucky-Patcher-/issues/170), [#184 release checklist](https://github.com/leequor/Lucky-Patcher-/issues/184), [#176 final sign-off](https://github.com/leequor/Lucky-Patcher-/issues/176). The first two were OPEN in the read-only issue snapshot; #176 was CLOSED, which does not establish verified deployment.

## Reproducible read-only inspection

Commands used in the acceptance worktree, with values/large bodies selectively suppressed:

```powershell
git status --short
git branch --show-current
git rev-parse HEAD
git remote get-url origin
Get-Command gh,vercel,supabase,node,uv -ErrorAction SilentlyContinue
gh repo view leequor/Lucky-Patcher- --json nameWithOwner,url,homepageUrl,defaultBranchRef,isPrivate
gh issue list --repo leequor/Lucky-Patcher- --state all --limit 180 --json number,title,state,url
gh pr list --repo leequor/Lucky-Patcher- --state merged --limit 300 --json number,title,mergedAt,url
gh api 'repos/leequor/Lucky-Patcher-/deployments?per_page=100' --jq '{deploymentCount:length}'
gh api 'repos/leequor/Lucky-Patcher-/commits/46e387a201af21bca307ccbde9b8b3c83ecabfec/status' --jq '{state,total_count,statuses:[.statuses[]|{context,state,target_url,created_at}]}'
gh api 'repos/leequor/Lucky-Patcher-/commits/46e387a201af21bca307ccbde9b8b3c83ecabfec/check-runs' --jq '{total_count,check_runs:[.check_runs[]|{name,status,conclusion,details_url}]}'
gh api 'repos/leequor/Lucky-Patcher-/pages' --jq '{status,html_url,build_type,source}'
```

`Test-Path`, root-only `.env*` key parsing, exact-file manifest/hash comparisons and ZIP directory listing supplemented those commands. No `gh auth token`, env-file dump, global credential read, network DB query, `npx` download or deployment command was run. An initial combined shell invocation returned exit 1 without output; separate subsequent calls established the branch/worktree normally. CLI-discovery's missing commands and the expected Pages 404 also caused exit 1; neither is a product test result.

The audit's own Markdown links, 120 task-cell coverage and SVG XML/accessibility/active-content absence are checked before the scoped document commits. Those checks validate the handoff documents, not ERP runtime or deployment. No root planning file or existing Scrum completion record was edited.

Local document check receipt (2026-12-10 16:59 +08:00): four relative links resolved; 91 assertion IDs unique; all 120 plan cells covered; SVG parsed with root `svg`, accessible title/description, no active/external content; whitespace check clean. Archive source hashes and the two Patchwork manifest hashes matched. Runtime/build/DB/deployment checks remain unperformed.
