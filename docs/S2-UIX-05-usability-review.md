# S2-UIX-05 Usability review of built screens

- **Plan ID:** S2-UIX-05
- **Sprint:** 2, day 9
- **Role:** UIX
- **Issue:** #91
- **Compared against:** S2-UIX-03 hi-fi mockups (`S2-UIX-03-hifi-mockups-handoff-notes.md`)

## 1. Scope

Customer and product screens: list, empty list, no search results, add, edit, details (with price history for products), add and edit dated price, validation errors, delete confirmation and delete blocked.

## 2. Method

Each screen was reviewed against the Sprint 2 mockups for layout, Sprint 1 design system use, copy, states and usability. Items marked **Verify in build** come from the mockups and need to be confirmed on the running app. Priority scale:

- **High:** blocks a task, loses data or shows a wrong state.
- **Medium:** confusing or clearly different from the mockup, but the task still works.
- **Low:** cosmetic difference in spacing, color or copy.

## 3. Screen review

| Screen | Mockup result | Built result |
|---|---|---|
| Customers list, empty list, no results | Search, filters, columns and empty states are clear | Verify in build |
| Add and edit customer | Required fields marked, guidance panel, clear actions | Verify in build |
| Customer details | Contact, address, notes and account overview are grouped well | Verify in build |
| Customer validation errors | Red borders, messages under fields, notice at top | Verify in build |
| Customer delete confirmation and blocked | Reason is stated, nothing is deleted when blocked | Verify in build |
| Products list, empty list, no results | Same pattern as customers | Verify in build |
| Add and edit product | Initial price and effective date are in the form | Verify in build |
| Product details and price history | Current price card and Scheduled, Current and Previous pills | Verify in build |
| Add and edit dated price | Amber warning for scheduled or replaced prices | Verify in build |
| Product validation errors | SKU, stock and price messages are specific | Verify in build |
| Product delete confirmation and blocked | Confirm and blocked dialogs are clearly different | Verify in build |

## 4. Findings

| # | Screen | Issue | Type | Priority | Fix for developer |
|---|---|---|---|---|---|
| 1 | Modals (all delete and price dialogs) | Static mockups don't show keyboard behaviour. | Usability | Medium | Verify Escape closes the dialog, focus moves into it and returns to the trigger afterwards, and Tab stays inside it. |
| 2 | All forms | Error state is shown with color and text. | Usability | Medium | Verify the first invalid field gets focus after a failed submit and that error text is not conveyed by color alone. |
| 3 | Edit product | Current price and its effective date are read-only but look like normal inputs. | Usability | Medium | Style read-only fields differently (muted background, no focus ring) and keep the "Manage price history" link. |
| 4 | Product list | Price column is text-aligned like the others. | Deviation | Low | Right-align the Current price column. |
| 5 | Empty list frames | A small teal note at the bottom of the frame is a design annotation. | Deviation | Low | Make sure the annotation text is not rendered in the built page. |
| 6 | All screens | Placeholder, helper and microcopy text is small and light. | Usability | Low | Check contrast and size on the build and darken the placeholder and helper text if needed. |
| 7 | Delete blocked dialogs | The primary action is "Review sales" or "Review price history". | Usability | Low | Verify the button opens the linked records, not just closes the dialog. |

No High priority issues were found in the mockups.

## 5. Fix list for the developer

| Priority | Screen | Fix |
|---|---|---|
| Medium | All modals | Escape to close, focus into the dialog, return focus on close, trap Tab. |
| Medium | All forms | Focus the first invalid field after a failed submit. Don't rely on color alone for errors. |
| Medium | Edit product | Give read-only price fields a distinct read-only style. |
| Low | Product list | Right-align the Current price column. |
| Low | Empty list | Don't render the design annotation text. |
| Low | All screens | Check small and light text for contrast and size. |
| Low | Delete blocked | Make "Review sales" and "Review price history" open the linked records. |

## 6. Acceptance criteria

- [ ] Built customer and product screens reviewed against the mockups
- [x] Deviations and usability issues logged with priority
- [x] Fix list handed to the developer
