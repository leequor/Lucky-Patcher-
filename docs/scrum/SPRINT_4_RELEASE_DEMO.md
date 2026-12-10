# Sprint 4 release checklist and demo script — S4-SM-03

**Status: PREPARED / UNREHEARSED. Release decision: HOLD.**

| Record | Value |
|---|---|
| Tracking issue | [#184 — Release checklist and demo script](https://github.com/leequor/Lucky-Patcher-/issues/184) |
| Task-plan due target | **Sprint 4 day 8**; no confirmed calendar date |
| Scrum owner | Alexander Campita (`leequor`); coordinates evidence and rehearsal, not technical acceptance |
| Evidence cutoff | **2026-12-10T07:13:12.437Z** |
| Repository baseline | `e0a3e1f95382bc619d897a822a0543798ee2ee7b`; not a designated release candidate |
| Review-note fragment | [S4-SM-03 review entry](review-notes/S4-SM-03.md) |

![Release evidence gates and HOLD decision](visuals/s4-sm-03-release-demo.svg)

The [saved snapshot](https://github.com/leequor/Lucky-Patcher-/blob/docs/s3-sm-04-velocity-risks/docs/scrum/data/2026-12-10-snapshot.json) records **15/30** Sprint 4 issues closed: DEV **8/8**, DBA **0/6**, QA **5/6**, UI/UX **2/5**, SM **0/5**. Open: **#165–#170, #176, #179–#186**. This replaces the obsolete December 5 count; issue closure does not prove release readiness. Sprint 4 still has no configured calendar.

## Gate register

Evidence below must describe the same exact candidate and approved environment. A pending gate is not a failed product test; it means the release decision lacks accepted evidence. Technical owners run and substantiate their own checks.

| Gate | Accountable owner | Required receipt | Current disposition |
|---|---|---|---|
| G0 — scope and candidate | Team decision maker **TBD**; `leequor` records | Agreed goal, scope, calendar, exact candidate SHA, environment, named release approver and operator | **HOLD:** calendar, agreed scope/capacity, candidate and release authority unconfirmed. |
| G1 — feature and review traceability | Rian Sabrido (`SabridoRian`), independent reviewer | Link #157–#164 to delivered PRs and review evidence; show authorization and denied-access acceptance on the candidate | **Pending acceptance review:** all eight DEV issues closed; not a fresh live verification. A merged PR alone does not establish every required approval. |
| G2 — DB integrity and recovery | Ivanhoe Rabaca (`eoh-navi`) | #165–#170 query/totals/balance/report/audit/deletion evidence; isolated migration rebuild, backup and verified restore, with environment and outputs | **HOLD:** all six DBA issues remain open; candidate-specific acceptance/recovery receipts required. |
| G3 — QA and final sign-off | Jaymark De Guzman (`Jaymark-DG`), independent reviewer | #171–#176 cases and executed results: effective-date prices, payments/balances, all seven reports, rights, print/PDF, E2E and regression; run date, candidate, environment and defects | **HOLD:** #171–#175 closed but PRs #242–#247 remain open; #176 final sign-off awaits substantiation and review. |
| G4 — final UI acceptance | Ian Kenneth Rafanan (`takt-axl`) | #177–#181 reviewed designs, handoff and implemented-screen usability results, including empty/error/denied states | **HOLD:** #177/#178 closed; #179–#181 open. #179's PR #240 is conflicting in the audit. |
| G5 — rehearsal, decision and recovery ownership | Confirmed presenters, QA, DBA, named approver; `leequor` records | Actual rehearsal result and limitations; deployment/recovery steps, stop conditions, responsible operators, explicit dated GO/HOLD for the candidate | **HOLD:** unrehearsed; approver and executed recovery/decision receipts are not recorded. |

Open [PR #247](https://github.com/leequor/Lucky-Patcher-/pull/247), head `403c9dc25f2eb24e05ab722f65cdc31630485809`, says “Approved for Final Deployment” and “PASSED / SIGNED OFF.” Its audited report has no candidate/environment, execution receipts or dated accountable sign-off. **Treat those words as an unsubstantiated QA claim, not approval.** Ask QA to supply the receipts; do not sign for QA or modify its PR. Likewise, [PR #240](https://github.com/leequor/Lucky-Patcher-/pull/240)'s owner must resolve its conflict and obtain review.

The [baseline product review notes](https://github.com/leequor/Lucky-Patcher-/blob/e0a3e1f95382bc619d897a822a0543798ee2ee7b/docs/sprint4-review-notes.md) report earlier local checks and explicitly note missing live migration/browser capture for that review. This Scrum package ran no product tests, build, SQL, browser acceptance or deployment; it does not convert those earlier claims into candidate-wide acceptance.

## Decision record — pending real authorization

| Exact candidate | Approved environment | QA receipt | DB/recovery receipt | UI receipt | Approver / decision source | Decision / time |
|---|---|---|---|---|---|---|
| Not designated | Not confirmed | Pending | Pending | Pending | Not named | **HOLD**; no approval time recorded |

Only a named authorized approver can record GO after all required gates have accepted evidence. Evidence for another commit/environment needs explicit reconciliation or rerun by its owner. The snapshot baseline is not automatically the release candidate. This checklist does not authorize deployment, database changes, issue closure or a merge.

## Proposed six-minute demo — presenter consent and rehearsal pending

These are proposed roles, not accepted invitations. All actions use approved test accounts and synthetic or approved sanitized data. Gates G0–G4 must be reviewed before the end-to-end rehearsal; any remaining limitation is stated aloud. The short demo samples reports; separate QA receipts must cover **all seven** reports and their required rights/filters/print behavior.

| Time | Proposed presenter | Demonstration | Required evidence / dependency |
|---|---|---|---|
| 0:00–0:30 | `leequor` | State agreed goal, exact commit, environment and current HOLD/GO. | G0 record; if HOLD, describe this as a test demonstration. |
| 0:30–1:15 | `SabridoRian` | Search sales and create a test sale with customer, salesperson and generated number. | #157 and associated acceptance receipt. |
| 1:15–2:00 | `SabridoRian` | Add/edit/remove a line item; show price effective on the sale date and totals. | #158/#165; test case for current/backdated price and missing-price handling. |
| 2:00–2:45 | `SabridoRian` | Record a test payment; compare transaction/customer balances and demonstrate an overpayment rejection. | #159/#162/#166/#172; isolated test data. |
| 2:45–4:00 | `SabridoRian`, QA observes | Show one master report and one ranking report, date/Top N filters, print/PDF and a denied role. | #160/#161/#167/#173; all-seven-report acceptance matrix linked separately. |
| 4:00–5:00 | `SabridoRian` | Show sale delete/restore and rights denial; audit view as superadmin and denial to another role. | #163/#164/#168/#169; candidate-specific authorization results. |
| 5:00–6:00 | `Jaymark-DG` / `leequor` | Present actual E2E/regression outcomes, open defects and limitations; read the recorded decision. | #174–#176; G2–G5 receipts. Do not claim zero defects without the supporting record. |

## Rehearsal and fallback checklist

- [ ] Team confirms exact candidate, approved test environment, presenters and role accounts. Store no credentials in the repository.
- [ ] Owner evidence for G0–G4 is reviewed and all limitations are listed before rehearsal.
- [ ] Presenters rehearse transitions, timing, seeded data, rights denials and print/PDF output.
- [ ] Record actual date/time, participants, candidate/environment, elapsed time, observed results and fixes/owners.
- [ ] Confirm DBA recovery/rollback procedure and stop criteria; attach tested evidence from its owner.
- [ ] Capture a sanitized rehearsal receipt and the authorized candidate decision, with source and timestamp.

| Actual rehearsal date / participants | Candidate / environment | Result and limitations | Follow-up owner / checkpoint |
|---|---|---|---|
| Not recorded | Not designated | **Not performed by this package** | Await presenter and evidence confirmation |

If the live test environment is unavailable, stop that segment and use an explicitly labelled walkthrough or dated sanitized recording, naming its actual commit/environment. Record the failed/unavailable segment and follow-up owner. A fallback does not satisfy live acceptance, erase a failed test or lift HOLD.

## Verification, review and next human input

Documentation verification checks the snapshot totals/open IDs, gate-to-issue traceability, local links, SVG accessibility/active-content absence, whitespace and this task's three-file scope. It proves the checklist and script are reviewable, not that they were executed. The [review fragment](review-notes/S4-SM-03.md) is prepared for later integration into sprint review notes without changing the shared file.

**Next human input:** `eoh-navi`, `Jaymark-DG` and `takt-axl` supply missing owner receipts; the team names its approver, candidate/environment and volunteer presenters; an independent teammate reviews this document. At the proposed checkpoint two working days after each owner's real acknowledgement, `leequor` surfaces unresolved gates for a recorded decision. No acknowledgement, contact date, rehearsal, signature or decision is fabricated. Keep #184 open pending actual task acceptance and the existing [DoD](../working-agreement.md); release stays **HOLD**.

Sibling packages: [planning](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-01-planning/docs/scrum/SPRINT_4_PLAN.md), [impediments and response bounds](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-02-impediments/docs/scrum/SPRINT_4_MID_SPRINT.md), [private evaluations](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-04-peer-evaluations/docs/scrum/FINAL_PEER_EVALUATIONS.md), [final review](https://github.com/leequor/Lucky-Patcher-/blob/docs/s4-sm-05-project-review/docs/scrum/FINAL_PROJECT_REVIEW.md).
