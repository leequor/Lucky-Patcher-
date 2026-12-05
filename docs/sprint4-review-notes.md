# Sprint 4 Review Notes

## S4-DEV-01: Sales list and new sale header

- The Sales module is available from the dashboard only when `sales.view` is granted.
- The Sales list supports transaction/customer-code search, pagination, and displays transaction number, customer, salesperson, and sale date.
- New Sale requires the `sales.add` right and provides customer and salesperson dropdowns.
- The sale date is validated in the form and API.
- A database sequence and `next_sale_number()` function generate server-side `S000001`-style transaction numbers.
- Sale creation and updates are audited in `audit_log`.

### Verification

- `npm.cmd test` — 65 tests.
- `npm.cmd run build` — passed.
- No live Supabase migration or browser screenshot was captured for this review.

## Scrum Master readiness checkpoint — December 5, 2026

Sprint 4 has 1/30 issues closed in the saved checkpoint and no confirmed calendar. Release status remains **HOLD** pending technical acceptance evidence and actual team sign-off. No release, rehearsal, review meeting or peer-evaluation submission is claimed by these records.

| Task | Scrum record |
|---|---|
| #182 / S4-SM-01 — plan and board | [Sprint 4 plan](scrum/SPRINT_4_PLAN.md) |
| #183 / S4-SM-02 — checkpoint and impediments | [Readiness checkpoint](scrum/SPRINT_4_MID_SPRINT.md) |
| #184 / S4-SM-03 — release checklist and demo | [Release and demo package](scrum/SPRINT_4_RELEASE_DEMO.md) |
| #185 / S4-SM-04 — peer evaluations | [Collection package and pending receipts](scrum/FINAL_PEER_EVALUATIONS.md) |
| #186 / S4-SM-05 — final review and retrospective | [Project review preparation](scrum/FINAL_PROJECT_REVIEW.md) |

The [delivery register](scrum/README.md) links tracking and verification evidence. Peer feedback must come from the actual members through the agreed private channel; this public repository records collection status only.
