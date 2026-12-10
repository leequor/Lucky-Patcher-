# S4-UIX-05 Final UI consistency and usability pass

- **Plan ID:** S4-UIX-05
- **Sprint:** 4, day 9
- **Role:** UI/UX Designer
- **Issue:** #181
- **Compared against:** UI/UX reference for Hope ERP (README, sections 01–14)

## 1. Scope

Final pass across all Hope ERP screens: landing and dashboard, authentication, approvals and user management, customers, products and prices, human resources, sales, payments and balances, reports, print layout and audit log.

## 2. Method

Each built screen is compared with its mockup for layout, design system use, copy, states and usability. Items marked **Verify in build** still need to be confirmed on the running app. Priority scale:

- **High:** blocks a task, loses data or shows a wrong state.
- **Medium:** confusing or clearly different from the mockup, but the task still works.
- **Low:** cosmetic difference in spacing, color or copy.

## 3. Screen review

| Screen group | What to check | Built result |
|---|---|---|
| Landing and dashboard | Navigation, headings and cards match | Verify in build |
| Sign in, register, password reset | Form layout, messages and each reset state | Verify in build |
| Account approvals and user management | Superadmin and admin views show the right actions | Verify in build |
| Customers and products | Lists, forms, empty, error and delete states | Verify in build |
| Departments, jobs and employees | Filters, forms, read-only fields and job timeline | Verify in build |
| Sales | Line items, totals and disabled Save sale state | Verify in build |
| Payments and balances | Overpayment error, receipt and running balance | Verify in build |
| Reports and print layout | Filters, record count, no sidebar or buttons in print | Verify in build |
| Audit log | Superadmin only, read-only, expandable before and after values | Verify in build |

## 4. Checks and possible issues

These come from the screen descriptions and are not confirmed defects.

| # | Screen | Check | Priority | Fix if it fails |
|---|---|---|---|---|
| 1 | All dialogs | Keyboard behavior | Medium | Escape closes, focus stays inside and returns to the trigger. |
| 2 | All forms | Error handling | Medium | Focus the first invalid field and don't rely on color alone. |
| 3 | All tables | Number alignment | Low | Right-align prices, totals, balances and salaries. |
| 4 | All screens | Status labels and buttons | Low | Use the same colors, wording and button styles everywhere. |
| 5 | All screens | Small, light text | Low | Darken or enlarge text that is hard to read. |

## 5. Fix list for the developer

| Priority | Screen | Fix |
|---|---|---|
| [Priority] | [Screen] | [Add only the issues you confirm in the build] |

## 6. Acceptance criteria

- [ ] Built screens reviewed against the mockups
- [ ] Verified with a test or screenshots
- [ ] Deviations and usability issues logged with priority
- [ ] Fix list handed to the developer
- [ ] Added to the sprint review notes
