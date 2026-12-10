# Hope ERP Interface Refresh Implementation Plan

> **For agentic workers:** Execute the disjoint component tasks through the active native swarm; the coordinator integrates and verifies the result. Steps use checkbox tracking.

**Goal:** Make Hope ERP distinctive and easier to understand while preserving the ZIP's fields, workflows, permissions and calculations.

**Architecture:** Retain the existing React components, Next.js routes, Tailwind utilities and Supabase contracts. Centralize visual decisions in `app/globals.css`, reuse existing native disclosures/dialogs and keep domain logic intact.

**Tech Stack:** Next.js 15.5.29, React 19, JavaScript, Tailwind 4; two self-hosted OFL fonts; existing Node/Playwright verification.

**Spec:** [Interface refresh](../../erp/interface-refresh.md), with its [layout visual](../../erp/interface-refresh.svg).

## Global constraints

- Preserve all source data, monetary arithmetic, dates, entity identities, grant checks and report export behavior.
- Add no application dependency, fake statistics or generated media. Keep the visual refresh independent of the separately reviewed additive reference-parity migration; preserve the original 40 migration files.
- Retain light/dark themes, keyboard access and mobile operation.
- Commit only to `feat/erp-design-20261210`; no assistant merge, approval, auto-merge or direct main commit.

## Review focus

- Long names, timestamps and audit actors must wrap or open in a labelled disclosure without widening the page.
- Ordinary users must retain active-only data and salary/audit privacy.
- Page changes and typed sales search must not allow a stale response to replace the current result.
- Empty, loading and failed requests must keep readable feedback and a useful next action.
- Print/PDF must contain all selected records, filters and employee context after the visual changes.

### Reference parity — coordinator and sales worker

- [x] Observe failures for missing customer address/terms and submit-only sales search.
- [x] Require both fields in the shared validator/form; update valid fixtures and run actual create/edit handlers with missing values.
- [x] Apply typed sales search at page one, preserving original submit/status and stale-request guards; verify the actual handlers in the Node regression.
- [x] Add database enforcement of required customer fields while preserving imported nulls on no-op/lifecycle changes; all six domain fixtures, 41 migrations, import/replay and 41-right matrix pass locally.
- [x] Retain existing imported history actions, show elevated receipt metadata and search-scoped status counts, and include salesperson numbers. Database upgrade transaction and final hosted behavior remain separately gated.

### Shared visual system — coordinator

- [x] Save licensed fonts locally and implement common sage surfaces, typography, spacing and responsive controls.
- [x] Replace the long overview directory/account rail with a live summary, three task groups and account disclosure.
- [x] Inspect desktop/tablet/mobile renders; overflow/keyboard and two contrast checks pass. Final two-role salesperson label checks pass on `7PUfQ462g46TJDdSDqkRT`.

### Domain presentation — disjoint swarm workers

- [x] Catalogue/report worker: `customer-list.js`, `product-list.js`, `price-history.js`, `report-list.js`.
- [x] People/admin worker: `employee-list.js`, `department-list.js`, `job-list.js`, `user-management.js`, `audit-log-viewer.js`.
- [x] Sales worker: `sale-list.js`; preserve details/payment retry flow.
- [x] Keep identity and key figures prominent; secondary fields accessible; targeted counts, metadata, ordinary privacy and imported-history controls pass in the built app.

### Integration, review and delivery — coordinator, QA and verifier

- [x] Parse changed JSX; run the full Node suite and a production build sequentially (251 passed, zero failed, five explicit skips; Next.js 15.5.29, 17/17 static pages).
- [x] Run local fixture browser checks and complete seven-report Print/PDF verification on build `nXw9IeVLn1IGcOUTlPCBZ`: 78/78 checks, 14 PDFs. A subsequent one-line salesperson fallback correction requires the final targeted rebuild check.
- [x] Independently review source and rendered evidence against the reference and design brief; five audited product gaps repaired and checked. Incremental preservation ordering was corrected for production collation after a witnessed guard failure.
- [x] Commit/push issue-linked source and deploy to the authorized Vercel project: `5d6dcc4f49fc6a311dbc26cd620acb41839f7ced`, READY `dpl_9Qbnsg4HSmTrbJCFRDSCiyXkRRSx`; six public/runtime checks and 16 assets verified. Both additive database releases are committed at 42 sources / 54 ledger entries.
- [x] Verify real demo-role navigation/privacy and all seven hosted reports: 98 browser checks; separately, 15 unchanged PDFs / 49 pages pass strict offline verification. Preserve the original 98-pass/one-offline-failure receipt and source-derived header correction; User history salary redaction passes.
- [x] Finish the reviewed marked workflow: all 47 production HTTP operations confirmed, ten marked rows soft-deleted, 52 actual Admin audit entries and zero active-count/money delta. Full paid HTTP proof remains separate.
- [x] Verify final preservation: one read-only query confirms 137 originals, 42 sources/54 ledger entries, 34 non-Auth fingerprints, all 14 Auth stable hashes, unchanged owner, three demos, four disabled QA identities, ten tombstones, 52 Admin audits and unchanged financial totals.
- [x] Update draft PR #302 with actual final receipts; retain draft/review-required status and no auto-merge.
- [x] Record exact evidence and remaining genuine account/human blockers; save and verify the session log. Shutdown remains gated by the original complete objective.
