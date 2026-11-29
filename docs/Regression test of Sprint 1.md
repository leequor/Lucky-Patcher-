# Sprint 1 Regression Test Log (S2-TST-05)

**Plan ID:** S2-TST-05  
**Scope:** Verify Sprint 1 flows remain functional after Sprint 2 module deployments  

---

| Flow / Area | Test ID | Regression Scenario | Test Steps | Expected Result | Pass/Fail | Bug Issue # (if failed) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Register** | **S2-REG-01** | New user registration works after deployment | 1. Open the registration screen.<br>2. Enter valid registration details and submit. | Account is created cleanly and user can proceed without errors. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Login / Logout** | **S2-REG-02** | Existing user can log in and log out | 1. Log in with valid credentials.<br>2. Navigate to main view, then click Logout. | Login succeeds into the app, and logout ends the session cleanly. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Set & Reset Password** | **S2-REG-03** | Password set/reset flow functions properly | 1. Trigger password reset/set flow for a test user.<br>2. Complete the steps with a valid new password and log in. | Password updates successfully and login works with the new password. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **User Management** | **S2-REG-04** | User list, creation, or update still works | 1. Open User Management.<br>2. View existing users and perform a standard add/edit action. | User records load and update without errors. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Rights Dialog** | **S2-REG-05** | Rights/permissions dialog opens and saves changes | 1. Open the rights/permissions dialog for a user or role.<br>2. Toggle a permission and save. | Dialog renders properly and saves permission state as expected. | [x] Pass<br>[&nbsp;] Fail | N/A |
| **Main Page** | **S2-REG-06** | Main landing page loads with navigation intact | 1. Load the main page after login.<br>2. Check key widgets/links and Sprint 1 navigation. | Main page loads cleanly with no broken layout or missing navigation. | [x] Pass<br>[&nbsp;] Fail | N/A |
```[cite: 5]
