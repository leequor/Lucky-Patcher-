# Hope ERP interface refresh

The user asked for a livelier, distinctive interface with less clutter, while keeping the supplied ZIP accurate. The coordinator chose an airy editorial treatment within the existing Next.js/React/Tailwind application; the user requested swarm execution. The authoritative reference and its historical findings remain in [the acceptance map](acceptance-map.md).

![Information hierarchy for the refreshed desktop and phone layouts](interface-refresh.svg)

The alternatives were a surface-only recolor, a new application framework, or a focused redesign of the existing components. The focused redesign improves hierarchy and information density while preserving the already verified routes, authorization, source data and financial calculations. It introduces no application dependency.

The direction is `editorial-greeting`, seed `78008777`, dealt for a team workspace. Its signature is Hope's connected business flow: one summary of active records, followed by Business, People and Administration task groups. Sage surfaces and self-hosted Instrument typography give the product a consistent identity. Display type belongs to the overview and public/auth introduction; operational pages retain clear noun headings and readable tables.

- Overview answers “Where should I begin?” with live summary values and available workspaces. Account details are a disclosure instead of a competing rail.
- Record pages answer “Which customer/product/person/sale do I need?” with identity first, aligned amounts, grouped filters and one obvious primary action. Secondary metadata remains accessible through labelled disclosures. Deleted-row shading, ordinary-user privacy and restore rights remain intact.
- Reports answer “Which report and period?” through the existing authorized selector, grouped filters and complete Print/PDF export. Every report retains its own data/permission contract.
- On phones the sidebar folds, controls remain touchable and tables scroll within their own frame. Details stay reachable; no reference field is silently dropped.

The two initial reference differences are included: new/edited customer address and payment terms are required by the shared validator and form; sales search applies as typed and resets pagination. A separate additive database migration enforces those required fields without rewriting imported facts. It also restores search-scoped elevated status counts, elevated payment stamps and edits that retain an existing imported history action. Salesperson numbers remain visible in the sale details and selector.

Feedback uses short color transitions with reduced-motion support. There are no invented growth figures, decorative charts, fake notifications, speculative features, generated images or added sound. [Font sources and licenses](../../public/fonts/README.md) are committed with the assets.

The refreshed candidate passed the complete local browser fixture run: **78 checks, zero failures**, including real component keyboard/dialog flows, recovery/setup forms, overpayment feedback and unchanged lost-response payment replay after refresh/reload. Auth and API responses were intercepted synthetic fixtures; this is not hosted workflow proof.

All seven reports in both themes produced **14 PDFs / 148 pages / 2,240 record keys**, with every key exactly once, complete filter/employee context, repeated headings, hidden controls, landscape pages and text inside print margins. The coordinator inspected the raster contact sheet. The production Node suite passed **251 tests, zero failures and five explicit infrastructure skips** (256 total); dedicated database/browser receipts remain separate. A later final build and targeted scrolling checks cover the CSS overflow correction, stronger breadcrumb separator contrast and explicitly named keyboard-focusable sales scroll regions.

The integrated build `nXw9IeVLn1IGcOUTlPCBZ` passed another complete 78-check fixture run and all 14 report exports. All six rollback domain fixtures passed against 41 migrations, with reference import/replay and the full rights matrix. These are local results; [release evidence](release-evidence.md) retains the separately dated hosted checks and remaining account/human gates. Final targeted rebuild checks and deployment details are appended when observed.

The password-setup follow-up retains the same design: pending links offer an
explicit retry, and approved accounts with failed mail keep an amber warning
after refresh. Build `eHIC8QEuBRrplKZFr7-om` passed 12 focused browser scenarios
at 1440/390 in both themes. All 42 migrations and seven domain fixtures passed;
the reviewed database releases are hosted at 54 ledger entries. Normal email
delivery still requires a verified SMTP sender.

Production deployment `dpl_9Qbnsg4HSmTrbJCFRDSCiyXkRRSx` serves commit
`5d6dcc4f49fc6a311dbc26cd620acb41839f7ced`. The hosted demo run passed 98
browser checks across Superadmin, Admin and User. Its original offline PDF
verification failure is preserved separately: corrected expected-header
metadata and fresh offline checks verify all 15 unchanged report PDFs, 49 pages,
including complete history tuples and User salary redaction. The coordinator
also reviewed masked screen and print geometry. [Current release evidence](release-evidence.md)
links the actual receipts, including the completed 47-operation marked unpaid
workflow and final preservation of all original rows and owner/Auth state. It
states the remaining mail, isolated paid HTTP and human acceptance boundaries.
