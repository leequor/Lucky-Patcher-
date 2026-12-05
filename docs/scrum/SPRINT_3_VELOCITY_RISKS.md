# Sprint 3 throughput and next-sprint risk register

**Tracking issue:** [#155 — S3-SM-04](https://github.com/leequor/Lucky-Patcher-/issues/155)

**Recorded:** 2026-12-05

**Source:** [`2026-12-05-throughput.json`](data/2026-12-05-throughput.json) and [`2026-12-05-snapshot.json`](data/2026-12-05-snapshot.json)

## Measurement boundary

The quantitative unit here is **issue count**, not story points. Sprint 1 has 20 tracked issues, Sprint 2 and Sprint 3 have 30 each, and the Sprint 4 issue set has 30 with no confirmed iteration dates. Only two completed configured windows are available. There are no three completed sprint histories for a Monte Carlo forecast, and ceremony, attendance, peer-evaluation, and story-point data are absent. A Scrum health score is therefore not valid.

## Observed throughput

| Configured window | Scope | Closed by boundary | Current closed (2026-12-05) | Late closures after boundary | Interpretation |
|---|---:|---:|---:|---:|---|
| Sprint 1, Oct 19–Nov 9 | 20 | 20 | 20 | 0 | Historical issue-count completion |
| Sprint 2, Nov 10–Nov 23 | 30 | 10 | 21 | 11 | Issues first appeared Nov 12, after the configured start; current state includes late closures |
| Sprint 3, Nov 24–Dec 7 | 30 | 8 as of Dec 5 | 8 | 0 | Active window with 22 open at the snapshot |
| Sprint 4 | 30 | Not applicable | 1 | Not applicable | No configured iteration exists; do not infer dates |

The saved data supports the Sprint 2 boundary count of **10/30**, current **21/30**, and **11** late closures.

## Conditional forecast

Two full calendar dates remain after the December 5 snapshot: December 6 and 7. Team availability, the task-day convention and review capacity are unrecorded, so issue counts cannot support a promised completion date. If required evidence and approvals do not arrive, the open DBA, TST, UI/UX, SM and Sprint 2 carryover items remain open or move to an explicitly agreed recovery scope. A prepared Scrum document may enter review; acceptance still requires the repository DoD and any genuine team/demo evidence specified by its issue.

## Risks and response

| Risk | Evidence | Impact | Response / owner | Trigger |
|---|---|---|---|---|
| Test and live-system evidence lag | No live Supabase/RLS, E2E, screenshot, or sign-off in review notes | Review cannot establish release acceptance | [Jaymark-DG](https://github.com/Jaymark-DG) and [leequor](https://github.com/leequor) coordinate evidence collection | Keep affected issues open when the evidence is absent |
| DBA work has no closure in the snapshot | #135–140 all open | Employee slice may not be deployable or reproducible | [eoh-navi](https://github.com/eoh-navi) attaches SQL/migration/backup evidence | Escalate at final review decision |
| Nine Sprint 2 items remain open | #84, #86, #89, #91, #92–#96 | Prior work competes with Sprint 3 completion | Preserve carryover priorities in [`SPRINT_3_CARRYOVER.md`](SPRINT_3_CARRYOVER.md) | Do not silently remove historical commitments |
| Sprint 4 calendar is unknown | Iteration configuration has no Sprint 4 start/end | Date-based commitments would be invented | [leequor](https://github.com/leequor) confirms the next iteration before scheduling | Use day triggers only until configured |

## Decision rule

Use this register to surface capacity and evidence risk. Do not turn issue closure into story-point velocity, a Monte Carlo interval, a health score, or release approval.
