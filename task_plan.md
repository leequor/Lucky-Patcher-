# Task Plan: Hope ERP redesign, sprint 1–4 verification, and shutdown

## Goal
Complete the existing ERP in `leequor/Lucky-Patcher-` against the supplied HTML and every Hope ERP ZIP requirement from Sprints 1–4; verify every claim with the integrated code and checks, preserve Patchwork data/design backups, then shut down the computer only after the verification gate passes.

![Release verification and delivery boundaries](docs/erp/release-evidence.svg)

## Next Step
The redesigned website is deployed at `https://patchwork-production.vercel.app`, application source `5d6dcc4f49fc6a311dbc26cd620acb41839f7ced`, deployment `dpl_9Qbnsg4HSmTrbJCFRDSCiyXkRRSx`. The database has 42 exact ERP migration sources / 54 total ledger entries and all 928 reference rows. The final read-only preservation receipt confirms all 137 original Patchwork rows, the active personal Superadmin, three active demos and four disabled/banned old QA identities.

Recorded verification: the final tooling-inclusive Node suite has 291 passes / zero failures / six infrastructure skips plus one native-process skip (298 tests), including 16 passing offline runner checks; the deployed application's preceding baseline has 274 passes. Seven rollback SQL fixtures, rights matrix, import/replay and eight real PostgreSQL races retain their own receipts, as do 78 fixture browser checks plus 12 focused mail-feedback scenarios. The final hosted demo run records 98 browser passes and one preserved offline PDF-verifier failure, separately closed by strict verification of all 15 unchanged PDFs. A marked unpaid workflow completed 47 operations including ten cleanup operations, with 52 actual Admin audits and zero payment writes. These are separate evidence scopes, not complete mail or paid HTTP acceptance.

Reconcile these summaries with [the release register](docs/erp/release-evidence.md), then resolve verified SMTP delivery, isolated real paid HTTP acceptance, the Vercel GitHub Login Connection and genuine human acceptance records. Draft PR #302 remains for teammate review. Personal browser refresh is distinct from completed owner activation. Full acceptance and shutdown remain HOLD.

## Current Phase
Phase 5 — website/database deployed and checked; final evidence handoff and owner/human gates remain.

### Current follow-up — 2026-12-11
- [x] Recheck the authorized SMTP settings without sending mail: latest 07:40:57 +08:00 inspection still reports SMTP disabled and host/port/username/sender absent; password presence is unobserved.
- [x] Initialize one unique, unlinked scratch Supabase configuration without starting services or copying private environment files.
- [x] Independently verify offline preparation: 202 source bindings, both binaries, 42 migration copies and byte-identical generated SQL; retain unexecuted runtime/schema status.
- [x] Prepare and independently review the isolated real HTTP payment runner; prove its production-target guards with offline tests. Windows build-tree correction is source-reviewed; the fresh preparation retains NOT_RUN/UNEXECUTED status.
- [ ] Run the real isolated journey only after engine, images and capacity are verified; preparation does not close acceptance.
- [x] Reconcile fresh Git connection and local capacity observations, publish substantive tested tooling for teammate review, and retain all owner/human gates. Tooling commit `339686d` is published in open draft PR #302 with review required and auto-merge off.
- [x] Reconcile delayed database review #309 against its existing corrections and separate revision-bound receipts; focused offline regression passes. Fresh 07:41:24 provider/alias/public verification confirms the same READY deployment and connected health. Local paid HTTP execution remains blocked by 277.78 MiB free RAM and the unavailable Docker Linux pipe at 07:40:46.
- [x] Recheck Vercel Git routing: GitHub CLI can read the repository and feature branch, but the Vercel project still lacks saved repository/production-branch settings; Login Connection and GitHub App access remain unobserved. No routing mutation was made.

## Phases

### Phase 1: Requirements & Discovery
- [x] Establish `feat/erp-design-20261210` on the Lucky ERP baseline `46e387a`.
- [x] Preserve the previous design, staff approval work and pre-redesign ERP archives.
- [x] Complete dependencies with the low-memory install command.
- [x] Record repository ownership boundaries and current resource findings.
- [x] Map every supplied HTML/ZIP requirement to an ERP route, API, migration and verification (91 source assertions; 120 task cells).
- **Status:** complete

### Phase 2: Planning & Structure
- [x] Preserve Next.js 15, React 19, JavaScript, Tailwind 4 and the existing Supabase schema.
- [ ] Complete the screen/function acceptance checklist and distinct review units.
- [x] Establish the authorized replacement targets: Vercel `patchwork-production`, Supabase `yzdkyfdbgjyzfupmsjbx`; recheck current identity before hosted writes.
- **Status:** in_progress

### Phase 3: Implementation
- [x] Apply the verified `editorial-greeting` design: sage surfaces, self-hosted Instrument typography, labelled navigation/disclosures, readable tables and light/dark themes.
- [x] Implement user approval/blocking, action/report rights and module switches; full hosted journeys tracked separately.
- [x] Verify customer/product lifecycle and effective-date pricing in the domain fixtures.
- [x] Verify HR separation, current jobs, salary and employment history in the domain fixtures.
- [x] Implement sales, payments, balances and seven reports with filtering and Print/PDF; full hosted journeys tracked separately.
- **Status:** implementation complete; remaining acceptance evidence is explicit in release-evidence.md

### Phase 4: Testing & Verification
- [x] Run existing and regression checks sequentially (latest tooling-inclusive run: 291 Node passes, zero failures, six infrastructure skips plus one native-process skip; earlier application baseline 274 passes; SQL/browser/hosted checks have separate receipts).
- [x] Verify all 42 migrations, seven rollback domain fixtures, 41-right matrix, import/replay, 13 baseline checks and eight real PostgreSQL ownership/concurrency schedules; retain the earlier populated public-schema upgrade's narrower scope.
- [x] Verify the final Next 15.5.29 production build, 78 fixture browser checks and 12 focused mail-feedback scenarios; hosted journeys retain separate receipts and the actual mail-delivery gate stays open.
- [x] Record scoped local/hosted evidence and remaining acceptance gaps in the release register.
- **Status:** in_progress

### Phase 5: Delivery
- [ ] Publish substantive, tested, issue-linked PRs; respect the requested 60+ target without count padding.
- [x] Publish the integrated release for independent review: draft PR #302, linked to issue #301; 60+ qualified new PRs remain unverified.
- [ ] Preserve teammate review/merge: no assistant merges, self-approval, auto-merge or direct main commits.
- [x] Apply authorized database/Vercel updates after verification; confirm production identity, page/health responses, headers and a real Auth session.
- [x] Complete the bounded production permission/browser checks and selected-owner activation, preserving Auth and audit/guard state.
- [ ] Complete full mail/business-write journeys, personal browser confirmation, persistent automatic Git routing and human acceptance gates.
- [x] Apply/reconcile all 42 ERP migration sources / 54 ledger entries on the authorized hosted target, preserving original migration bytes and all 137 original rows across nine tables.
- [x] Import all 928 authoritative rows and verify identical replay, source totals and restored trigger modes.
- [x] Verify three real demo-role logins and report exports in the final 98-pass hosted browser run; preserve its offline verifier failure and separately verify all 15 unchanged PDFs / 49 pages / 712 record occurrences.
- [x] Complete the reviewed 47-operation unpaid production workflow and cleanup; reconcile 52 actual Admin audits, ten retained tombstones, zero payment writes and unchanged financial totals.
- [x] Disable the four temporary QA identities, revoke grants/modules, verify stale JWT denial and persisted provider bans with denied password logins.
- **Status:** in_progress

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| Work in the Lucky ERP worktree, not the superseded Patchwork repair application | The user's latest target is `leequor/Lucky-Patcher-`; the stacks and schemas differ. |
| Run one local test/build at a time while RAM is tight | The machine has 7.78 GB physical RAM and under 1 GB free; the first dependency install exhausted memory. |
| Preserve existing work in other worktrees | Session `ses_da102f07cffepVvxk59qAMozkX` owns Patchwork staff registration/approval. |
| Fix verified behavior at shared boundaries | Preserve functioning implementations; do not transplant the abandoned `erp_` schema. |
| At most seven workers; primary owns shell, integration and verification | User explicitly authorized up to seven on Dec 11; disjoint file ownership prevents parallel edits, and the primary runs database checks one at a time. |
| First ERP owner is Neko Chan, preserving the existing password | User explicitly selected the confirmed `nekochards@gmail.com` Auth account; legacy role metadata is not carried over automatically. |

## Errors Encountered
| Error | Resolution |
|-------|------------|
| `FATAL ERROR: Committing semi space failed. Allocation failed - JavaScript heap out of memory` during the first `npm ci` | Retry succeeded with a 256 MB old-space cap, 4 MB semi-space, one V8 worker, one libuv worker and `--maxsockets=1`; 55 packages installed in 32 seconds. |
| Docker Linux pipe unavailable | Preserve the portable PGlite approach for isolated SQL verification; do not run concurrent PGlite instances. |
| Six initial agent launches failed `EUNKNOWN: unknown error, uv_spawn` | Retried the same six sessions/worktrees at the user's request; acceptance audit subsequently returned verified documents. |
| Auth story wrapped into four lines at tablet width | Move the single-column auth breakpoint from 760px to 960px; rerender required. |
| Prior specialist sessions could not be reattached after the server/session restart (`Session ... is not a child of the current session`) | Kept all existing worktrees intact and started one replacement worker scoped to those same isolated worktrees; no worktree was removed or reset. |
| Saved deployment hash assertion used a mistyped expected digest | Rechecked the independently recorded deployment receipt SHA-256 `4b58af9c2a20d080741683b0b468c383de2d9d7d1686068771567945b58f32fe`; saved receipts are unchanged. |
| Re-adding an existing swarm worker with a different brief was rejected | Reused the existing named sessions through explicit board handoffs; no duplicate workers were created. |
| Native planning validator rejects the established plan's legacy phase/status syntax | Reported in progress.md; preserved the existing plan instead of initializing or replacing it. This is a planning-format limitation, not a product test result. |
