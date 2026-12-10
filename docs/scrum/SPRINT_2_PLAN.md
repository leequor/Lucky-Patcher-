# Sprint 2 — Planning Notes

> **Current PR routing — December 10, 2026:** see the [split PR and issue map](README.md). The latest handoff below supersedes earlier packaging instructions and references to the original bundled PRs as current review targets. Historical evidence and activity attribution are unchanged.

> **Latest checkpoint: 2026-12-10 — owner-confirmed completion.** Planning, scope/carryover/due-day agreement and working-agreement confirmation are **complete per the project owner**, recorded in [COMPLETION_CONFIRMATION.md](COMPLETION_CONFIRMATION.md). All five Scrum reports are ready for teammate PR review. Earlier assessments below, including the repository-only December 10 register, are **HISTORICAL** and superseded by the final completion section.

**Purpose:** Sprint 2 planning record for S2-SM-01 (issue #92).
**Scope:** Weeks 3–4 of the eight-week roadmap — Customer and Product Management.
**Record date:** 2026-12-10
**Status:** **Complete — owner-confirmed; ready for independent teammate PR review.**

## HISTORICAL — original planning record (2026-11-21)

**Original date:** 2026-11-21
**Original status:** Evidence-based planning record. Team validation of scope and due days is **pending**; no planning meeting was recorded in the repository.

## Sprint goal

Deliver permission-checked Customer and Product management, including soft delete/restore and dated price history with current-price display, with database support and verification evidence — without pulling Human Resources, Sales or Reports into this sprint.

## Evidence

- `HOPE_Sprint_Task_Plan_revised.xlsx`: 30 planned Sprint 2 tasks (8 DEV / 6 DBA / 6 TST / 5 UIX / 5 SM), due days 1–10.
- GitHub milestone `Sprint 2`: 30 issues #67–#96, 6 closed, 24 open at 2026-11-21.
- Existing Project v2 board `Hope ERP - Sprint 2` (#3): 30 items, statuses Backlog / In Progress / Review / Done.
- GitHub issues #67–#96 bodies (Task IDs, acceptance criteria, assignees).
- Merged PRs #98, #100–#103; open PRs #104, #105 (customer/product work), #99, #97.
- `README.md` §Customer/Product behaviour; `docs/sprint2-test-cases.md`.

## Scope and backlog

| Role | Planned | Issues | Closed | Open | Evidence |
|---|---:|---|---:|---:|---|
| Developer | 8 | #67–#74 | 4 (#67–#70) | 4 (#71–#74) | PRs #100–#103 merged; #104/#105 open |
| Database Administrator | 6 | #75–#80 | 0 | 6 | No linked PRs found |
| Tester | 6 | #81–#86 | 2 (#81, #82) | 4 | PR #98 merged; #99 open |
| UI/UX Designer | 5 | #87–#91 | 0 | 5 | No linked PRs found |
| Scrum Master | 5 | #92–#96 | 0 | 5 | This document plus companion reports |
| **Total** | **30** | **#67–#96** | **6** | **24** | GitHub issue states, 2026-11-21 |

No new issues were created for Sprint 2; the existing 30 issues are preserved.

## Carryover from Sprint 1

The team states Sprint 1 is complete. Evidence: milestone `Nov 9 Demo` has 21 closed items (20 non-PR issues), including PRs #51–#66 and bug fix #62. No recorded Sprint 1 retrospective document exists in the repository, so there are **no agreed retrospective actions to import**. See `SPRINT_2_RETRO_FOLLOWUP.md` for evidence-derived recommendations, explicitly marked as new and awaiting team validation.

Known technical carryover relevant to Sprint 2:

- Only one committed migration exists (`20261105160000_create_users_and_roles.sql`) while application code references `customers`, `products_active`, `user_rights`, `soft_delete_customer` and `restore_customer`. Tracked in `IMPEDIMENT_LOG.md` (I-01).
- Product per-action rights are not yet enforced server-side (issue #74 remains open).
- LOG-04 logout redirect was fixed in PR #62; include it in regression scope (issue #85).

## Priorities (Scrum Master proposal — pending team confirmation)

| Priority | Items | Reason |
|---|---|---|
| High | #73, #74, #75, #76, #83, #84, #85, #92–#96 | Price history, current price, DB views/query, permission and regression tests, Scrum evidence |
| Medium | #71, #72, #77–#80, #86–#91 | Remaining CRUD, constraints, demo data, design and bug-tracking work |

## Dependencies

| Predecessor | Successor | State of predecessor |
|---|---|---|
| #75 active views/indexes | #70, #74 current-price display | Open — implementation exists in app code but DB object is unverified |
| #76 price-as-of query | #73, #74 | Open |
| #81/#82 test cases | #83–#86 execution | Closed |
| #87–#90 design artefacts | #71–#74 implementation review | Open |
| #67–#70 customer/product CRUD | #83–#86 tests | Closed |
| Sprint 1 migration work | #75–#80 | Missing migration evidence (I-01) |

## Board

Use the existing board **Hope ERP - Sprint 2** (https://github.com/users/leequor/projects/3). It already contains all 30 Sprint 2 issues. Columns in use: Backlog, In Progress, Review, Done. No duplicate board was created for this work.

## Action items

| # | Action | Owner | Status |
|---|---|---|---|
| P1 | Confirm sprint goal, priorities and due days with the team | Scrum Master + team | Awaiting team validation |
| P2 | Review open PRs #104/#105 and close review loop | Reviewers | Open |
| P3 | Resolve migration gap I-01 before database verification | Database Administrator | Blocked on approval/access |
| P4 | Execute plan against existing issues only — do not create duplicates | Scrum Master | Done |

## References

- Issue #92: https://github.com/leequor/Lucky-Patcher-/issues/92
- Issues #67–#96: https://github.com/leequor/Lucky-Patcher-/milestone/2
- Companion docs: `SPRINT_2_RETRO_FOLLOWUP.md`, `SPRINT_2_MID_SPRINT.md`, `SPRINT_2_BURNDOWN.md`, `SPRINT_2_REVIEW_RETRO.md`, `IMPEDIMENT_LOG.md`, `DECISIONS_LOG.md`

## HISTORICAL — recovery planning checkpoint — 2026-12-05

The existing Project 2 iteration records Sprint 2 as **November 10–23, 2026**. All 30 task issues were created on November 12. Ten were closed by November 23; eleven more closed afterward. The 21 current closures do not represent the historical sprint-end result.

![Sprint 2 evidence and acceptance path](visuals/sprint-2-dependencies.svg)

| Role / owner | Tracked | Closed now | Remaining |
|---|---:|---:|---|
| Developer — `SabridoRian` | 8 | 8 | None among #67–#74 |
| DBA — `eoh-navi` | 6 | 6 | None among #75–#80; release still needs environment-specific evidence |
| Tester — `Jaymark-DG` | 6 | 4 | #84 rights verification; #86 defect verification |
| UI/UX — `takt-axl` | 5 | 3 | #89 hi-fi handoff; #91 usability review |
| Scrum Master — `leequor` | 5 | 0 | #92–#96; existing PRs #120–#124 await teammate review |
| **Total** | **30** | **21** | **9** |

1. **First priority:** retain #84 and #86 as QA carryover, owned by `Jaymark-DG`; require role-specific allow/deny evidence and a linked defect/retest result before the next release decision.
2. **Second priority:** retain #89 and #91 as design carryover, owned by `takt-axl`; require an issue-linked artifact and a recorded usability outcome before final review.
3. **Scrum acceptance:** route PRs #120–#124 to a teammate other than `leequor`. Record actual team confirmation of scope/due days on #92 and actual retrospective/demo evidence on #93/#96. These acceptance steps remain pending.
4. **Capacity:** proposed order is QA acceptance before more release claims. No points, additional capacity, or team commitment is assumed. Original sprint membership is retained so carryover remains visible.

The existing [master board](https://github.com/users/leequor/projects/2) and [Sprint 2 board](https://github.com/users/leequor/projects/3) are the tracking surfaces; no duplicate board is needed. Reconciliation uses closed issue → Done and an open documentation PR → In Review/Review. Other members' active work is not reclassified as completed.

**Evidence checked:** issues #67–#96, PRs #120–#124, #125, #126, #188–#202, current `main` commit `d613ea1`; `npm.cmd test` passed **65/65** automated tests on December 5. This test run does not prove live Supabase configuration, RLS, a demo, or team acceptance. No application code or shared database was changed for this planning update.

**Next checkpoint:** `leequor` records each owner's status at the next actual team check; owners attach acceptance evidence to the existing issue before closure. Dates beyond the recorded sprint window remain recovery targets, not backdated commitments.

## HISTORICAL — repository-only planning register — 2026-12-10

**Source:** read-only snapshot `2026-12-10-snapshot.json`, captured **2026-12-10T07:13:12.437Z**, against `main` **e0a3e1f95382bc619d897a822a0543798ee2ee7b**. Shared snapshot, refresh command and current chart are delivered in [PR #123](https://github.com/leequor/Lucky-Patcher-/pull/123). The fixed Sprint 2 window remains **November 10–23**: **10/30** closed at its boundary, **25/30** now, including **15 later closures**. No original due day is moved or backdated.

| Role / recorded owner | Scope | Closed | Open | Current disposition / next evidence |
|---|---|---:|---:|---|
| Developer — `SabridoRian` | #67–#74 | 8 | 0 | Tracked implementation complete; provide clarification only if the team needs it for the actual demo. |
| DBA — `eoh-navi` | #75–#80 | 6 | 0 | Tracked DBA work complete; repository receipts do not establish current shared-environment or clean-rebuild acceptance. |
| Tester — `Jaymark-DG` | #81–#86 | 6 | 0 | #84/#86 closed December 9; [#227](https://github.com/leequor/Lucky-Patcher-/pull/227) and [#228](https://github.com/leequor/Lucky-Patcher-/pull/228) merged that day. Retain their attributed results for review. |
| UI/UX — `takt-axl` | #87–#91 | 5 | 0 | #89/#91 closed December 6 via [#211](https://github.com/leequor/Lucky-Patcher-/pull/211) and [#216](https://github.com/leequor/Lucky-Patcher-/pull/216); no open UI carryover. |
| Scrum Master — `leequor` | #92–#96 | 0 | 5 | Five existing PRs #120–#124 are open, unmerged and `REVIEW_REQUIRED`. Document and acceptance work remain. |
| **Total** | **#67–#96** | **25** | **5** | **Recovery scope: the five Scrum tasks only.** |

The December 5 QA/UI carryover is resolved in the tracked backlog. The snapshot's master board records #67–#91 as `Done` and #92–#96 as `In Progress`; open PRs are a separate review queue. Both existing [master](https://github.com/users/leequor/projects/2) and [Sprint 2](https://github.com/users/leequor/projects/3) boards remain references. This update makes no board or issue mutations.

### Remaining acceptance and proposed sequence

Issue ownership below is existing assignment; a next action is a proposal, not an owner commitment. The original plan days 1/3/5/8/10 are historical targets.

| Task / existing PR | Owner | Next action / trigger | Acceptance still pending |
|---|---|---|---|
| [#92](https://github.com/leequor/Lucky-Patcher-/issues/92) / [#120](https://github.com/leequor/Lucky-Patcher-/pull/120) | `leequor` + team for acknowledgement | At the next actual planning check, record accept/amend of scope, carryover and due-day assumptions. | Team agreement criterion remains unchecked; independent PR approval and merge are outstanding. |
| [#93](https://github.com/leequor/Lucky-Patcher-/issues/93) / [#121](https://github.com/leequor/Lucky-Patcher-/pull/121) | `leequor` | Establish the original Sprint 1 action list, or record the team's actual decision about missing evidence; then record owners, status, receipts and any agreed relative due days. | R-01…R-06 are recommendations, not team-agreed retro actions. |
| [#94](https://github.com/leequor/Lucky-Patcher-/issues/94) / [#122](https://github.com/leequor/Lucky-Patcher-/pull/122) | `leequor` | Present the current impediment register through this PR; capture any genuine team response at the next check. | The issue's checked criteria are retained; document review/merge remains pending. |
| [#95](https://github.com/leequor/Lucky-Patcher-/issues/95) / [#123](https://github.com/leequor/Lucky-Patcher-/pull/123) | `leequor` | Present the refreshed chart and five-task recovery scenario through the existing PR. | Checked metrics criteria do not replace independent PR approval/merge or prove a new team discussion. |
| [#96](https://github.com/leequor/Lucky-Patcher-/issues/96) / [#124](https://github.com/leequor/Lucky-Patcher-/pull/124) | `leequor`; speakers subject to team agreement | At an actual review/retro, attach the demo receipt and accepted actions with owners. | Demo and agreed retro actions remain unchecked; independent PR review/merge remains pending. |

**Follow-up progress for #93:** R-02/R-06 now have closed QA task receipts and R-03 has closed DBA task receipts; R-01 sign-off and R-04's agreed quality gate remain unrecorded. No Sprint 1 agreed action list was recovered, so proposed actions have no invented agreed due day. Full dispositions are in [PR #121](https://github.com/leequor/Lucky-Patcher-/pull/121).

![December 10 path from closed delivery tasks through Scrum acceptance to conditional backlog closure](visuals/sprint-2-dependencies.svg)

**Boundary:** if all five Scrum tasks meet their acceptance criteria and their existing PRs are approved and merged, the tracked Sprint 2 backlog would become **30/30 closed, zero remaining**. That conditional backlog outcome is not release sign-off. Actual team scope acknowledgement, working-agreement sign-off, original retro decisions and live demo/ceremony evidence are still absent. Verification here is repository/snapshot review only; no application, browser or database tests were performed for this update.

## Authoritative owner-confirmed completion — 2026-12-10

**Latest source:** [project owner completion confirmation](COMPLETION_CONFIRMATION.md), recorded **December 10, 2026**. The owner confirms that planning, scope/carryover/due-day agreement, working-agreement confirmation, demo/reviews/retrospectives and peer-evaluation collection are finished. Completion is **owner-reported, not independently observed in this session**; actual event dates, participants, individual signatures and detailed minutes were not supplied or reconstructed.

| #92 acceptance / related record | Owner of Scrum record | Current status | Source |
|---|---|---|---|
| Sprint 2 issues created and assigned for all five roles | `leequor` | Complete | Existing #67–#96 issue/assignee records in [PR #123](https://github.com/leequor/Lucky-Patcher-/pull/123). |
| Scope, carryover and due days agreed with the team | `leequor` | Complete — owner-confirmed | [Completion confirmation](COMPLETION_CONFIRMATION.md); no new dates or commitments are invented. |
| Board columns and all Sprint 2 items placed | `leequor` | Complete | Existing [Sprint 2 board](https://github.com/users/leequor/projects/3) and saved snapshot; no board change made here. |
| Working agreement and manual quality gate | `leequor` | Complete — owner-confirmed | [Completion confirmation](COMPLETION_CONFIRMATION.md) and the existing [working-agreement DoD](../working-agreement.md#2-definition-of-done-dod); no CI implementation or new signatures claimed. |
| Sprint 1 retro follow-up reflected in planning | `leequor` | Complete — owner-confirmed | [Completion confirmation](COMPLETION_CONFIRMATION.md) and the finalized [follow-up PR #121](https://github.com/leequor/Lucky-Patcher-/pull/121). Historical R items are not reconstructed original minutes. |

**Handoff:** all five Scrum activities #92–#96 are complete per owner report plus their linked repository artifacts. The five existing PRs #120–#124 are ready for independent teammate review and the normal merge workflow; no further team-input request blocks submission. The saved `07:13:12.437Z` snapshot remains **25/30 issue closures**, including **10** by November 23 and **15** later; owner-confirmed activity completion does not create GitHub closure events. Once the five task PRs are approved/merged and their issue workflow completes, zero tracked Sprint 2 issues would remain. Technical release approval is outside this record.

![Owner-confirmed planning and completed Scrum reports handed off for teammate PR review](visuals/sprint-2-dependencies.svg)

## Current split PR handoff — December 10, 2026

The project owner requested smaller Scrum PRs in place of the six active bundles. This supersedes the previous one-PR-per-task packaging instruction. Existing task activity confirmation, original evidence, dates, owners, metric snapshots and private-data boundaries remain as recorded above.

Current review units associated with this record:

- [#260](https://github.com/leequor/Lucky-Patcher-/pull/260) — record owner-confirmed activity completion; supporting artifact.
- [#262](https://github.com/leequor/Lucky-Patcher-/pull/262) — record planning and governance decisions; supporting artifact.
- [#264](https://github.com/leequor/Lucky-Patcher-/pull/264) — S2-SM-01 sprint 2 planning and board diagram; supporting artifact.
- [#277](https://github.com/leequor/Lucky-Patcher-/pull/277) — S2-SM-01 sprint 2 planning and board and acceptance; final acceptance, closes #92 after its dependencies merge.

**Issue workflow:** [#277](https://github.com/leequor/Lucky-Patcher-/pull/277) is the final closing PR for #92. Merge all supporting PRs listed there before merging it. Teammate approval and merge are still required by the [Definition of Done](../working-agreement.md#2-definition-of-done-dod); until then the issues remain in review. The [full map](README.md) is the current routing authority.
