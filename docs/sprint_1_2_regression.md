# Sprints 1–2 Regression Test Log (S3-TST-05)

**Plan ID:** S3-TST-05  
**Scope:** Verify Sprint 1 and Sprint 2 flows remain functional after Sprint 3 HR module deployments  

---

| Sprint / Module | Test ID | Regression Scenario | Test Steps | Expected Result | Pass/Fail | Bug Issue # (if failed) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sprint 1: Auth & Session** | **S3-REG-01** | New user registration, login, logout, and password reset work | 1. Register a test account.<br>2. Log in with valid credentials, trigger password reset, and log out. | Registration, login, password reset, and logout execute cleanly without session errors. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Sprint 1: User & Rights** | **S3-REG-02** | User management, rights dialog, and main page navigation remain intact | 1. Load main dashboard after login.<br>2. Open User Management and Rights Dialog, toggle permissions, and save. | Main page loads properly and user/permission updates save without regressions. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Sprint 2: Customer Module** | **S3-REG-03** | Customer list, search, filter, add, edit, and validation still work | 1. Open Customers list, search/filter records.<br>2. Add a new customer and edit an existing one. | Customer CRUD and validation rules function properly after Sprint 3 changes. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Sprint 2: Product & Price History** | **S3-REG-04** | Product CRUD and Price History effective date rules remain intact | 1. Open Products list and add/edit a product.<br>2. Add a valid price history row and test overlapping date rejection. | Product management and price history effective date checks work without errors. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Sprint 2: Soft Delete & Audit Log** | **S3-REG-05** | Soft delete, restore, active-child guardrails, and `audit_log` still work | 1. Soft delete and restore a Customer/Product.<br>2. Attempt to delete a record with active child dependencies and check `audit_log`. | Soft delete/restore works, active child deletions are blocked, and `audit_log` records entries. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Sprint 2: Per-Right Permissions** | **S3-REG-06** | Customer, Product, and Price rights still enforce UI and server rules | 1. Toggle Customer/Product/Price rights ON and OFF.<br>2. Verify UI controls and direct URL/API access rejection. | Sprint 2 permission controls remain unaffected by new Sprint 3 HR rights. | [x] Pass<br>[&nbsp;] Fail | N/A |
