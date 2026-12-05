# Sprint 4 plan — sales, payments and reports

**Status:** Planning record; Sprint 4 calendar and final scope confirmation pending

**Evidence cutoff:** 2026-12-05 (snapshot captured 04:01 UTC)

**Scrum Master:** Alexander Campita (`leequor`)

![Sprint 4 workstreams and release gates](visuals/sprint-4-release-gates.svg)

> **Sprint 4 has no configured iteration window.** Project #2 records Sprint 1 starting 2026-10-19 (22 days), Sprint 2 starting 2026-11-10 (14 days, ending Nov 23), and Sprint 3 starting 2026-11-24 (14 days, ending Dec 7 inclusive). No Sprint 4 start/end is recorded. Preserve the relative Sprint-day targets below; do not convert them to dates or infer another 14-day sprint. Confirm Sprint 4 dates with the team before making a date-based schedule.

## Goal and rules

Deliver and verify the planned sales flow and line items, payments and balances, seven reports, sales soft-delete/restore, and superadmin audit-log viewer. Confirm scope and acceptance with the team; this document records existing issue descriptions and dependencies, not new product requirements or estimates.

Existing work is **not** “Done” until the repository [Definition of Done](../working-agreement.md) is satisfied: linked PR merged, independent teammate approval, documented testing, and no committed secrets. Issue-relative targets are for planning only. Leave story points and capacity estimates blank unless provided by the team.

## Role backlog and issue-relative targets

Targets repeat the Sprint 4 day labels in the issues. Dependencies are proposed handoffs; they do not revise issue deadlines. At the cutoff only #157 was closed. All 30 issues are assigned across the five roles.

### Developer — Rian Sabrido (`SabridoRian`)

- Day 3 — [#157](https://github.com/leequor/Lucky-Patcher-/issues/157): searchable sales list and New Sale with generated transaction number, customer and salesperson. **Closed** by merged PR [#209](https://github.com/leequor/Lucky-Patcher-/pull/209); downstream sales testing still required.
- Day 5 — [#158](https://github.com/leequor/Lucky-Patcher-/issues/158): create/edit/delete sale line items; use product price effective on the sale date. Depends on #157 and coordination with #165/#171.
- Day 6 — [#159](https://github.com/leequor/Lucky-Patcher-/issues/159): record payment against a transaction; coordinate with #166/#172.
- Day 6 — [#160](https://github.com/leequor/Lucky-Patcher-/issues/160): Product Master List, Active Employees, All Employees and Employee Job History reports; per-report rights and print/PDF. Depends on #167/#179.
- Day 7 — [#161](https://github.com/leequor/Lucky-Patcher-/issues/161): Top Customers, Top Products and Top Sales reports; date range, Top N, per-report rights and print/PDF. Depends on #167/#179.
- Day 7 — [#162](https://github.com/leequor/Lucky-Patcher-/issues/162): balance per transaction and customer. Depends on payment work #159 and #166.
- Day 8 — [#163](https://github.com/leequor/Lucky-Patcher-/issues/163): sale soft-delete/restore with status and stamp; enforce Sale/Sale Detail rights. Coordinate with DB deletion rules #169.
- Day 9 — [#164](https://github.com/leequor/Lucky-Patcher-/issues/164): superadmin audit-log viewer. Depends on #168; test authorized and denied roles.

### Database admin — Ivanhoe Rabaca (`eoh-navi`)

- Day 2 — [#165](https://github.com/leequor/Lucky-Patcher-/issues/165): sales-total and line-amount queries; define results for #158.
- Day 4 — [#166](https://github.com/leequor/Lucky-Patcher-/issues/166): payment balance view; coordinate with #159/#162.
- Day 5 — [#167](https://github.com/leequor/Lucky-Patcher-/issues/167): queries for the master list, active/all employees, job history and Top Customers/Products/Sales; feed #160–161/#173.
- Day 6 — [#168](https://github.com/leequor/Lucky-Patcher-/issues/168): filtered audit-log query; feed #164.
- Day 7 — [#169](https://github.com/leequor/Lucky-Patcher-/issues/169): verify delete rules for sales with details or payments; evidence before #163.
- Day 9 — [#170](https://github.com/leequor/Lucky-Patcher-/issues/170): final DB review, clean migration rebuild, backup and documentation. Use an isolated environment; no shared-database writes without approval.

### Tester — Jaymark De Guzman (`Jaymark-DG`)

- Day 5 — [#171](https://github.com/leequor/Lucky-Patcher-/issues/171): sales transaction and price-as-of-date test cases; prepare against #158/#165.
- Day 7 — [#172](https://github.com/leequor/Lucky-Patcher-/issues/172): payment and balance tests against #159/#162/#166.
- Day 8 — [#173](https://github.com/leequor/Lucky-Patcher-/issues/173): all seven report cases, date range/Top N, rights and print/PDF; coordinate with #160–161/#167.
- Day 8 — [#174](https://github.com/leequor/Lucky-Patcher-/issues/174): E2E register → approve → grant rights → login → sell → pay → reports, in an approved test environment.
- Day 9 — [#175](https://github.com/leequor/Lucky-Patcher-/issues/175): full-module regression, record exact candidate commit and outcomes.
- Day 9 — [#176](https://github.com/leequor/Lucky-Patcher-/issues/176): final test report/sign-off for evidence actually run; no assumed sign-off.

### UI/UX — Ian Kenneth Rafanan (`takt-axl`)

- Day 2 — [#177](https://github.com/leequor/Lucky-Patcher-/issues/177): sales entry/line-item wireframes; hand off before #158.
- Day 3 — [#178](https://github.com/leequor/Lucky-Patcher-/issues/178): payment and balance wireframes; hand off for #159/#162.
- Day 4 — [#179](https://github.com/leequor/Lucky-Patcher-/issues/179): seven-report and audit-viewer designs; confirm each report's filters/rights with #167.
- Day 5 — [#180](https://github.com/leequor/Lucky-Patcher-/issues/180): hi-fi mockups and handoff notes, including relevant empty/error/denied states.
- Day 9 — [#181](https://github.com/leequor/Lucky-Patcher-/issues/181): final consistency/usability pass on implemented screens; attach approved, sanitized evidence.

### Scrum Master — Alexander Campita (`leequor`)

- Day 1 — [#182](https://github.com/leequor/Lucky-Patcher-/issues/182): planning notes/board; confirm actual sprint dates, goal, scope and capacity with the team.
- Day 5 — [#183](https://github.com/leequor/Lucky-Patcher-/issues/183): mid-sprint check/impediment log. Record only a check-in actually held and blockers actually raised; see [mid-sprint evidence](SPRINT_4_MID_SPRINT.md).
- Day 8 — [#184](https://github.com/leequor/Lucky-Patcher-/issues/184): release checklist/demo; evidence and HOLD status in [SPRINT_4_RELEASE_DEMO.md](SPRINT_4_RELEASE_DEMO.md).
- Day 9 — [#185](https://github.com/leequor/Lucky-Patcher-/issues/185): final peer-evaluation collection, subject to confirmation of the private channel/rules; see [collection package](FINAL_PEER_EVALUATIONS.md).
- Day 10 — [#186](https://github.com/leequor/Lucky-Patcher-/issues/186): actual final review/retrospective/project report; use the [provisional review worksheet](FINAL_PROJECT_REVIEW.md), not invented meeting outcomes.

## Proposed dependency order and carryover

1. Confirm iteration dates, goal, scope and safe test environment; keep dates unresolved until the team confirms them.
2. Hand off sales/payment/report designs and database contracts; prepare tests before the implementation handoff.
3. Verify sales details and totals before payments/balances; finish report query/design dependencies before the report module and its tests; establish delete rules before sales delete/restore; finish audit query before its viewer.
4. Use linked PRs, independent approval and evidence-backed checks. Verify the merged candidate by exact commit.
5. Rebuild/validate in an isolated environment. Release remains HOLD while any required checklist evidence is absent.

These are **carryover proposals, not newly committed issues**:

- Sprint 2: at the configured Nov 23 boundary, 10/30 issues were closed; by the Dec 5 snapshot the current count is 21/30, **11 later closures**. Issues #84, #86, #89, #91 and Scrum Master #92–96 remain open; PRs #120–124 await peer review. Ask the team which to retain and reprioritize.
- Sprint 3: 8/30 closed on Dec 5, all eight developer issues #127–134. Sprint 3 is still configured through Dec 7 inclusive; don't treat remaining issues as complete or automatically carry them into S4.
- Sprint 4: iteration dates remain unconfigured. All 30 existing issues are grouped in the [Sprint 4 milestone](https://github.com/leequor/Lucky-Patcher-/milestone/3), without a due date. Use the existing [master board, Project #2](https://github.com/users/leequor/projects/2); its Sprint 2/3 iteration assignments and closed-card states were reconciled on December 5. The [Sprint 3 milestone](https://github.com/leequor/Lucky-Patcher-/milestone/4) uses its recorded December 7 boundary.

## Measurement limits

At cutoff all 30 Sprint 4 issues (#157–186) existed and were assigned across five roles; #157 alone was closed with merged PR #209. These are **issue-state counts**, not story-point velocity, forecast, commitment reliability or a health score. There are not three completed, comparable sprints with points; S3 is ongoing; capacity/ceremony/blocker/retro-action data is absent. No Monte Carlo forecast, velocity trend or maturity/safety score is claimed.

The saved inputs, calculations and chart are at [`data/2026-12-05-snapshot.json`](data/2026-12-05-snapshot.json), [`data/2026-12-05-throughput.json`](data/2026-12-05-throughput.json), and [`visuals/2026-12-05-sprint-progress.svg`](visuals/2026-12-05-sprint-progress.svg). Preserve the S2 boundary and S3 ongoing status when updating the evidence.
