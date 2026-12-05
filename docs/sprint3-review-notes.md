# Sprint 3 Review Notes

## S3-DEV-07: Employee profile with job timeline

- Employee profiles show name, email, role, service date, and separation date in the Employees module.
- Each profile can expand its job history, ordered by effective date newest first, with job, department, action, and salary.
- Job history supports initial assignments, promotions, and transfers, with add, edit, and soft-delete actions gated by the corresponding employee history rights.
- The database enforces one active history row per employee and effective date.
- The employee profile and history schema are managed by migrations `20261202160000_add_employee_profile_fields.sql` and `20261202170000_add_employee_job_history.sql`.

### Verification

- `npm.cmd test` — passed; 59 tests.
- `npm.cmd run build` — passed.
- No live Supabase data or browser screenshot was captured for this review.

## S3-DEV-08: Restrict job history and salary visibility

- The employee timeline UI is rendered only when the user has `employees.history.view`.
- The history API checks that right before returning job rows, including salary.
- Row Level Security on `employee_job_history` uses the same view right for SELECT access.
- Add, edit, and delete endpoints continue to enforce their individual action rights and now return only a success indicator; they do not return salary or other history data.

### Verification

- `npm.cmd test` — passed; 59 tests.
- `npm.cmd run build` — passed.
- No live Supabase RLS query or browser screenshot was captured for this review.

## Scrum Master checkpoint — December 5, 2026

Sprint 3 has 8/30 issues closed in the saved checkpoint. Its configured iteration runs November 24–December 7. These are preparation and recovery records; actual planning/review/retrospective attendance and decisions remain pending evidence.

| Task | Scrum record |
|---|---|
| #152 / S3-SM-01 — plan and board | [Sprint 3 plan](scrum/SPRINT_3_PLAN.md) |
| #153 / S3-SM-02 — reprioritize carryover | [Carryover register](scrum/SPRINT_3_CARRYOVER.md) |
| #154 / S3-SM-03 — checkpoint and impediments | [Sprint 3 checkpoint](scrum/SPRINT_3_MID_SPRINT.md) |
| #155 / S3-SM-04 — throughput and Sprint 4 risks | [Throughput and risk register](scrum/SPRINT_3_VELOCITY_RISKS.md) |
| #156 / S3-SM-05 — review and retrospective | [Review preparation](scrum/SPRINT_3_REVIEW_RETRO.md) |

The [delivery register](scrum/README.md) links all Scrum work and reproducible issue-count evidence. The December 5 baseline unit run passed 65/65 on `d613ea1`; it does not establish live database or end-to-end acceptance.
