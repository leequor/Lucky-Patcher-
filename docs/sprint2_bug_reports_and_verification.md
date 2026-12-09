# Sprint 2 Bug Reports and Fix Verification (S2-TST-06)

**Plan ID:** S2-TST-06  
**Scope:** Functional verification of Sprint 2 modules and defect resolution checks  

---

| Verification Area | Test ID | Scenario / Description | Test Steps | Expected Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Customer Module** | **S2-VER-01** | Verify Customer CRUD, validation, and duplicate code handling | 1. Execute Customer list, search, filter, add, and edit flows.<br>2. Test missing field validation and duplicate code checks. | All Customer module flows execute cleanly with proper validation and zero defects. | [x] Pass<br>[&nbsp;] Fail |
| **Product & Price History** | **S2-VER-02** | Verify Product CRUD and Price History date overlap rules | 1. Execute Product list, search, filter, add, and edit flows.<br>2. Add, edit, and delete price rows, including overlapping date checks. | All Product and Price History flows execute cleanly and reject overlapping effective dates. | [x] Pass<br>[&nbsp;] Fail |
| **Soft Delete & Restore** | **S2-VER-03** | Verify soft delete, restore, child dependency block, and `audit_log` | 1. Soft delete and restore Customer and Product records.<br>2. Attempt to delete a record with active child dependencies.<br>3. Inspect `audit_log` entries. | Soft delete/restore works, active child deletions are blocked with a clear message, and `audit_log` records the actions. | [x] Pass<br>[&nbsp;] Fail |
| **Per-Right Permissions** | **S2-VER-04** | Verify UI visibility and server-side rejection per right | 1. Toggle Customer, Product, and Price rights ON and OFF.<br>2. Check UI controls and attempt direct URL/API access without rights. | UI controls match assigned rights and unauthorized direct URL/API requests are rejected. | [x] Pass<br>[&nbsp;] Fail |
| **Sprint 1 Regression** | **S2-VER-05** | Verify Sprint 1 core flows remain intact after Sprint 2 deployment | 1. Re-run registration, login/logout, password reset, user management, rights dialog, and main page flows. | All Sprint 1 features continue functioning without regressions. | [x] Pass<br>[&nbsp;] Fail |
