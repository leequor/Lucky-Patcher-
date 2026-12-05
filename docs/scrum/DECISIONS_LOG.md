# Delivery Decisions Log

**Purpose:** Record scope and governance decisions made during this Sprint 2 Scrum Master pass.
**Scope:** Sprint 2.
**Date:** 2026-11-21
**Status:** Proposed record. Team-confirmed decisions are marked explicitly; others are Scrum Master decisions made within the evidence available.

| ID | Date | Decision | Basis | Impact | Owner | Confirmation |
|---|---|---|---|---|---|---|
| D-01 | 2026-11-21 | Treat Sprint 1 as complete; do no Sprint 1 work | Team statement | Sprint 1 issues and milestone were left in their existing state; no Sprint 1 artefacts were created | Scrum Master | Team stated |
| D-02 | 2026-11-21 | Work only on the five open Scrum Master issues #92–#96 | Team instruction | No new issues, no changes to Sprint 2 delivery issues, no board mutations | Scrum Master | Team instructed |
| D-03 | 2026-11-21 | Preserve all pre-existing GitHub issues and PRs | No-fabrication / preserve-history rule | Existing issue numbers, states and comments retained | Scrum Master | Scrum Master decision |
| D-04 | 2026-11-21 | Report velocity as an issue-count proxy, not story points | No estimates exist in plan or issues | `SPRINT_2_BURNDOWN.md` labels all figures as proxy | Scrum Master | Scrum Master decision |
| D-05 | 2026-11-21 | Do not claim a Sprint 1 or Sprint 2 retrospective/demo meeting | No meeting evidence in repository | Reports marked with pending collaborative validation | Scrum Master | Scrum Master decision |
| D-06 | 2026-11-21 | Use the existing `Hope ERP - Sprint 2` board; do not create a duplicate | Board #3 already holds all 30 Sprint 2 issues | All board references point to project #3 | Scrum Master | Scrum Master decision |
| D-07 | 2026-11-21 | No Supabase/Vercel cloud changes | Access not confirmed; shared database risk | I-08 remains blocked pending user approval | Scrum Master | Scrum Master decision |
| D-08 | 2026-11-21 | No production deployment or billable action | No explicit approval | None taken | Scrum Master | Scrum Master decision |

## Change control

Any change to scope, priority or acceptance criteria after this date must be added here with requester, reason, affected issues and sprint impact, and must be reflected in `SPRINT_2_PLAN.md`.

## References

- Issues #92–#96: https://github.com/leequor/Lucky-Patcher-/labels/scrum
- `docs/scrum/SPRINT_2_PLAN.md`, `docs/scrum/IMPEDIMENT_LOG.md`

## Recovery decisions — 2026-12-05

These entries extend the historical November 21 scope; they do not rewrite it.

| ID | Decision and reason | Affected issues | Owner / acceptance |
|---|---|---|---|
| D-09 | The user requested all Scrum Master work and then explicitly limited work to that role. Prepare reports and tracking updates only. | #92–#96, #152–#156, #182–#186 | `leequor`; no developer, DBA, QA, or UI deliverables claimed |
| D-10 | Refresh existing Sprint 2 PRs rather than open duplicates. Keep their original checkpoint as history. | PRs #120–#124 | `leequor`; teammate approval still required |
| D-11 | Reconcile existing boards with issue states, use the recorded Sprint 2/3 iteration dates, and group existing Sprint 3/4 issues in milestones. Sprint 4 has no confirmed calendar. | #67–#96, #127–#186 | `leequor`; verify tracking changes through GitHub readback |
| D-12 | Separate closures within a sprint window from later closures. Use issue counts, with no invented story points or forecast precision. | #95, #155 | `leequor`; reproducible dated evidence accompanies the reports |
| D-13 | Release acceptance remains pending live verification, actual reviews/ceremonies, and peer-evaluation receipts. Document requests and owners; do not sign for teammates. | #93, #96, #156, #184–#186 | Team / assigned owners supply the remaining evidence |
