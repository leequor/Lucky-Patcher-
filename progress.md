# Progress Log

## 2026-12-11 — current release summary reconciliation

- Continued the original ZIP, design, deployment and database objective. Delayed board #167 described owner/delivery contradictions already closed by the independent reread at #170; no owner bootstrap or activation was repeated.
- Corrected the root task plan, findings and release diagram from the older 40-source / 52-entry deployment to the current 42-source / 54-entry evidence. Updated one forward-looking release-register sentence to point to its already recorded production results. Historical acceptance assertions, workbook statuses, dated receipts and earlier progress entries remain intact.
- Independently matched the saved deployment receipt, final preservation receipt and summary hashes. Confirmed the deployed application source `5d6dcc4f49fc6a311dbc26cd620acb41839f7ced` matches current application/database/scripts/tests/dependency files; the working changes are documentation only. The latest saved Node log records 274 passes, zero failures and six skips, while the domain log lists 42 migrations and seven rollback fixtures. Completed heavy suites were not repeated for these documentation edits.
- Preserved the final hosted run's 98 browser passes and original offline PDF-verifier failure, with the strict 15-PDF closure recorded separately. The unpaid workflow and final data preservation retain their exact scopes; no production payment, mail, account or database write ran during this reconciliation.
- The installed planning checker reports `Plan format invalid: use ### Phase headings with exactly one native status per phase` for the established root plan's legacy status syntax. No alternate plan was initialized and the existing plan was not replaced. Re-adding existing swarm names with changed briefs was rejected; explicit board handoffs reused the existing sessions without duplicate workers.
- Fresh public runtime verification returned root/login/connected-health 200 and anonymous session 401, with all four configured security headers on each response. Saved `hope-erp-reference-final/public-final-summary.json`; provider metadata and authenticated business journeys were not repeated. The updated SVG passed XML parsing, rendered at 2240×1100 and was visually reviewed without clipping.
- The SMTP worker's bounded check at `2026-12-11T06:00:37.4801293+08:00` found no already configured verified sender in the exact authorized ERP environment/configuration sources. The coordinator checked its report and pinned prior SMTP diagnostic hash; password presence remains unobserved. No send/retry or provider configuration was attempted. Saved `smtp-inspection-db-cutover/available-sender-check.safe.json`.
- The staged five-file secret gate passed with zero blockers/warnings; the commit-message linter initially flagged one 74-character body line, which was wrapped and then passed without warnings. Untracked `.taste-skill/` artifacts remain excluded and preserved.
- The bounded local-infrastructure inspection measured 415 MiB free at `2026-12-11T06:00:30+08:00`; Docker service/engine and both WSL distributions were stopped. No usable GoTrue/PostgREST stack was found in checked paths/ports, and the image cache remains unknown. No service/build/container/download or payment write started. Integrated this point-in-time observation into the release register; receipt `hope-erp-isolated-http/current-feasibility.json` retains exact commands, one nine-second Docker Desktop status timeout and scope limits.
- Independent review remains separate. Full acceptance and shutdown remain HOLD for verified mail delivery, isolated paid HTTP acceptance, automatic Git routing and genuine owner/team records. See [current release evidence](docs/erp/release-evidence.md) and its [diagram](docs/erp/release-evidence.svg).

Entries below retain their original timestamps and historical status.

## 2026-12-11 02:03 +08:00 — selected personal owner activated

- Owner reported completing password recovery and supplied a signed-in pending-account screenshot. The coordinator ran the reviewed first-owner script for the exact selected UUID/email with existing-password completion; the committed profile is Superadmin/active, setup required false, completion present and access version2.
- Independent post-commit database reads verified users.manage, audit.view, products.view, sales.view and reports.view; guard/audit triggers enabled, one activation audit and zero active QA accounts. The complete Auth record was unchanged during activation. No personal password/session was captured.
- Safe receipt `C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-cutover\owner-activation-MRRwtZ\receipt.json`, SHA-256 `864e256f09050a9be61a21b5bc88d40fcd147fa0710f49844dff09d2f558fbd6`, verified `2026-12-10T18:02:53.124Z`. Personal browser refresh/confirmation remains distinct from database activation.
- Primary owns final release register/diagram, bootstrap/deployment runbooks and draft PR302 update. Remaining gates: Vercel GitHub Login Connection, normal mail/business-write journeys, substantive qualified PR target and real teammate/roster/ceremony/demo/peer records. No shutdown.
- Post-activation readonly check at18:11:43.475Z reconfirmed137/137original rows across9tables,52ledger/40sourcehashes,unchanged ERP counts/totals,one import/application audit,active owner,zero active QA and enabled guard. Safe receipt `hope-erp-cutover/post-activation-tMXXuh/receipt.json`, SHA-256 `f9ce7e44d00d92b2e2d4478398fa61745202bca851dfbcdd996925b456be31d1`. Fresh public checks at18:10:56Z: root/login/health200connected,anonymous session401,allfourheaders. No business mutations or repeat QA provisioning.

Entries below retain their original timestamps and historical status.

## 2026-12-11 01:46 +08:00 — production release and remaining account gates

- Corrected production deployment `dpl_7djveNWeyBjCA6vDRQRedzGYbc4f` is READY and aliased to `https://patchwork-production.vercel.app`. Provider metadata identifies commit `f918c06e3554eec6e585d01cd5832116774444e6`. Safe receipt: `hope-erp-vercel/deployment-verified.json`; root/login/health return 200 with all four configured security headers; health is connected, anonymous session returns 401.
- First production check exposed a false health failure: REST schema-root discovery returned 401 while authenticated table reads and deployed `/api/session` returned 200. Valid keyed Auth settings returns 200 and an invalid-key negative control returns 401. Changed only the health probe endpoint; the new actual-handler regression failed 502 before the change and passed afterward, including failure/missing/invalid-config cases. Full Node suite after the fix: 248 pass, zero failures, five explicit infrastructure skips.
- Feature branch published to origin at `f918c06`; no main commit, PR merge, self-approval or auto-merge.
- Supported Vercel Git connection attempt returned HTTP 400 requiring a GitHub Login Connection in the Vercel account. Readback confirms `gitLink=null`; the obsolete Patchwork Git route is disconnected. Direct CLI production deployment persists, but automatic Git deployments need that account-level connection and the prepared feature-branch routing commands.
- The real read-only hosted role/API/REST/RPC harness and separate real production browser validation are running with controlled temporary QA identities. QA account blocking/banning follows both runs. Personal owner activation and real mail/setup proof remain pending.

### Hosted API result — 01:46:13 +08:00

- Actual runner completed: 136 checks passed, zero failed, 157 bounded requests. Four real QA logins, role/session rights, anonymous and blocked denials, hierarchy, seven reports, private salary/table restrictions, audit scope, 124-sale pagination, API/RPC dashboards and balance totals passed. Receipt `hope-erp-hosted/run-fea09226-7e2c-4f51-b259-d39effd2b68a/receipt.json`, SHA-256 `71961ef01270aac58a7b48bb1a0a0972db6adb38e63d804583e7f5c971155646`.
- Draft PR #302 is OPEN against main at `f918c06`, requires review and has no auto-merge request. References #301. No assistant merge/approval.
- Read-only provider config confirms the saved production Site URL, email confirmations and `https://patchwork-production.vercel.app/**` redirect coverage. Actual mail/expiry/reuse/throttle behavior remains unverified. Browser/cleanup results follow separately.

### Browser and cleanup closure — 01:54 +08:00

- Production browser worker completed 27 distinct passing checks after correcting a helper selector; no application defect in this scope. Actual form logins, admin pages, restricted User navigation/direct-route denial, blocked account feedback, reload/session persistence and 390px light/dark layouts passed with no console/page errors or business writes. Primary independently read the results, checked all 17 artifact-manifest hashes and reviewed mobile/PDF renders.
- Live Product Master PDF: 4 pages, all 57 authoritative source product codes exactly once, repeated headings, complete context, hidden controls, landscape/margins checked. PDF SHA-256 `4d8398fe7b20e762ebd7a190ff78fd43c8d88bf0872c0fad0566fdc952e9df62`; browser results SHA-256 `1030b320f6135ad7cb0f9f2738ad20aeabebfb8bab71f012bfe8fc1fd2d8db2f`. Artifacts under `C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-live-browser`.
- Four marked synthetic QA profiles are blocked/setup required/separated; zero active grants or enabled modules. Four still-valid JWTs were denied by the protected ERP API before provider bans. All four provider bans persisted and fresh password sign-ins failed. Selected personal owner unchanged; identity guard enabled. Safe receipt `hope-erp-cutover/qa-cleanup-receipt.json`, verified `2026-12-10T17:54:19.345Z`. Identities remain only for audit provenance.
- Separately ran the final baseline harness with `--through all`: 40 migrations and 13 rebuild/SQL checks passed on local PostgreSQL19.0; disposable database closed. Log `hope-erp-final-baseline.log`. This is distinct from the real PostgreSQL17.12 ownership/concurrency receipt.
- Final hosted data retention check at17:54:46.780Z compared every original snapshot row inside PostgreSQL: all137 original rows across9 tables retained unchanged. Four legacy signup profiles added for QA are retained additions. Current ERP counts/totals,52ledger/40sourcehashes,one import/audit,zero active QA,selected owner pending and enabled identity guard all verified. Safe receipt `hope-erp-cutover/final-data-receipt.json`.
- Final guarded read-only cutover preflight at17:56:10.052Z returned already-applied/52entries and reconciled every40source hash,12original ledger entries and original catalog identities/definitions/privileges after QA cleanup. Safe receipt `hope-erp-cutover/final-catalog-receipt.json`.
- Owner activation question answered: the owner forgot the password and asked whether it is the same as Patchwork. Explained that this existing account's credential was preserved, so the same account on the replaced site uses its unchanged password; provided the deployed `/forgot-password` URL. No personal credential was retrieved, email sent or password reset performed; keep owner pending until recovery and control are established.
## 2026-12-11 01:39 +08:00 — verified hosted database and deployment started

- Final source has 40 unique migrations. Real PostgreSQL 17.12 ownership plus eight two-backend schedules passed; receipt `hope-erp-concurrency/run-OgTFq9/result.json`, SHA-256 `ec950951a01262f6cf884df54a26f8ccfb2aabc26f0b9848682bb1c6c63ef7f1`, matches current sources. Cluster removed.
- Fresh Node suite: 247 pass, zero failures, four explicit infrastructure skips. Fresh domain run passed all five fixtures, 41-right/module/revoked/inactive matrix, bootstrap, protection, import/replay, seed replay, dashboard and measured plans. Logs under the task-specific OS temp directory: `hope-erp-final-node.log` and `hope-erp-final-domains.log`.
- Populated public snapshot upgrade passed with all 40 source hashes matching and nine original table fingerprints/supported objects preserved: `restore-check-2026-12-10T17-31-41.937Z.json` beside the existing private snapshot. Full Supabase recovery remains outside its scope.
- Hosted rollback `hope-erp-cutover/run-ZW0C4v/receipt.private.json` retained 12 ledger entries. Authorized apply `run-ovmLdY/receipt.private.json` is committed-verified: 40 new/52 total entries, exact source hashes, original fingerprints unchanged; no row changes after the transaction were observed.
- Chosen Neko Chan identity received approval-only bootstrap: pending Superadmin/setup required, unchanged Auth password hash, guard enabled, one explicit bootstrap audit. No claim that the personal password is known or owner sign-in has occurred.
- Primary created four marked synthetic QA Auth identities with generated private credentials, proved their real password logins, and configured temporary access expiring on database CURRENT_DATE+1. They will be blocked/banned after production validation; the selected personal owner remains separate.
- Hosted authoritative import plus identical replay verified 928 staged rows, 82 customers, 57 products, 32 employees, 124 sales, 313 details and 165 payments; revenue 688935.47, paid 665326.58, balance 23608.89. One application/one audit; actual temporary QA operator actor attributed; all trigger modes restored. Safe receipts: `hope-erp-cutover/reference-hosted-application-receipt.json` and `reference-hosted-replay-receipt.json`.
- Fresh Next.js 15.5.29 build passed 17 static pages; production dependency audit: zero vulnerabilities. Migration/cutover `efc5722`, compatibility/domain `a0a2b54`, ownership/concurrency `7056e24` are committed on the feature branch, without main changes or PR merge.
- Vercel deploy started against exact project/team using the saved production configuration; log `hope-erp-production-deploy.log`. Production result, persistent Git routing and real deployed role/browser proof remain pending. No shutdown.

## 2026-12-11 — release verification and hosted preparation

- User selected Neko Chan (`nekochards@gmail.com`, existing Auth UUID `e00eac47-ab7b-49eb-b4b3-cd10fc87a400`) as first ERP Superadmin, preserving the existing password. Enrollment and actual owner sign-in remain pending.
- Current feature commit is `8757289` (atomic sales and lifecycle changes); main has not been changed or merged.
- Fresh domain command passed all 39 migrations, all five SQL fixtures including sales no-op assertions, 41-right/module/revocation/inactive-state matrix, owner-bootstrap preview/apply/rollback, 928-row import and replay, both demo seeds twice, persisted dashboard reconciliation and all ten business-table DELETE/TRUNCATE plus audit-write denials for app roles. These results precede the newly required signup-namespacing change.
- Actual PostgreSQL 17.12 with two connections passed eight concurrent schedules, including unique sale numbering, overpayment rejection, same-key receipt replay, last-owner protection, parent/child lifecycle and duplicate employee/product effective dates. Verified result SHA-256 `fa3e2bf3c34751000c626544d3c4b8afaf8b0c35f34dcfa665ebddaaae562dbc` at `C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-concurrency\run-ygMI1O\result.json`; disposable clusters removed.
- Search EXPLAIN ANALYZE compared with/without trigram indexes and verified restoration. The small reference/demo dataset selected Seq Scan both ways; no production speedup is claimed.
- Updated Next.js to 15.5.29; production npm audit reports zero vulnerabilities. Build passed all 17 static pages. Current preview PID 20936 at `http://127.0.0.1:3200`, build `rcRlNGCLzzSWiff0pFppc`; reset page plus 13 advertised assets returned 200 and all four configured security headers were received. The older listener PID 21164 was stopped specifically by port after the prior restart failed EADDRINUSE.
- Vercel exact-project upload dry run detected Next.js and 380 files; the only environment file listed was public `.env.example`. Saved the target project link in ignored `.vercel/project.json`. Persisted the verified target service-role key as a production secret and `APP_URL` as production config; no credential values were logged. Safe receipt: `C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-vercel\erp-production-env-receipt.json`.
- Hosted full rollback rehearsal first exposed PL/pgSQL bare-CASE syntax (`42601`), proven with a read-only minimal reproduction and fixed. Next rehearsal exposed `42501`: hosted `auth.users` belongs to `supabase_auth_admin`; `postgres` is not its owner/member/superuser, but has TRIGGER privilege. The original trigger rename approach therefore cannot run there. Worker owns changing unapplied ERP migrations to use distinct ERP signup names from initial creation and preserve original signup objects without renaming them.
- Hosted read-only checks after failed rehearsals still show exactly 12 original ledger entries and unchanged fingerprints for all nine Patchwork tables. No hosted ERP schema/import, application deployment or shutdown is claimed. Fresh UI recovery/shell checks and the signup compatibility correction are active.

## Session: 2026-12-10

### Current Status
- **Phase:** 3 - Parallel implementation and shared interface verification
- **Started:** 2026-12-10

### Actions Taken
- Established the correct Lucky ERP worktree at baseline `46e387a` and preserved the separate Patchwork work.
- Retained the verified Patchwork/design, staff-approval and Lucky ERP baseline archives under `C:\Users\nekoc\Patchwork Backups\2026-12-10 ERP redesign da1366\`.
- Completed the low-memory dependency retry: 55 packages added in 32 seconds.
- Responded to the user's overload concern with read-only Windows memory/process inspection. Observed 956 MB free RAM out of 7.78 GB, then 142 Node processes; no active ERP dev/build/install process was present in the process inventory.
- Limited the persisted `npm test` command to one test worker and Next's build-worker setting to one CPU; enabled the installed Next version's webpack memory optimization option. No extra agents, global configuration changes or process termination were performed.
- Replaced initializer placeholders in the planning files with the actual scope, evidence, boundaries and outstanding work.
- Retried six isolated agents at the user's request after initial `uv_spawn` errors. Areas: access, catalogue, HR, sales, reports, acceptance. Primary retains shared interface/integration ownership.
- Built shared navigation/search, account-state screens, overview, auth layouts and theme tokens. Added first/last names and confirmation to registration; final initial-password setup contract is being aligned with the access agent and revised workbook.
- Tightened audit pagination/search, removed invalid actor join, and added active-Superadmin policy (depends on access migration). SQL verification is still pending.
- Reviewed acceptance audit commits `88f4773` / `68a32d8`; 91 assertions/120 task cells. Hosted target is unresolved. Reassigned that agent to clean database prerequisites and the portable harness.
- Resumed from session `ses_da1366250ffeP1YzYblTHZkUOb` after the provider restart and confirmed the supplied archive contains five Hope ERP files (HTML, SQL audit, PDF guide, and two workbooks); the project acceptance map already indexes their extracted, hashed copies.
- Confirmed the active redesign worktree still contains the primary's uncommitted shell/auth/audit work plus committed report work `a83f731`; preserved it without reset or checkout. Access/HR/Sales worktrees contain substantial uncommitted edits, and the catalogue branch retains four completed commits with a remaining Patchwork-schema compatibility defect.
- Previous specialist session IDs were not child sessions of this resumed OpenCode session, so the harness would not join them. Launched one replacement worker against the same four isolated specialist worktrees; no branch or working tree was discarded.
- Rechecked the backup directory: `patchwork-hosted-public-schema.sql` is zero bytes. It is not a valid snapshot. Hosted schema inspection had shown nine Patchwork repair tables; hosted mutations remain blocked pending a verified data-preserving snapshot and the final target/data plan.

### Test Results
| Test | Expected | Actual | Status |
|------|----------|--------|--------|
| Low-memory `npm ci` | Install locked dependencies | Added 55 packages in 32 seconds | Passed |
| Baseline `node --max-old-space-size=128 --test --test-concurrency=1` | Existing checks pass with one worker | 76 tests in 24 suites passed; zero failures, 1.58 seconds | Passed |
| First bounded-memory `npm run build` | Compile and generate pages | Next 15.5.28 succeeded, 16 static pages; public env unset | Passed (build only) |
| Navigation and recovery checks | Search respects explicit grants; ordinary session is not reset proof | 2 tests passed | Passed |
| Audit parser regression | Reject unsafe offsets and non-decimal pages | 3 tests passed after confirmed failing case | Passed |
| Auth production visual inspection | Readable desktop/tablet/mobile sign-in | Desktop/mobile reviewed; 768px story wrapped to four lines | Fix applied; rerender pending |
| Current report-integrated primary branch | Existing regression suite | `npm test`: 99 passed, 0 failed, 1 explicit skip (the heavy DB suite requires the documented separate single-instance command); 24 suites, 1.95s | Passed at current branch SHA `a83f731` |
| Shared auth screen measurement | `/login` at 1440/768/390 | app inspector: 0 FAIL, 0 WARN, no console errors, no horizontal overflow; sign-in heading one line at all three widths | Measurement passed; screenshot review noted generous desktop negative space; auth still needs API/session integration and functional journey checks |

### Errors
| Error | Resolution |
|-------|------------|
| Initial `npm ci` V8 semi-space allocation failure | Successful bounded-memory retry; retain sequential local execution. |
| Missing Docker Linux pipe | Use the preserved portable SQL verification approach when migrations are ready. |

### Continuation evidence, December 10–11
- Preserved and mechanically integrated the specialist access, HR, sales and catalogue compatibility files into the primary. Registration now posts names/email only; initial password setup uses verification/completion APIs. Employee list no longer sends a login-role filter.
- Verified the private nine-table public snapshot hash and existing disposable restore receipt. This covers public data/supported catalog only, not Supabase Auth, Storage, credentials, or full-platform recovery. No private snapshot was committed.
- Full Node suite before the latest HR-filter edit: 157 passed, 0 failed, 1 explicit heavy DB skip. Production Next 15.5.28 build succeeded with all 17 static routes. Public registration rendered without browser console errors.
- Confirmed red/green report rounding and direct-projection report gate checks; legacy salesperson UUID guard now resolves the canonical employee. Later focused employee/query tests: 16 passed.
- Installed PGlite only in the task-specific OS temp directory; repository dependencies unchanged. `scripts/test-erp-database.mjs --through all` applied all 36 migrations and passed 13 checks on PostgreSQL 19.0 after updating stale actor/date/anonymous-read fixture assumptions.
- Access SQL fixture was actually run and is currently red: first `Active administrator required`, then `Only a superadmin can decide registration status`. It needs completed setup fixture accounts and a real approval/setup sequence. These are not hosted authentication results.
- Seven disjoint workers launched at the user's request for access fixture repair, zero-price compatibility, sales/report SQL fixtures, and auth/acceptance/UI reviews. Heavy SQL execution remains primary-owned and sequential.

### Remaining Work
- December 11 verification update: all five domain SQL fixtures (access/catalogue/HR/sales/reports) and the 41-right/module/revocation/inactive-state matrix pass in one sequential disposable PGlite run. Full Node suite: 205 passed, zero failures, three explicit skips (two heavy SQL commands and the source-file-dependent import check). Production Next 15.5.28 build passed after the payment retry/report export/HR timeline changes.
- Vercel CLI login was normally refreshed as the existing `leequor` identity; exact project/team/domain and four production env key names verified. Fetched the existing authorized Supabase project's service-role key privately, validated its project/role, and saved it only in ignored `.env.local`; no credential values were logged. `APP_URL` is saved as the verified production origin.
- Local production preview starts on port 3200 (Next PID 23636). Native swarm UI worker owns local fixture-based rendered checks/PDFs; independent release verifier reads the candidate. Existing source-import and populated-snapshot upgrade workers remain disjoint. No hosted migration, deployment or shutdown yet.
- Complete domain SQL/RLS/privacy/money/date checks and populated upgrade/compatibility checks; verify actual ZIP acceptance assertions.
- Authenticated responsive/browser journeys, seven Print/PDF cases, mail/initial-admin setup, and any genuine defects uncovered by these checks.
- Publish substantive issue-linked PRs with no merges/self-approval, apply authorized compatible DB updates, deploy and verify provider/runtime receipts.
- Keep the shutdown gate closed until the complete objective passes. No ERP hosted database mutation/deployment or shutdown is claimed.
