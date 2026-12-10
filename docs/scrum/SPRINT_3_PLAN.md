# Sprint 3 planning notes and board

**Task:** [#152 — S3-SM-01](https://github.com/leequor/Lucky-Patcher-/issues/152), plan day 1. **Owner:** `leequor`.
**Recorded:** December 10, 2026; GitHub evidence cutoff `2026-12-10T07:13:12.437Z`, main `e0a3e1f`.
**Status:** Recovery plan ready for review; actual planning agreement remains pending.

![Sprint 3 acceptance path](visuals/s3-sm-01-planning.svg)

## Goal and calendar

Deliver department/job management, employee profiles and dated job history, with permission checks, database evidence, testing and usable screens. The existing [Project 2](https://github.com/users/leequor/projects/2) iteration ran **November 24–December 7**. This is a later recovery record, not backdated planning minutes. Plan days 1–10 are relative task targets; their working-day convention and individual availability were not recorded.

Scope remains the 30 original issues [#127–#156](https://github.com/leequor/Lucky-Patcher-/milestone/4). Ten closed by December 7 UTC end-of-day; 22 are closed now, including twelve later closures. Issue counts describe workflow, not equal effort or live acceptance.

| Role / owner | Scope | Closed / total | Remaining / next evidence |
|---|---|---:|---|
| Developer / `SabridoRian` | #127–#134 | 8/8 | Clarify implementation during review; no new developer task assigned here |
| DBA / `eoh-navi` | #135–#140 | 3/6 | #138 delete integrity (PR #239), #139 demo data (PR #241), #140 indexes and backup/restore |
| Tester / `Jaymark-DG` | #141–#146 | 6/6 | Attribute existing test records; do not substitute issue closure for a candidate-specific demo |
| UI/UX / `takt-axl` | #147–#151 | 5/5 | Handoff/usability documents are in main; retain their acceptance limitations |
| Scrum Master / `leequor` | #152–#156 | 0/5 | Five individual documentation PRs; actual agreement/review outcomes remain pending |
| **Total** | **30 issues** | **22/30** | **8 open** |

## Proposed recovery order and capacity

1. Review the existing DBA evidence in PRs #239/#241; the DBA supplies #140 recovery evidence. Do not duplicate their implementation.
2. Review each Scrum task separately, retaining Sprint 2's five open Scrum tasks in their original sprint. Use an independent teammate reviewer; do not assume reviewer capacity or promise a finish date.
3. Confirm the recovery scope, available members, task-day convention and next actual review slot with the team. Record the source/date of each acceptance; no attendee or commitment is presumed.

Dependencies: department/job/employee implementation → database integrity and reproducible fixtures → attributed QA evidence → actual team review. The DBA reports already document #135–#137; a clean rebuild/backup result remains separate from those checks.

## Board readback and proposed corrections

All 30 Sprint 3 issues retain their recorded iteration and milestone. The board's Status options are **Todo → In Progress → In Review → Done**. #141/#142 are closed but still show In Progress; #152–#156 show Todo despite prepared documents. Proposed board changes are #141/#142 → Done after confirming their existing DoD, and prepared Scrum cards → In Review after the team accepts this handoff. **No issue, milestone or project field was changed in this pass.**

The [working agreement](../working-agreement.md) requires a linked issue, teammate approval, documented verification, no secrets, and an eventual merge. Its blank confirmation table does not prove everyone acknowledged it. This plan does not close #152 or supply that acknowledgement.

## Decisions and follow-up

| Decision / action | Owner | Checkpoint / measurable evidence | State |
|---|---|---|---|
| Preserve original scope and actual sprint boundary | `leequor` | Snapshot and current-versus-boundary totals linked | Recorded |
| Use one PR per Scrum task; retain earlier combined #210 as history | `leequor` | Ten S3/S4 task PRs replace the combined proposal | Publication handoff |
| Confirm scope, availability and next review | Team; `leequor` facilitates | Actual acknowledgement with date/source before claiming agreement | Pending |
| Verify #138–#140 and resolve board discrepancies | DBA / authorized board maintainer | Evidence links and recorded dispositions | Pending; proposal only |

At the next actual check-in, record owner responses. An acknowledged blocker unresolved for two working days is escalated by `leequor` to the team lead/instructor with evidence; neither an escalation nor receipt is claimed here.

## Verification and review record

This branch contains the plan, accessible diagram and [task review notes](review-notes/S3-SM-01.md). Counts and assignment/calendar readbacks come from the [saved evidence](https://github.com/leequor/Lucky-Patcher-/blob/docs/s3-sm-04-velocity-risks/docs/scrum/data/2026-12-10-snapshot.json). Documentation checks cover scope, links and SVG structure. No app, SQL, deployment, ceremony or teammate sign-off was executed. The [December 5 report](https://github.com/leequor/Lucky-Patcher-/blob/5b48ce8323845ff4f3867d91ba580e80b82751d0/docs/scrum/SPRINT_3_PLAN.md) remains historical evidence.
