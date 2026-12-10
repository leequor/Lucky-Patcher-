# Findings & Decisions

## Current verified delivery — 2026-12-11

- Production deployment `dpl_7djveNWeyBjCA6vDRQRedzGYbc4f` is READY at `https://patchwork-production.vercel.app`, source `f918c06e3554eec6e585d01cd5832116774444e6`. Final health returns connected/200; public pages and security headers pass. Real hosted Auth/API/REST/RPC runner: 136 passed, zero failed, 157 bounded requests, including all seven reports and complete reference-total reconciliation.
- Draft [PR #302](https://github.com/leequor/Lucky-Patcher-/pull/302) references issue #301 and remains OPEN, review required, with no auto-merge. Its review/merge belongs to a teammate. The requested 60+ qualified PR target is not established by historical merged counts or this one integrated review PR.
- Vercel's supported Git connection command fails HTTP 400 requiring the account's GitHub Login Connection. Saved project readback is `gitLink=null`; direct CLI deployment is live and the obsolete repository cannot auto-deploy. This is an account-level manual action, not missing ERP source or a failed production build.
- Read-only Supabase configuration confirms the production Site URL, enabled email confirmations and a saved redirect pattern covering `/reset-password`. Saved configuration is not delivered-mail, expiry/reuse or throttling evidence.
- Actual production browser validation passed 27 distinct checks; primary verified all 17 artifact hashes and reviewed the mobile/PDF renders. Live Product Master export includes all 57 source codes once across four pages. All four temporary QA accounts are blocked and provider-banned, with stale JWT and password-login denials proven; their audit identities remain.
- Final hosted retention compared all137 original snapshot rows across9 tables and found every original row unchanged, alongside additive QA signup profiles. Final guarded preflight reconciled all40 migration hashes,52 ledger entries and original catalog identities after cleanup. No active QA access remains.
- Selected Neko Chan account is now an active Superadmin after owner-reported recovery and a signed-in pending-account screenshot. Activation committed at18:02:53.124Z; independent profile/permission reads confirm completed setup, access version2, enabled guard/audit and zero active QA accounts. The complete Auth row was unchanged during activation; no personal password/session was captured.
- The namespaced 40-migration chain is now committed on Supabase `yzdkyfdbgjyzfupmsjbx`, with 52 ledger entries and the original nine Patchwork fingerprints preserved at cutover.
- All 928 authoritative reference rows are imported; replay is identical, canonical counts/totals match and original trigger modes are restored. The import actor is a primary-controlled temporary QA operator, recorded accurately rather than attributed to an unverified personal login.
- First-owner activation is complete; normal Users approval/setup, recovery-link expiry/reuse/resend and actual human roster acceptance remain separate. Personal browser confirmation follows a status refresh.
- Current-chain local evidence: 248 Node checks with five explicit infrastructure skips; all five domain SQL fixtures and41-right matrix; eight real PostgreSQL schedules with nonsuperuser/platform ownership; populated nine-table public snapshot upgrade. These bounded checks do not imply complete provider/mail/human acceptance.
- Production build, dependency audit and deployed runtime checks passed within their recorded scopes. Persistent Git routing remains blocked by the account Login Connection; preserve no-merge/no-self-approval and shutdown gates.

## Requirements
- Active repository: `https://github.com/leequor/Lucky-Patcher-`; worktree `C:\Users\nekoc\.local\share\opencode\worktree\4a74c0\hope-erp-design-20261210`, branch `feat/erp-design-20261210`, baseline `46e387a`.
- Functional references: `C:\Users\nekoc\OneDrive\Desktop\asd.html` and all five files in `C:\Users\nekoc\Downloads\Chrome Downloads\Hope ERP-20261210T080321Z-1-001.zip`.
- Improve and complete the existing ERP; preserve the current custom Patchwork design in verified backups before replacing anything.
- PR-only development; no assistant merges, self-approval, auto-merge or direct main commits. The requested 60+ PRs must remain substantive, tested and issue-linked.
- Keep other session `ses_da102f07cffepVvxk59qAMozkX` and its Patchwork staff-approval checkout separate.

## Research Findings

The observations below are chronological historical findings. The current verified delivery above and release evidence supersede their earlier unresolved status.
- The correct ERP uses Next.js 15, React 19, JavaScript, Tailwind 4 and Supabase. Existing screens cover customers, products, departments, jobs, employees, sales, reports and audit.
- `app/globals.css` is a 12-line reset; module components own their styling. There is no existing shared app shell.
- `app/components/home-content.js` has duplicated module-access requests and two competing report-visibility effects; preserve this as a verified code observation for the later dashboard change.
- Previously audited report gaps include three unreachable ranking reports, absent individual report grants, separated employees counted as active, and no employee selector for history. Reverify against the complete acceptance map before fixing.
- At 16:41 on 2026-12-10, Windows reported 7.78 GB physical RAM and 956 MB available; memory compression alone used approximately 1,256 MB on a subsequent snapshot.
- A later process inventory found 142 Node processes, including repeated MCP helper families. No Next process or npm install process remained at that point. Ownership and necessity of these helpers have not been established, so they were not terminated.
- The low-memory dependency retry completed: 55 packages installed in 32 seconds.
- Primary implemented a shared permission-driven shell, labelled workspace navigation/search, persisted light/dark theme, overview and auth frame. `/api/session` is the access-agent integration contract; these are not yet complete authenticated flows.
- Framed-sheet direction, seed `1914704750`, kept palette/type; Hope green-grey frame and restrained teal/green actions. Desktop/mobile sign-in renders were reviewed; tablet story wrapped too far and its breakpoint was corrected, pending rerender.
- First production build passed on Next 15.5.28 with one CPU and webpack memory optimization. It built with public Supabase variables absent; compilation is not live Auth/DB acceptance.
- Acceptance audit returned 91 product assertions and all 120 workbook task cells. It found no original `.env`/`.env.local`, verified ERP Vercel linkage, hosted DB ref or visible GitHub deployment records; actual target selection remains open.
- Existing chronological migrations reference missing base customer/product/pricehist/employee tables and obsolete plural `products`; the sixth agent is now adding reviewed prerequisites plus the portable database harness.
- Regression checks reject a normal session as a reset-link substitute and reject unsafe/non-decimal audit pagination; audit search now uses quoted filter values and removes the invalid auth.users→users actor join.
- The attached `Hope ERP-20261210T080321Z-1-001.zip` has five archive entries: `index.html`, `HopeDB_audit.sql.txt`, `Hope_Inc_ERP_Student_Guide.pdf`, `HOPE_Grading_Sheet.xlsx`, and `HOPE_Sprint_Task_Plan_revised.xlsx`. The existing extracted source/manifest and `docs/erp/acceptance-map.md` are available; do not re-extract or overwrite them without need.
- The primary redesign worktree's app shell and dashboard currently assume `profile.account_status`, module grants, and the reports route; the access agent must satisfy this exact integration contract. Dashboard figures are fetched from one protected `/api/dashboard` aggregate and rendered only for granted modules.
- Current worktree overview shell is a compact light/dark, labelled three-group sidebar, searchable workspace directory, account block, public entry, and an active-data overview. Its most important pending design gate is a production build plus desktop/tablet/mobile browser review after the access API is integrated.
- Specialist worktrees remain separate and dirty for access, HR, and sales; catalogue contains a committed implementation plus an open compatibility repair. Reports commit `a83f731` is in the design branch. No specialist changes have yet been merged into the primary worktree by this resumed session.
- Hosted project identity was previously recorded as Patchwork Vercel/Supabase after the owner selected replacement, but the hosted public schema contains nine Patchwork repair tables and the attempted SQL dump is zero bytes. Do not apply ERP migrations or claim a valid backup from that file.

## Technical Decisions
- December 11 integrated reviews: original positive-only `pricehist_unitprice_check` survived alongside the zero-allowing catalogue guard (fixed, runtime check pending); HR legacy UPDATE privileges on login fields, mutable legacy salesperson links, collection employment checks, partial-page printing and no-op stamps require targeted fixes. Seven disjoint workers are addressing these while the primary runs SQL sequentially.
- The exact intended GoTrue email-change update order is not established by SDK contracts or manually synthesized trigger fixtures. Track provider-source/actual-flow proof separately from SQL predicate tests.
- Add `scripts/test-erp-domains.mjs` to execute existing rolled-back SQL fixtures in one disposable DB with explicit psql-variable translation; reject unknown metacommands. Synthetic actor setup is owner-only and does not provision hosted login accounts.
| Decision | Rationale |
|----------|-----------|
| Serial local checks and a single Next build worker | Avoid adding avoidable load while the host is under memory pressure. |
| Retain the existing stack, routes and functional components | A visual redesign should preserve working workflows and existing database relationships. |
| Labelled sidebar, restrained teal, readable tables and consistent forms | Carries forward the direction already communicated to the user. |

## Issues Encountered
| Issue | Resolution |
|-------|------------|
| Initial dependency install exhausted memory | Successful retry used `NODE_OPTIONS=--max-old-space-size=256 --max-semi-space-size=4 --v8-pool-size=1`, `UV_THREADPOOL_SIZE=1`, and `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline --maxsockets=1`. |
| Memory pressure persists outside the ERP task | Keep local work sequential; do not kill shared helpers or disable tools. |
| Agent startup `uv_spawn` errors | User authorized retries in the same six isolated worktrees; no replacement duplicate worktrees created. |
| Authentication visual inspection: 1 FAIL at 768px | Corrected responsive breakpoint; final production rerender remains pending. |

## Resources
- Verified backup directory: `C:\Users\nekoc\Patchwork Backups\2026-12-10 ERP redesign da1366\`.
- Extracted ZIP and acceptance evidence: `C:\Users\nekoc\AppData\Local\Temp\opencode\patchwork-hope-audit-20261210\`.
- Superseded reusable foundation work: `C:\Users\nekoc\.local\share\opencode\worktree\7f2447\patchwork-erp-completion\`; retain for reference, do not deploy its abandoned schema.
