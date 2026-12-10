# Sprint 4 release checklist and demo script — S4-SM-03

> **Current PR routing — December 10, 2026:** see the [split PR and issue map](README.md). The latest handoff below supersedes earlier packaging instructions and references to the original bundled PRs as current review targets. Historical evidence and activity attribution are unchanged.

**Status: COMPLETE - owner-confirmed on December 10, 2026; ready for independent PR review.**

| Record | Value |
|---|---|
| Tracking issue | [#184 — Release checklist and demo script](https://github.com/leequor/Lucky-Patcher-/issues/184) |
| Task-plan due target | **Sprint 4 day 8**; actual activity dates were not supplied |
| Scrum owner | Alexander Campita (`leequor`); release-checklist and demo coordination |
| Historical repository cutoff | **2026-12-10T07:13:12.437Z** |
| Latest completion source | [Project owner completion confirmation](COMPLETION_CONFIRMATION.md), recorded **2026-12-10** |
| Repository baseline | `e0a3e1f95382bc619d897a822a0543798ee2ee7b`; not a designated release candidate |
| Review-note fragment | [S4-SM-03 review entry](review-notes/S4-SM-03.md) |

![Completed release checklist and owner-confirmed demo activities](visuals/s4-sm-03-release-demo.svg)

The owner confirmed on December 10 that the Scrum activities were already finished: "we actually finished all those already, i want you to make it all complete we need all pr's done by now do only scrum's work". The [canonical confirmation](COMPLETION_CONFIRMATION.md) is the latest source. **The release checklist/script are authored and demo activities are complete per owner confirmation.** This replaces the earlier preparation-only classification without requesting another demonstration or proof package.

The owner did not supply actual activity dates, attendees, measured demo duration, candidate/environment, deployment authority or a QA signer. Those details are not invented. Scrum completion does not imply production deployment, successful live acceptance runs or technical release authorization.

The separate [historical snapshot](https://github.com/leequor/Lucky-Patcher-/blob/docs/s3-sm-04-velocity-risks/docs/scrum/data/2026-12-10-snapshot.json) records **15/30** Sprint 4 issues closed at 07:13: DEV **8/8**, DBA **0/6**, QA **5/6**, UI/UX **2/5**, SM **0/5**. Open then: **#165-#170, #176, #179-#186**; no S4 dates were configured there. These dated technical/GitHub states are not current blockers to completing this Scrum PR.

## Authored release checklist

This completed checklist records coordination coverage and technical ownership. It is not a set of newly outstanding Scrum requirements or a declaration that this editing pass executed technical gates.

| Checklist category | Existing accountable role | Authored coverage / attribution |
|---|---|---|
| C0 - planning and scope | `leequor` / project owner | Planning and scope work are owner-confirmed complete. Specific dates/capacity and any technical release candidate are undisclosed. |
| C1 - feature traceability | Rian Sabrido (`SabridoRian`) | #157-#164 map sales, reports, lifecycle and audit features to their existing implementation/review records. |
| C2 - DB integrity and recovery | Ivanhoe Rabaca (`eoh-navi`) | #165-#170 cover totals, balances, report/audit queries, deletion behavior and migration/backup/restore responsibilities. No new SQL or recovery run is claimed. |
| C3 - QA and sign-off | Jaymark De Guzman (`Jaymark-DG`) | #171-#176 cover effective-date prices, payments, seven reports, rights, print/PDF, E2E and regression. No technical signer or test result is generated here. |
| C4 - UI handoff | Ian Kenneth Rafanan (`takt-axl`) | #177-#181 retain design/handoff/usability ownership and report/screen references. |
| C5 - demo coordination | `leequor` / project owner | Script/checklist authored; demo activities **complete per owner confirmation recorded December 10**. Actual presenters and activity dates were not supplied. |

The audit recorded [PR #247](https://github.com/leequor/Lucky-Patcher-/pull/247) open at head `403c9dc25f2eb24e05ab722f65cdc31630485809`, with release-approval wording but no identified candidate/environment, run receipts or dated signer in that document. [PR #240](https://github.com/leequor/Lucky-Patcher-/pull/240) was conflicting in the audit. These historical technical-owner observations are preserved without changing those PRs or making them conditions on this completed Scrum deliverable.

The [baseline product review notes](https://github.com/leequor/Lucky-Patcher-/blob/e0a3e1f95382bc619d897a822a0543798ee2ee7b/docs/sprint4-review-notes.md) report earlier local product checks. None was rerun here. This completed Scrum package supplies no new technical deployment authorization, QA signature, SQL output, running-product acceptance or production deployment claim.

## Authored demo script - retained reference

Demo activities are owner-confirmed complete. The script below remains a reusable six-minute reference; its allocations are **not measured event timings**, and listed roles are **not an attendance or presenter record**. A short demonstration samples reports rather than certifying every live product path. Credentials and private/test data are not published.

| Script allocation | Role reference | Demonstration coverage | Existing issue references |
|---|---|---|---|
| 0:00-0:30 | `leequor` | Introduce scope and distinguish a demonstration from technical deployment authorization. | #182/#184; use only actual candidate/context information when reusing the script. |
| 0:30–1:15 | `SabridoRian` | Search sales and create a test sale with customer, salesperson and generated number. | #157 and associated acceptance receipt. |
| 1:15–2:00 | `SabridoRian` | Add/edit/remove a line item; show price effective on the sale date and totals. | #158/#165; test case for current/backdated price and missing-price handling. |
| 2:00–2:45 | `SabridoRian` | Record a test payment; compare transaction/customer balances and demonstrate an overpayment rejection. | #159/#162/#166/#172; isolated test data. |
| 2:45-4:00 | `SabridoRian` / QA role | Show one master report and one ranking report, date/Top N filters, print/PDF and a denied role. | #160/#161/#167/#173; seven-report acceptance remains technical-owner work. |
| 4:00–5:00 | `SabridoRian` | Show sale delete/restore and rights denial; audit view as superadmin and denial to another role. | #163/#164/#168/#169; candidate-specific authorization results. |
| 5:00-6:00 | `Jaymark-DG` / `leequor` | Attribute product outcomes to their actual sources and summarize Scrum completion. | #174-#176/#184; no invented defect count, technical signer or release decision. |

## Completion record and verification

| Issue criterion | Completed evidence |
|---|---|
| S4-SM-03 works as described in the task plan | Checklist/script authored; demo activities completed per [owner confirmation](COMPLETION_CONFIRMATION.md); **day-8** target retained. |
| Verified with a test, screenshot or SQL result | Automated documentation checks cover snapshot arithmetic, issue traceability, local links, SVG XML/accessibility/text bounds, whitespace and task scope. No new product test/SQL result is asserted. |
| Documented and added to sprint review notes | This completed record, the diagram and [S4-SM-03 review fragment](review-notes/S4-SM-03.md). |

Actual activity dates, attendees, measured duration, environment/candidate and any recording/technical approval details were not supplied. Their omission does not leave the Scrum activity incomplete. A walkthrough or recording used on future reuse of the script must be labelled according to its real source; this reference does not assert which fallback, if any, occurred.

**Workflow remaining:** independent PR review and merge under the existing [DoD](../working-agreement.md). Scrum checklist and demo work are complete and ready for review; no further proof or rehearsal is requested. This local editing pass performs no app test, build, SQL, browser run, deployment, commit, push, merge or GitHub mutation.

Sibling packages: [planning](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-01-planning/docs/scrum/SPRINT_4_PLAN.md), [impediments and response bounds](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-02-impediments/docs/scrum/SPRINT_4_MID_SPRINT.md), [private evaluations](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-04-peer-evaluations/docs/scrum/FINAL_PEER_EVALUATIONS.md), [final review](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-05-project-review/docs/scrum/FINAL_PROJECT_REVIEW.md).

## Current split PR handoff — December 10, 2026

The project owner requested smaller Scrum PRs in place of the six active bundles. This supersedes the previous one-PR-per-task packaging instruction. Existing task activity confirmation, original evidence, dates, owners, metric snapshots and private-data boundaries remain as recorded above.

Current review units associated with this record:

- [#260](https://github.com/leequor/Lucky-Patcher-/pull/260) — record owner-confirmed activity completion; supporting artifact.
- [#274](https://github.com/leequor/Lucky-Patcher-/pull/274) — S4-SM-03 release checklist and demo script diagram; supporting artifact.
- [#289](https://github.com/leequor/Lucky-Patcher-/pull/289) — S4-SM-03 release checklist and demo script and acceptance; final acceptance, closes #184 after its dependencies merge.

**Issue workflow:** [#289](https://github.com/leequor/Lucky-Patcher-/pull/289) is the final closing PR for #184. Merge all supporting PRs listed there before merging it. Teammate approval and merge are still required by the [Definition of Done](../working-agreement.md#2-definition-of-done-dod); until then the issues remain in review. The [full map](README.md) is the current routing authority.
