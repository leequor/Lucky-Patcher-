# Findings & Decisions

## Current verified delivery — 2026-12-11

- Production deployment `dpl_9Qbnsg4HSmTrbJCFRDSCiyXkRRSx` is recorded READY at `https://patchwork-production.vercel.app`, application source `5d6dcc4f49fc6a311dbc26cd620acb41839f7ced`. Independent provider/alias checks verified six runtime responses, all four security headers and 16 static assets. Later commits through `155bcc1d94a8b8fc040cea99771f8e194299d475` change documentation only; no new application deployment is inferred from them.
- Draft [PR #302](https://github.com/leequor/Lucky-Patcher-/pull/302) references issue #301 and remains OPEN, review required, with no auto-merge. Its review/merge belongs to a teammate. The requested 60+ qualified PR target is not established by historical merged counts or this one integrated review PR.
- Vercel's supported Git connection command fails HTTP 400 requiring the account's GitHub Login Connection. Saved project readback is `gitLink=null`; direct CLI deployment is live and the obsolete repository cannot auto-deploy. This is an account-level manual action, not missing ERP source or a failed production build.
- Read-only Supabase configuration confirms the production Site URL, enabled email confirmations and a saved redirect pattern covering `/reset-password`. The later SMTP diagnostic at `2026-12-10T21:33:26.987Z` confirms custom SMTP disabled with no host, port, username or sender configured. Actual confirmation/setup/recovery delivery, expiry/reuse and effective throttling remain unverified; John Wick's reported setup email is not claimed delivered.
- Final hosted demo acceptance records 98 browser passes using three real form logins with 41/41/13 rights. Its one offline PDF-verifier failure remains in the original receipt. Separate strict offline verification passes all 15 unchanged PDFs / 49 pages / 712 record occurrences, including User salary redaction. These results supersede the earlier 27-check browser scope only for the corresponding tested behavior; hosted console telemetry was not collected by the final helper.
- Exactly one final repeatable-read/read-only query at server time `2026-12-10T21:03:58.632765Z` verified all 137 original rows across nine tables, all 42 migration sources / 54 ledger entries, 34 non-Auth fingerprints and 14 stable Auth hashes. Only two marked demo login timestamps changed; the owner's full Auth/profile hashes and all eleven non-demo Auth rows remained unchanged. Three demos remain active; four old QA identities remain blocked/banned without grants/modules.
- Selected Neko Chan account is now an active Superadmin after owner-reported recovery and a signed-in pending-account screenshot. Activation committed at18:02:53.124Z; independent profile/permission reads confirm completed setup, access version2, enabled guard/audit and zero active QA accounts. The complete Auth row was unchanged during activation; no personal password/session was captured.
- Supabase `yzdkyfdbgjyzfupmsjbx` has the committed 42-source / 54-entry release: the frozen 40-source / 52-entry base plus separately reviewed additive reference and staged-mail upgrades. Original migration bytes remain unchanged; the final preservation receipt supplies the later data comparison.
- All 928 authoritative reference rows are imported; replay is identical, canonical counts/totals match and original trigger modes are restored. The import actor is a primary-controlled temporary QA operator, recorded accurately rather than attributed to an unverified personal login.
- First-owner activation is complete; normal Users approval/setup, recovery-link expiry/reuse/resend and actual human roster acceptance remain separate. Personal browser confirmation follows a status refresh.
- Current-chain local evidence: 274 Node passes with six explicit infrastructure skips; seven rollback SQL fixtures, 41-right matrix, reference import/replay and 13 baseline checks; eight real PostgreSQL schedules with restricted platform ownership. The earlier populated public snapshot upgrade retains its original scope. These bounded checks do not imply complete provider/mail/human acceptance.
- The `editorial-greeting` redesign, seed `78008777`, uses sage surfaces, self-hosted Instrument typography and labelled disclosures. The saved 78-check fixture browser run and 12 focused mail-feedback scenarios exercise real rendered React against synthetic external boundaries; normal mail remains a separate gate.
- One reviewed unpaid production workflow completed 47 operations including ten cleanup operations, with 52 actual Admin audits and zero payment writes. All ten marked rows remain soft-deleted; final active counts and revenue/paid/balance `688935.47 / 665326.58 / 23608.89` match the baseline. Isolated real Auth→Next→PostgREST→PostgreSQL partial/full payment acceptance remains pending local engine/images/capacity.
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

The following dated implementation findings retain their historical scope; later corrections and verification are recorded in [the current release evidence](docs/erp/release-evidence.md).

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
