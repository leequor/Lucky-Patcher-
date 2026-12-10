# S3-UIX-04 Hi-fi mockups and handoff notes

- **Plan ID:** S3-UIX-04
- **Sprint:** 3, day 5
- **Role:** UI/UX Designer
- **Issue:** #150
- **Design file:** Hope ERP (Figma). Frame names below match the Figma page.

## 1. Mockup coverage

### Department and job screens (S3-UIX-01, day 2)

| Screen | Figma frame |
|---|---|
| Departments list | S3 · Day 2 · Departments |
| Add department | S3 · Day 2 · Add department |
| Edit department | S3 · Day 2 · Edit department |
| Jobs list | S3 · Day 2 · Jobs |
| Add job | S3 · Day 2 · Add job |
| Edit job | S3 · Day 2 · Edit job |

### Employee and profile screens (S3-UIX-02, day 3)

| Screen | Figma frame |
|---|---|
| Employees list | S3 · Day 3 · Employees |
| Add employee | S3 · Day 3 · Add employee |
| Employee profile | S3 · Day 3 · Employee profile |
| Edit employee profile | S3 · Day 3 · Edit employee profile |

### Job history (S3-UIX-03, day 4)

| Screen | Figma frame |
|---|---|
| Employee job history | S3 · Day 4 · Employee job history |
| Job timeline component | S3 · Day 4 · Job timeline components |

## 2. Design system

All frames use the Sprint 1 design system and the same app shell as the Sprint 2 customer and product screens.

- App shell: dark-green sidebar (Human Resources is the active item), top bar with breadcrumb and signed-in user with Sign out.
- Human Resources pages share a tab row: Overview, Departments, Jobs, Employees. The active tab has a mint background.
- Primary actions: teal button, one per screen (Add department, Add job, Add employee, Edit profile, Add job change).
- Guidance panels: mint panel on the right of every add and edit form.
- Status pills: green "Active". Timeline pills: Current, Past, Scheduled, Empty.
- Components to reuse: primary and secondary buttons, text input, select, date input, status pill, summary card, data table with pagination, timeline event.
- Spacing: use the Sprint 1 spacing tokens. Read exact values (page padding, card padding, field gaps, section gaps, sidebar width) in Figma Dev Mode on each frame.

## 3. Layout notes

- **List screens:** page title and description on the left, primary "Add" button top-right, tab row, three summary cards, then a directory card with search, filters, table and pagination.
- **Departments:** cards are Departments, Employees and Job titles. Filters: search by name or code, status. Columns in priority order: Department, Code, Department lead, Employees, Status, Actions (View, Edit).
- **Jobs:** cards are Job titles, Departments and Employees. Filters: search by job title or code, department, status. Columns: Job title, Code, Department, Grade, Status, Actions (View, Edit).
- **Employees:** cards are Total employees, Active employees and Departments. Filters: search by name, employee ID or email, department, status. Columns: Employee (name and ID), Department, Job title, Status, Actions (View profile, Edit). Pagination shows "Showing 1–5 of 48 employees", Previous, page "1 of 10" and Next.
- **Add and edit forms:** two-column field grid on the left, mint guidance panel on the right, required fields marked with *. Buttons sit under the fields.
- **Employee profile:** header with name, employee ID, job title, department, Active pill and "View job history". Tabs Overview and Job history. Contact details card (work email, phone, office location, employee ID) and Employment details card (department, current job, employment type, grade, joined, current role since, manager, employment status). A banner at the bottom shows the latest job change with "View full timeline".
- **Employee job history:** employee header, tabs, a "Job history" list newest first with a count of assignments, and a "Current assignment" panel with the active role, department and code, grade, employment type and effective date, plus "Add job change".

## 4. States

| State | Behaviour |
|---|---|
| Default | Neutral input border and placeholder text. |
| Read-only (Edit employee profile) | "Current department" and "Current job" are labelled "read only". |
| Active tab | Mint background on the active tab, in both the HR tab row and the profile tabs. |
| Current timeline event | Mint card, filled teal dot, teal date range ending in "Present", and a Current pill. Only one event is Current. |
| Past timeline event | White card, grey dot, closed date range, Past pill. |
| Scheduled timeline event | Future effective date with a Scheduled pill. |
| Empty timeline | Employee has no recorded assignments. |

Not yet designed for the HR screens in this sprint: empty list, no search results, validation errors, deactivate or delete confirmation, and the "Add job change" form. See section 8.

## 5. Validation rules

**Department**
- Required: department name, department code, status.
- Name and code must be unique.
- Optional: department lead, description, parent department (default "None — top level").

**Job**
- Required: job title, job code, department, job grade, status.
- Optional: reports to, responsibilities, employment type (default Full-time).
- A job is a position in the organization, not a recruitment vacancy.

**Employee**
- Required: first name, last name, work email, department, job title, employment type, start date.
- Optional: phone number, manager, office location.
- Choose the department first, then the job title from that department. The job list depends on the department.
- Work email must be a valid format.
- Start date uses DD / MM / YYYY. It creates the first event in the employee's job timeline.
- Creating an employee does not grant application access.

**Edit employee profile**
- Required: first name, last name, work email, employment type, employment status.
- Department and current job are read-only. Promotions and transfers are recorded as dated changes in Job history, never by overwriting past assignments.

**Edit department**
- Deactivating a department should require its active employees to be reassigned first.

**Job timeline**
- Newest assignment first. Only one event is marked Current.
- An event shows job title and state, an effective date or date range, department, grade and change reason.
- Past entries stay visible. Changes are recorded with an effective date and a change reason.

**Error messages:** short and specific, shown directly under the field, as in the Sprint 2 forms.

## 6. Job timeline component

- **Anatomy:** job title and state pill, effective date or date range, then department, grade and change reason on one line.
- **Variants:** State = Current, Past, Scheduled, Empty.
- **Editable text properties:** Role, Date, Detail. State is a variant.
- **Use:** the Employee job history list and the "latest job change" banner on the profile.
- Developers should build one reusable timeline event component and set its state from the assignment dates: a date range that ends in the past is Past, one with no end date is Current, and one that starts in the future is Scheduled.

## 7. Rights-based visibility

The mockups show the full-access view. These rules apply to every role.

| Element | Rule |
|---|---|
| Human Resources sidebar item and tabs | Show only to roles that can open the HR module. |
| Add department, Add job, Add employee | Show only to roles that can create records. |
| Edit, Edit profile, Add job change | Show only to roles that can edit. |
| Contact and employment details on a profile | Show only to roles allowed to view employee records. |
| Controls a role can't use | Hide them, don't show them disabled. The server must still refuse the action. |
| Role matrix | Apply the role rules already defined in the system. If a role needs a different layout, flag it to UI/UX. |

## 8. Open items for the developer

These screens and states are not in the Sprint 3 mockups. Build them with the Sprint 2 patterns until they are designed:

- Empty list and no-search-results states for Departments, Jobs and Employees (use the Sprint 2 empty and no-results pattern).
- Validation error states for the Add and Edit forms (red border, message under the field, notice at top).
- Deactivate or delete confirmation for departments and jobs.
- The "Add job change" form (effective date, new department, job, grade, change reason).

## 9. Acceptance criteria

- [x] Hi-fi mockups delivered for the department, job, employee and job history screens
- [x] Consistent with the Sprint 1 design system
- [x] Handoff notes cover layout, states, validation and rights-based visibility
