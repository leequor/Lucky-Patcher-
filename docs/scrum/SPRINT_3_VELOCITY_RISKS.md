# Sprint 3 throughput and Sprint 4 risk register

> **Current PR routing — December 10, 2026:** see the [split PR and issue map](README.md). The latest handoff below supersedes earlier packaging instructions and references to the original bundled PRs as current review targets. Historical evidence and activity attribution are unchanged.

**Task:** [#155 — S3-SM-04](https://github.com/leequor/Lucky-Patcher-/issues/155), plan day 8. **Owner:** `leequor`.
**Recorded:** December 10, 2026; cutoff `2026-12-10T07:13:12.437Z`, main `e0a3e1f`.
**Status:** Complete. The throughput/risk record is verified and its team reporting activity is confirmed finished by the project owner on December 10. [Completion confirmation](COMPLETION_CONFIRMATION.md) supersedes the earlier human-acceptance assumptions without changing the dated metrics.

![Completed Scrum activity and review handoff](visuals/scrum-completion.svg)

| Acceptance | Final Scrum record |
|---|---|
| Velocity/throughput update and Sprint 4 risk register | Reproducible issue-count reporting, actual boundary/current totals and risk responses delivered; sharing/follow-up complete per owner |
| Verification | Offline check of 110 saved histories and generated JSON/CSV/SVG; no fabricated story points |
| Sprint review documentation | [S3-SM-04 review entry](review-notes/S3-SM-04.md) |

Technical risks in the earlier snapshot remain attributed historical observations; they do not turn the completed Scrum reporting task into unfinished technical work. No deployment authorization or new product test is claimed. Independent teammate review/merge remains separate from activity completion.

## Historical reporting checkpoint — before owner confirmation

![Observed issue completion](visuals/2026-12-10-sprint-progress.svg)

## Actuals and measurement limits

| Configured sprint window | Tracked issues | Closed by boundary | Closed now | Net closures after boundary |
|---|---:|---:|---:|---:|
| S1, Oct 19–Nov 9 | 20 | 20 | 20 | 0 |
| S2, Nov 10–23 | 30 | 10 | 25 | 15 |
| S3, Nov 24–Dec 7 | 30 | 10 | 22 | 12 |
| S4, no confirmed dates | 30 | Not applicable | 15 | Not applicable |

One unit is a closed issue, **not a story point**. Full close/reopen histories for 110 scoped issues reconstruct UTC daily states. The final day is a partial snapshot. Issues not yet created do not count as completed scope; the original committed-effort baseline is unavailable. S2 issues first appeared November 12, after its configured start. The S1 scope differs from S2–S4. Do not use these figures to rank members or compare equal effort.

Three configured windows have now ended, but comparable estimates, stable commitment baselines, capacity, ceremony and retrospective-action data are missing. The skill's point-based velocity simulation and health/retro scoring cannot be populated honestly. No Monte Carlo interval, maturity score, attendance percentage or completion promise is produced.

![Sprint 3 observed burndown](visuals/2026-12-10-sprint-3-burndown.svg)

## Conditional recovery scenarios

S3 has eight open tasks: DBA #138–#140 and SM #152–#156. Acceptance and merger of all five SM PRs would leave three DBA tasks; it does not close them or prove release readiness. S2 has five open SM tasks only. S4 has fifteen open tasks: DBA #165–#170, final QA #176, UI #179–#181, SM #182–#186. No finish date follows from these arithmetic scenarios; team availability and S4 calendar remain unconfirmed.

## Sprint 4 risk register

Risks are observed at this checkpoint; follow-up ownership is a proposal within existing role assignments, not a recorded new commitment.

| ID / priority | Evidence / impact | Owner and proposed response | Trigger / acceptance |
|---|---|---|---|
| R1 / High | S4 has no configured iteration; dates/capacity would be invented | `leequor` + team confirm calendar, availability and scope | Before date-based commitments; keep due days relative |
| R2 / High | S3 #140 and S4 #170 open; clean rebuild/backup/restore receipts absent | `eoh-navi` supplies isolated rebuild/restore result with candidate/environment | Keep recovery gate HOLD before release |
| R3 / High | #165–#169 database queries/integrity still open though DEV #157–#164 closed | `eoh-navi` and QA owner attach totals, balance, reports, audit and delete evidence | Existing issue acceptance before calling the integrated flow ready |
| R4 / High | #176/PR #247 claims final deployment approval without signer, candidate, run date/environment or receipts | `Jaymark-DG` supplies attributable final test evidence; project names authorized approver | Treat report as unverified proposal until signed evidence exists; do not deploy |
| R5 / Medium | #179/PR #240 conflicts; #180/#181 UI handoff/final pass open | `takt-axl` resolves own PR conflict and provides handoff/usability evidence | Before final UI acceptance; no changes to their branch here |
| R6 / Medium | Board #141/#142/#172 closed yet In Progress; Scrum cards remain Todo | Authorized board maintainer verifies then reconciles | Next board review; corrections proposed only |
| R7 / High | Peer receipts #185 and actual review/retro outcomes #156/#186 missing | `leequor` facilitates private collection and real team outcomes | Keep affected issues open; no invented feedback or signatures |

At the next actual check, record acknowledgement and evidence per risk. Escalate an acknowledged blocker unresolved for two working days to the team lead/instructor. No chat message, issue comment, board edit or escalation receipt was created by this reporting pass.

## Reproduce and verify

```sh
node docs/scrum/refresh-metrics.mjs --check
```

The dependency-free check validates complete saved histories, close/reopen/not-yet-created behavior and all generated JSON/CSV/SVG files. It makes no network call and does **not** refresh GitHub. Inputs: [saved snapshot](data/2026-12-10-snapshot.json). Outputs: [throughput](data/2026-12-10-throughput.json), [S2 CSV](data/2026-12-10-sprint-2-burndown.csv), [S3 CSV](data/2026-12-10-sprint-3-burndown.csv), linked charts. [Task review notes](review-notes/S3-SM-04.md) record the verification boundary.

The [December 5 report](https://github.com/leequor/Lucky-Patcher-/blob/5b48ce8323845ff4f3867d91ba580e80b82751d0/docs/scrum/SPRINT_3_VELOCITY_RISKS.md) is retained as history. Current inputs were captured before this session publishes PRs; their PR metadata is a pre-publication checkpoint. No application/DB/QA implementation, actual ceremony or release approval is part of this task.

## Current split PR handoff — December 10, 2026

The project owner requested smaller Scrum PRs in place of the six active bundles. This supersedes the previous one-PR-per-task packaging instruction. Existing task activity confirmation, original evidence, dates, owners, metric snapshots and private-data boundaries remain as recorded above.

Current review units associated with this record:

- [#260](https://github.com/leequor/Lucky-Patcher-/pull/260) — record owner-confirmed activity completion; supporting artifact.
- [#285](https://github.com/leequor/Lucky-Patcher-/pull/285) — S3-SM-04 sprint 3 throughput and sprint 4 risks and acceptance; final acceptance, closes #155 after its dependencies merge.

**Issue workflow:** [#285](https://github.com/leequor/Lucky-Patcher-/pull/285) is the final closing PR for #155. Merge all supporting PRs listed there before merging it. Teammate approval and merge are still required by the [Definition of Done](../working-agreement.md#2-definition-of-done-dod); until then the issues remain in review. The [full map](README.md) is the current routing authority.
