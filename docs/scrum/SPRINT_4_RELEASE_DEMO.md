# Sprint 4 release checklist and demo script

**Status: HOLD — do not release or claim end-to-end readiness.**

**Evidence cutoff:** 2026-12-05, 04:01 UTC GitHub snapshot

**Tracking issue:** [#184 — S4-SM-03](https://github.com/leequor/Lucky-Patcher-/issues/184) (open)

![Sprint 4 workstreams and release gates](visuals/sprint-4-release-gates.svg)

One developer issue (#157) is closed via merged PR #209; 29 Sprint 4 issues are open. Existing review notes report 65 local tests and a passing build for the sales-list work, but no live Supabase migration or browser screenshot. The rest of the feature, database, integration/regression, UI and approval evidence below remains pending. This document is a proposed, **unrehearsed** script—not a release decision, rehearsal record or sign-off.

## Mandatory release gates

| Gate | Required evidence and issue links | State at cutoff |
|---|---|---|
| 0 · Agreed scope and candidate | Team confirms S4 dates, goal and scope; board iteration/milestone is reconciled; exact candidate commit and authorized release approver are named. | **HOLD:** all 30 issues are grouped in milestone #3, but S4 calendar, agreed scope, candidate and release approver remain unconfirmed. |
| 1 · Features and authorization | Merged, independently reviewed PRs for #158–164. Test price on sale date, totals, payment/balance, all seven reports/filters/per-report rights/PDF, sale soft-delete/restore and rights, audit view restricted to superadmin. Include denied-access checks. | **HOLD:** #158–164 open. #157 merged, but does not establish the dependent end-to-end flow. |
| 2 · Database and recovery | Record #165–170 query/delete checks, clean migration rebuild, documented backup and verified restore in an isolated environment. Record migration IDs, outputs and environment; omit secrets and customer data. | **HOLD:** #165–170 open; no live migration or rebuild evidence recorded. Never write to shared DB without explicit approval. |
| 3 · QA and regression | #171–176: repeatable cases/results for sales and price-as-of-date, payment/balance, all seven reports/filters/rights/print/PDF, full registration→approval→rights→login→sell→pay→reports E2E, full regression, final report. Include exact commit, test environment and outcomes. | **HOLD:** #171–176 open; no Sprint 4 E2E/regression/final sign-off evidenced. Existing local checks are not substitutes. |
| 4 · UI and operator experience | #177–181 design handoff and final review; inspect implemented screens in browser and capture approved, sanitized evidence; check empty/error/denied states. | **HOLD:** #177–181 open; no Sprint 4 browser screenshot/final UI sign-off recorded. |
| 5 · Authorization and rollback | Before acting, record deployment target, migration order, approver, operator, tested backup/restore or rollback steps, recovery owner, stop/rollback criteria and explicit approval. | **HOLD:** named approver and executed recovery/rollback evidence absent. DBA is the proposed restore-procedure owner; release approver is **TBD by the project**. |

### Candidate / approval record — pending

| Candidate commit | Environment | Tester sign-off | DB/recovery evidence | UI review | Approver and decision source | Decision and time |
|---|---|---|---|---|---|---|
| TBD | TBD | Pending | Pending | Pending | TBD | **HOLD** |

This checklist does not authorize a paid deployment, production action, or shared-database write.

## Proposed demo (about six minutes; rehearse only after gates 0–4)

Names/sequence are proposals. Confirm volunteers with the team; role assignment is not consent to present.

| Time | Proposed presenter | Demo action | Evidence to link |
|---|---|---|---|
| 0:00–0:30 | Scrum Master | State the agreed goal, commit, environment and decision. If status is HOLD, call this a test demo—not a release. | Agreed scope and gate record. |
| 0:30–1:30 | Developer | Open Sales, search, create a sale; show generated transaction number and customer/salesperson selection. | #157/#209; linked test or sanitized capture. |
| 1:30–2:30 | Developer | Add/edit/remove line items; show effective price on the sale date and correct total. | #158/#165; case result. |
| 2:30–3:30 | Developer | Record a **test-only** payment; compare the transaction and customer balances before/after, including a remaining balance. | #159/#162/#166; isolated demo data. |
| 3:30–4:30 | Developer | Run an authorized date/Top-N report, print/save as PDF, then show role-based denial. | #160–161/#167/#173; sanitized output. |
| 4:30–5:30 | Developer | Demonstrate sale delete/restore and denied rights; show audit viewer as superadmin. Use only isolated demo data. | #163–164/#168–169; test output. |
| 5:30–6:00 | Tester / Scrum Master | Summarize E2E/regression, defects and limitations; state GO/HOLD from the completed gate record. | #174–176; approved decision record. |

### Rehearsal and fallback — not yet performed

- [ ] Required gates reviewed; approved test environment and synthetic/approved sanitized data ready.
- [ ] Confirm actual presenter volunteers, screens/transition, browser, display and role accounts. Do not put credentials in this repository.
- [ ] Rehearse each step; this document currently has **no rehearsal record**: `date ____ · commit ____ · environment ____ · presenters ____ · failures/decision ____ · evidence link ____`.
- [ ] If a live step fails, stop safely, state the failure plainly, and use a pre-captured sanitized artifact only with its commit/environment/date and test status clearly labeled. Never present a mock as a live result or approved test.
- [ ] If screen sharing/data is unavailable, present the linked test logs/docs instead. Do not expose secrets, real payment data, personal records or private evaluations.

See the [planned role handoffs](SPRINT_4_PLAN.md) and the [provisional final review](FINAL_PROJECT_REVIEW.md). A demo does not replace release approval or QA sign-off.
