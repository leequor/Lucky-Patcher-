# S3-UIX-05 Usability review of built screens

- **Plan ID:** S3-UIX-05
- **Sprint:** 3, day 9
- **Role:** UI/UX Designer
- **Issue:** #151
- **Compared against:** S3-UIX-04 hi-fi mockups (`S3-UIX-04-hifi-mockups-handoff-notes.md`)

## 1. Scope

Department, job, employee and job history screens: Departments list, Add and Edit department, Jobs list, Add and Edit job, Employees list, Add employee, Employee profile, Edit employee profile, Employee job history and the job timeline component.

## 2. Method

Each screen was reviewed against the Sprint 3 mockups for layout, Sprint 1 design system use, copy, states and usability. Items marked **Verify in build** come from the mockups and need to be confirmed on the running app. Priority scale:

- **High:** blocks a task, loses data or shows a wrong state.
- **Medium:** confusing or clearly different from the mockup, but the task still works.
- **Low:** cosmetic difference in spacing, color or copy.

## 3. Screen review

| Screen | Mockup result | Built result |
|---|---|---|
| Departments list | Summary cards, search, status filter, clear columns and pagination | Verify in build |
| Add and edit department | Required fields marked, guidance panel | Verify in build |
| Jobs list | Search, department and status filters, grade column | Verify in build |
| Add and edit job | Required fields marked, guidance panel | Verify in build |
| Employees list | Search, filters, 5 rows per page with pagination | Verify in build |
| Add employee | Department then job title, start date, guidance panel | Verify in build |
| Employee profile | Contact and employment details, latest job change banner | Verify in build |
| Edit employee profile | Department and job are read-only | Verify in build |
| Employee job history | Newest first, Current and Past states, current assignment panel | Verify in build |
| Job timeline component | Four states and editable properties documented | Verify in build |

## 4. Findings

| # | Screen | Issue | Type | Priority | Fix for developer |
|---|---|---|---|---|---|
| 1 | Add employee | The job title list depends on the department, but the mockup doesn't show the job field before a department is chosen. | Usability | Medium | Disable the job title field until a department is selected, with a hint such as "Select a department first". Clear the job title if the department changes. |
| 2 | Edit employee profile | Read-only department and job fields look like normal inputs. | Usability | Medium | Style read-only fields differently (muted background, no focus ring) and keep the "read only" label. |
| 3 | Add and edit forms | Button order and position differ from the Sprint 2 forms. Sprint 2 puts Cancel then the primary button on the right. The HR forms put the primary button first on the left. | Deviation | Medium | Use one pattern across the app. Follow the Sprint 2 pattern unless the team agrees otherwise. |
| 4 | Employee profile and job history | Three routes lead to the same job history: the "View job history" button, the "Job history" tab and "View full timeline". | Usability | Low | Keep the tab and the banner link. Remove the duplicate button, or make sure all three open the same view. |
| 5 | Profile and job history | Dates use two formats: "01 January 2025" on the profile and "01 Jan 2025" on the timeline. | Deviation | Low | Pick one display format for dates and use it everywhere. |
| 6 | Job timeline component | Past, Scheduled and Empty examples all show "01 Jan 2025 — Present". The Empty example is not an empty state. | Deviation | Low | Show a past range on Past, a future date on Scheduled, and an empty message such as "No job assignments recorded yet" on Empty. |
| 7 | Guidance panels | A small teal tag in the panel ("S3-UIX-02 · Day 3") and the "S3-UIX-03 · Day 4" subtitle are design annotations. | Deviation | Low | Don't render the annotation text in the built pages. |
| 8 | All forms | Static mockups don't show validation errors, focus order or keyboard behaviour. | Usability | Medium | Verify required-field errors appear under the field, focus moves to the first invalid field after a failed submit, and error text is not conveyed by color alone. |
| 9 | All list screens | There are no empty or no-results states for departments, jobs or employees. | Usability | Medium | Use the Sprint 2 empty and no-results pattern (message, primary action, "Clear search and filters"). |
| 10 | All screens | Placeholder, helper and microcopy text is small and light. | Usability | Low | Check contrast and size on the build and darken placeholder and helper text if needed. |

No High priority issues were found in the mockups.

## 5. Fix list for the developer

| Priority | Screen | Fix |
|---|---|---|
| Medium | Add employee | Disable job title until a department is chosen, and reset it if the department changes. |
| Medium | Edit employee profile | Give read-only fields a distinct read-only style. |
| Medium | HR add and edit forms | Match the Sprint 2 button order and position. |
| Medium | All forms | Focus the first invalid field after a failed submit. Don't rely on color alone for errors. |
| Medium | Department, job and employee lists | Add empty and no-results states using the Sprint 2 pattern. |
| Low | Employee profile | Remove the duplicate route to job history, or make all routes open the same view. |
| Low | Profile and timeline | Use one date display format. |
| Low | Job timeline | Show correct sample content for Past, Scheduled and Empty. |
| Low | Guidance panels | Don't render design annotation text. |
| Low | All screens | Check small and light text for contrast and size. |

## 6. Acceptance criteria

- [ ] Built department, job, employee and job history screens reviewed against the mockups
- [x] Deviations and usability issues logged with priority
- [x] Fix list handed to the developer
