# Sprint 3 Bug Reports and Fix Verification (S3-TST-06)

**Plan ID:** S3-TST-06  
**Scope:** Functional verification of Sprint 3 modules and defect resolution checks  

---

| Verification Area | Test ID | Scenario / Description | Test Steps | Expected Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Department & Job Modules** | **S3-VER-01** | Verify Department and Job CRUD, validation, and duplicate code handling | 1. Execute Department and Job list, search, filter, add, and edit flows.<br>2. Test missing field validation and duplicate code checks. | All Department and Job module flows execute cleanly with proper validation and zero defects. | [x] Pass<br>[&nbsp;] Fail |
| **Employee Module** | **S3-VER-02** | Verify Employee CRUD, department/job linking, and duplicate checks | 1. Execute Employee list, search, filter, add, and edit flows.<br>2. Test missing required fields and duplicate code/email validation. | All Employee module flows execute cleanly and reflect assigned departments and jobs accurately. | [x] Pass<br>[&nbsp;] Fail |
| **Job History** | **S3-VER-03** | Verify Job History effective date overlap rules and salary validation | 1. Add, edit, and delete job history entries with valid salaries and dates.<br>2. Attempt to submit duplicate/overlapping effective dates or invalid salary values. | Job history timeline updates cleanly and rejects overlapping effective dates or invalid salaries. | [x] Pass<br>[&nbsp;] Fail |
| **Salary Visibility & HR Permissions** | **S3-VER-04** | Verify salary visibility masking and per-right HR UI/server enforcement | 1. Toggle Salary Visibility and Department/Job/Employee/Job History rights ON and OFF.<br>2. Check UI controls and attempt direct URL/API access without rights. | Salary visibility and HR action controls match assigned rights, and unauthorized direct URL/API requests are rejected. | [x] Pass<br>[&nbsp;] Fail |
| **Sprints 1–2 Regression** | **S3-VER-05** | Verify Sprint 1 and Sprint 2 core flows remain intact after Sprint 3 deployment | 1. Re-run Sprint 1 auth/session/user rights flows and Sprint 2 Customer, Product, Price History, soft delete/restore, and permission checks. | All Sprint 1 and Sprint 2 features continue functioning without regressions. | [x] Pass<br>[&nbsp;] Fail |
