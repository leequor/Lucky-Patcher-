# Task Plan: Hope ERP redesign, sprint 1–4 verification, and shutdown

## Goal
Complete the existing ERP in `leequor/Lucky-Patcher-` against the supplied HTML and every Hope ERP ZIP requirement from Sprints 1–4; verify every claim with the integrated code and checks, preserve Patchwork data/design backups, then shut down the computer only after the verification gate passes.

![Release verification and delivery boundaries](docs/erp/release-evidence.svg)

## Next Step
Website and database are deployed. Recorded verification: 40 ERP migrations/52 total ledger entries, all928 reference rows/import replay, all137 original Patchwork rows retained,248 Node checks,136 hosted Auth/API/REST/RPC checks,27 live browser checks and eight real PostgreSQL concurrency schedules. All four temporary QA identities are disabled/banned with stale-token and password-login denial. After owner-reported recovery and a signed-in screenshot, the selected personal Superadmin was activated; independent committed-profile/database-permission checks passed without changing Auth. Draft PR302 is published for teammate review. Complete final evidence/docs integration, then resolve the Vercel account's GitHub Login Connection, full mail/business-write journeys and real human acceptance records. Personal browser refresh is distinct from activation proof. Shutdown remains blocked until the full objective is verified.

## Current Phase
Phase 5 — website/database deployed and checked; final evidence handoff and owner/human gates remain.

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
- [x] Apply the existing design direction: labelled navigation, clearer tables, restrained teal actions, consistent forms, light/dark themes.
- [x] Implement user approval/blocking, action/report rights and module switches; full hosted journeys tracked separately.
- [x] Verify customer/product lifecycle and effective-date pricing in the domain fixtures.
- [x] Verify HR separation, current jobs, salary and employment history in the domain fixtures.
- [x] Implement sales, payments, balances and seven reports with filtering and Print/PDF; full hosted journeys tracked separately.
- **Status:** implementation complete; remaining acceptance evidence is explicit in release-evidence.md

### Phase 4: Testing & Verification
- [x] Run existing and regression checks sequentially (248 Node passes, zero failures, five explicit infrastructure skips after the health regression; heavy SQL/browser/hosted checks have separate receipts).
- [x] Verify all 40 migrations, five domain fixtures, 41-right matrix, populated upgrade and eight real PostgreSQL ownership/concurrency schedules.
- [x] Verify final Next 15.5.29 production build and 82 bounded synthetic browser checks at desktop, tablet and mobile widths; hosted journeys remain separate.
- [x] Record scoped local/hosted evidence and remaining acceptance gaps in the release register.
- **Status:** in_progress

### Phase 5: Delivery
- [ ] Publish substantive, tested, issue-linked PRs; respect the requested 60+ target without count padding.
- [x] Publish the integrated release for independent review: draft PR #302, linked to issue #301; 60+ qualified new PRs remain unverified.
- [ ] Preserve teammate review/merge: no assistant merges, self-approval, auto-merge or direct main commits.
- [x] Apply authorized database/Vercel updates after verification; confirm production identity, page/health responses, headers and a real Auth session.
- [x] Complete the bounded production permission/browser checks and selected-owner activation, preserving Auth and audit/guard state.
- [ ] Complete full mail/business-write journeys, personal browser confirmation, persistent automatic Git routing and human acceptance gates.
- [x] Apply/reconcile all 40 ERP migrations on the authorized hosted target and preserve the 12 original entries plus nine original table fingerprints.
- [x] Import all 928 authoritative rows and verify identical replay, source totals and restored trigger modes.
- [x] Complete 136 real hosted Auth/API/REST/RPC checks and 27 real production browser checks; verify the live product PDF contains all 57 source codes once.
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
