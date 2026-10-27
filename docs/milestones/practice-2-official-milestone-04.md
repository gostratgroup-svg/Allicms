# AlliDesk Practice 2.0 - Official Milestone 4

## Milestone Identity

- **Name:** Official Milestone 4 - Finance & Overview UX
- **Start date:** 2026-10-22 (Africa/Johannesburg)
- **Repository:** `/Users/gerhardolivier/Go Difference Coding /Allidesk`
- **Branch:** `practice-2-frontend`
- **Baseline commit:** `386a23fc19b3536d06436ae33d5e87172d4007d0`
- **Baseline tree:** `68f3c48b7251101a8d55477d3e5c366d415be062`
- **Remote branch:** `origin/practice-2-frontend` at the same baseline commit
- **Published release:** `386a23fc19b3536d06436ae33d5e87172d4007d0`
- **Live development website:** `https://allidesk.co.za`

## Baseline Working Tree

At milestone start:

- Modified tracked files: none.
- Staged files: none.
- Untracked files: `supabase/.branches/_current_branch` only.
- The untracked Supabase CLI branch marker predates Milestone 4 and is excluded from milestone application work, commits and deployments.
- No existing work was discarded, stashed, reset or overwritten.

### Inherited Content Fingerprint

| File | SHA-256 |
| --- | --- |
| `supabase/.branches/_current_branch` | `0d6e4079e36703ebd37c00722f5891d28b0e2811dc114b129215123adcce3605` |

### Baseline Source Fingerprints

| File | SHA-256 |
| --- | --- |
| `src/pages/Finance.tsx` | `5b4279192d613f991fcaa4810946eeb9a6548cc192470f3bad6726f7a6ba9604` |
| `src/pages/Overview.tsx` | `a752638dbfd199d05719c15d18366709dcdfd7be07f493cd702fd61792bbae57` |
| `src/routes/appRoutes.tsx` | `bcbe395cdf55f0cbd4cf12604cf00aab31e87951d73eb92a8f9a03a9ad90a42f` |
| `src/styles.css` | `76a36baab6020c7e38bb66f366f36057d15cf1488661c14b576b8fc7c174451f` |
| `src/lib/database.types.ts` | `96c80b9dc5fb9dd48056a2d4e2efcfd93ef1d59328b39e49e5a240a8695372a0` |
| `src/lib/financePdf.ts` | `6d3cf0fa7718a4aec1dfd13db0f54a4b9fc6104dfe277bb03be16dcbb84c8dd7` |
| `src/lib/storageDocuments.ts` | `854f4df3a533a565af3a2981486f553d5f420c831c600053dc84b59eca9b2f67` |

## Environment Baseline

### Supabase

- Approved project: `allidesk-dev`
- Project reference: `wdhfhdpcrcuyxqjehiyy`
- Local migration head: `202607180012`
- Remote migration head: `202607180012`
- Local and remote migration histories match completely.
- Pending migrations at milestone start: none.
- No schema, RLS or data changes were made while starting this milestone.

### Published Development Release

- Published commit: `386a23fc19b3536d06436ae33d5e87172d4007d0`
- Vercel project: `gosgroup/allicms`
- Domain: `https://allidesk.co.za`
- Supabase target: `allidesk-dev` (`wdhfhdpcrcuyxqjehiyy`)
- Release classification: controlled development/testing release using fictional data only.

## Existing Finance Navigation

The authenticated Practice sidebar links to `/finance`. Finance is permission-gated through the existing `finance` access area and distinguishes view access from `tenant.finance.manage` operations. The current workspace contains four tabs:

1. **Invoices** - completed-session billing queue, invoice search/filtering, invoice review, draft editing, confirmation, issuing and invoice PDF actions.
2. **Payments** - manual payment capture, partial or multi-invoice allocation, allocation history, reversal and receipt PDF actions.
3. **Accounts** - patient/responsible-party account balances, account credits and generated statement PDFs.
4. **Receipts** - receipt readiness, receipt detail and receipt PDF actions.

Practice-level Services & Pricing, bank accounts, billing defaults, billing cycle and finance-flag settings remain under `/practice/billing`.

## Existing Finance Functionality

### Implemented and live-connected

- Tenant-scoped completed-session billing queue backed by completed Sessions, delivered `session_procedures` and draft-request workflow evidence.
- Protected draft creation through `create_draft_invoice_from_session(...)`.
- Draft recipient, issuer, due-date, terms and invoice-note review.
- Draft invoice-line editing, ICD-10 visibility and recalculated totals.
- Protected invoice confirmation and separate protected invoice issuing.
- Outstanding debt starts from issued/payable invoice states, not draft creation.
- Confirmed and issued snapshot immutability is enforced by the existing Finance Engine.
- Invoice search and filters for status, date range, therapist, location and reconciliation state.
- Manual payment recording through `record_payment(...)`.
- Partial, full and multi-invoice allocation through `allocate_payment(...)`.
- Unallocated payment balances and account credits.
- Payment reversal through `reverse_payment(...)`, including reversal reason and audit history.
- Invoice, receipt and current-account statement PDF generation using live financial snapshots.
- Generated-document upload to tenant-scoped Storage and authorised signed-URL viewing.
- Finance, workflow, status and Patient History evidence views.
- Session-to-invoice links and invoice-to-source-session navigation.
- Role-based view/manage behavior and tenant-scoped queries.

### Confirmed gaps or incomplete actions

1. Consolidated monthly invoicing is not implemented as an invoice workflow. Current statement generation creates a point-in-time PDF from account invoices; it does not create an immutable monthly statement record or monthly consolidated invoice.
2. Monthly statement scheduling configured for the 27th does not yet generate statement records automatically. Custom/manual statement creation is only represented by on-demand PDF generation.
3. Proof-of-payment attachment upload is not present in the current Finance payment form, despite the general secure Storage foundation.
4. Invoice, receipt and statement PDFs remain dependent on explicit user generation. Transactional delivery is not implemented and the UI must not claim documents were emailed.
5. Browser acceptance of all PDF variants, including multipage layout and download behavior, remains incomplete.
6. Finance is functionally broad but visually dense. The current two-column workspace exposes implementation and audit detail that may be excessive for the first solo-practitioner workflow.
7. The completed-session queue title is inaccurate when an active draft already exists because those sessions remain in the same queue with an Open invoice action.
8. There is no concise practitioner-level summary of amounts awaiting issue, outstanding, overdue, recently paid and unallocated.
9. Account statements are generated from current account state and stored as documents, but statement lifecycle, period locking and historical statement records are not established.
10. Patient-facing invoice, receipt and statement availability remains dependent on the existing Patient Link projections and is not fully accepted in the browser.

## Existing Overview Structure

`/overview` currently renders `OverviewPage`, which is a static `SectionHubPage`. It contains six placeholder sections:

- Today's Bookings
- Draft Invoices Awaiting Confirmation
- Outstanding Payments
- Patient Intake Outstanding
- Recent Patient History
- Tasks / Follow-ups

The page performs no Supabase queries, calculates no live counts and provides no contextual navigation. Its visible copy explicitly identifies it as a future/static command centre. Overview therefore does not yet meet the approved operational notice-centre objective.

## Overview Integration Opportunities

Existing contracts already provide most of the required source data without a new backend architecture:

- Today's and upcoming work: `bookings`, linked `sessions`, patients, therapists and locations.
- Outstanding Process Notes: elapsed eligible Sessions plus `clinical_notes` and persisted Process Note skip dispositions.
- Sessions awaiting billing: completed billable Sessions, delivered procedures and invoice relationships.
- Draft invoices requiring attention: tenant invoices in draft, review-required or ready-to-confirm states.
- Outstanding and overdue payments: issued/payable invoices using authoritative `balance_due`, `due_date` and payment status.
- Direct actions: existing Calendar Session side panel, Patient File route and Finance invoice/payment query parameters.

No Overview implementation is approved yet. The Product Owner will review the current page before its redesign.

## M4-001 Review - Patient-Centred Finance & Flexible Billing

### Existing capabilities that can be reused

- Individual Session invoicing already uses delivered Session procedures and the protected draft, confirmation and issue lifecycle.
- Finance already distinguishes draft/confirmed records from issued receivables and supports immutable confirmed/issued snapshots.
- Patient, responsible-party, therapist, location and Session context are already available to the Finance page.
- Manual payments are account-oriented and can be allocated partially or across multiple payable invoices.
- Unallocated payment balances already create account credits, and payment reversal preserves allocation and audit evidence.
- Current invoice, receipt and statement PDFs already use tenant-scoped generated-document Storage and signed URLs.
- Invoice, payment, allocation, receipt, workflow and Patient History records can form a patient financial timeline.
- Existing `tenant.finance.view` and `tenant.finance.manage` permissions support the solo-practitioner Admin without broadening the Therapist role.

### Confirmed gaps

1. **Safe consolidated invoicing:** An invoice currently has one nullable `session_id`; invoice lines can point to Session procedures, but no authoritative active cross-invoice claim prevents one Session procedure from being included in two different invoices. Frontend-only grouping would create a duplicate-billing risk.
2. **Grouped draft operation:** Only `create_draft_invoice_from_session(uuid)` exists. There is no protected operation that locks and validates multiple completed Sessions for one patient/account before creating one draft.
3. **Patient-centred presentation:** The existing screen is invoice-first and exposes dense accounting, snapshot and audit detail by default.
4. **Account summary correctness:** The current Account summary totals `balance_due` across all invoice states, including drafts. Drafts must not be represented as receivables.
5. **Current statement correctness:** Current statement generation excludes draft/review records but currently includes confirmed-yet-unissued invoices. It also reports invoice-paid totals but does not show unallocated account credits as part of the account position.
6. **Statement lifecycle:** Generated statements are current document snapshots only. There is no immutable issued-statement record, period locking or automatic monthly generation, which remains future work.
7. **Proof of payment:** The payment UI does not currently attach proof-of-payment documents.
8. **Delivery:** Financial document email delivery is not connected and must not be implied by the redesigned actions.

### Proposed Finance page structure

The first screen should follow the Session Workspace pattern rather than an accounting console:

1. **Patient selector and account state**
   - Searchable patient/account list on the left or in a compact selector.
   - Each result shows patient name, responsible party where applicable, plain-language account state and outstanding amount.
   - Default ordering prioritises accounts with work requiring attention.

2. **Patient Finance workspace**
   - Patient name and a concise account-status pill.
   - Four summary values: Sessions to bill, Invoices to review, Outstanding and Account credit.
   - One contextual primary action based on the next required step.

3. **Sessions to bill**
   - Completed, billable and not-yet-claimed Sessions with date, practitioner, procedures and total.
   - One Session can be reviewed for an individual invoice.
   - Multiple compatible Sessions can be selected for a consolidated invoice.
   - The action remains **Review invoice**, not automatic confirmation or issue.

4. **Invoices**
   - A simple chronological list with plain-language states: Draft, Ready to issue, Awaiting payment, Partially paid, Paid and Overdue.
   - Selecting an invoice opens focused detail and the appropriate next action: Confirm Invoice or Issue Invoice.
   - Snapshot, reconciliation and event detail moves into a secondary expandable area.

5. **Payments and credits**
   - Patient-account payment history, allocations and unallocated credit in one section.
   - Primary action: Record Payment.
   - Allocation and reversal details remain available contextually rather than as a top-level default tab.

6. **Current statement**
   - Generate a current statement at any account balance, including settled and credit states.
   - Include only issued receivables, payments, active credits and the resulting current balance.
   - Clearly label it as a current snapshot, not a historically issued statement.

### Proposed implementation sequence

1. Correct current receivable and statement calculations so drafts and confirmed-unissued invoices are excluded from debt, and active credits are represented accurately.
2. Build the patient-centred Finance shell using existing tenant-scoped Finance data and lifecycle actions.
3. Move advanced invoice fields, reconciliation evidence and workflow timelines behind contextual detail without removing them.
4. Prepare a separately approved forward-only migration for safe multi-Session invoice grouping.
5. Connect grouped draft creation only after the protected backend operation and regression tests are approved and deployed.
6. Perform authenticated acceptance for individual invoicing, grouped invoicing, payments, credits, statements and PDFs.

### Proposed backend extension requiring approval

The smallest production-safe consolidated-invoice extension is expected to include:

- An authoritative tenant-scoped invoice-to-Session relationship, rather than storing Session IDs only in JSON metadata.
- A protected `create_draft_invoice_from_sessions(uuid[])` operation restricted to existing authorised Finance managers.
- Row locking and validation that all Sessions are completed, billable, belong to the same tenant and patient/account, and use compatible billing context and currency.
- An active billing claim that rejects any Session or delivered procedure already attached to another non-cancelled/non-voided invoice.
- Idempotent retry behavior.
- Invoice lines copied from authoritative delivered Session procedures with their existing pricing and ICD-10 snapshots.
- Existing `confirm_invoice(...)` and `issue_invoice(...)` operations reused unchanged where possible.
- No historical invoice mutation, no automatic issuing and no new background worker.

The exact table, constraint and RPC design requires a focused migration proposal and rollback-only tests. No migration has been created or approved during this review.

## Security Boundaries To Preserve

- Tenant-scoped reads and writes enforced by existing RLS.
- `tenant.finance.view` and `tenant.finance.manage` remain distinct.
- Draft, confirmation, issue, payment allocation and reversal continue through approved operations.
- Confirmed and issued invoices and snapshots remain immutable.
- Generated financial documents remain tenant-scoped in Storage and use signed URLs.
- Overview may summarize only data the current authenticated role is authorised to access.
- No static or cached Overview state may expose stale tenant information during workspace resolution.

## Continuous Tracking Protocol

- This document is the authoritative Milestone 4 development record.
- Add a change-log entry immediately after every meaningful Finance, Overview or cross-platform implementation.
- Record UI/UX behavior, files changed, backend and migration impact, security implications, validation evidence and known limitations.
- Keep implemented behavior distinct from authenticated browser-verified behavior.
- Do not commit, push, deploy or apply production changes without explicit Product Owner approval.
- At closure, compare the repository to the recorded baseline, reconcile the complete Git diff against this log and identify any undocumented changes.
- Closure validation must include the required build, diff, relevant Finance/RLS tests, final Git status, commit state and local/remote migration state.
- The closure report must include `ALLIDESK OFFICIAL MILESTONE 4 - CHATGPT HANDOVER` with sufficient product and technical evidence for independent release review.

## Running Change Log

| Change ID | Date | Module | Requested behavior | Implemented change | Files changed | Backend impact | Validation | Outstanding limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M4-000 | 2026-10-22 | Milestone baseline; Finance; Overview | Start Official Milestone 4, capture the exact baseline, inventory Finance and review Overview without redesigning either screen. | Captured Git and source fingerprints, migration parity, published release context, Finance routes/capabilities/gaps, Overview placeholders and available live-data integration points. No application behavior changed. | `docs/milestones/practice-2-official-milestone-04.md` | None. | Git baseline inspection; SHA-256 fingerprints; linked Supabase migration comparison; static route, permission, query, RPC, Storage and UI review. | Individual Finance and Overview UX changes await Product Owner direction. Authenticated browser acceptance was not required for this baseline review. |
| M4-GOV | 2026-10-22 | Milestone governance | Maintain one authoritative, continuously updated Milestone 4 record and produce an evidence-based technical handover at closure. | Added the continuous tracking, validation, reconciliation and closure requirements to this milestone document. No application behavior changed. | `docs/milestones/practice-2-official-milestone-04.md` | None. | Documentation review and `git diff --check`. | Applies throughout the milestone; closure remains Product Owner initiated. |
| M4-001 | 2026-10-22 | Finance UX and billing architecture | Review patient-centred Finance, individual and consolidated invoicing, patient-account payments, current statements and a simplified Session Workspace-aligned structure before implementation. | Compared the requested workflows with the Finance page, schema and protected operations. Documented reusable functionality, calculation defects, the proposed patient workspace, implementation order and the narrow backend capability required for safe multi-Session drafts. No application behavior changed. | `docs/milestones/practice-2-official-milestone-04.md` | No runtime change. A future forward-only migration is required for authoritative multi-Session invoice grouping and duplicate-billing prevention. | Static review of `Finance.tsx`, Finance schema/indexes, invoice-line provenance, payment/account/credit operations, generated-document handling and permissions; `git diff --check`. | Awaiting Product Owner approval of the UX structure and implementation sequence. No migration or application code has been created. |
| M4-002 | 2026-10-22 | Finance | Remove both redundant Finance page headers and their explanatory copy. | Excluded Finance from the route-level breadcrumb/header frame and removed the duplicate page-level Finance header. Preserved Refresh as a compact control aligned to the right of the existing Finance tabs. | `src/routes/appRoutes.tsx`; `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed; authenticated local browser review confirmed both content headers are absent, the tabs begin the workspace and Refresh remains available. | Finance data, permissions and lifecycle actions are unchanged. |
| M4-003 | 2026-10-22 | Finance | Make the Finance tabs match the established Practice Setup tab design. | Reused the shared segmented-control treatment for Invoices, Payments, Accounts and Receipts, including its compact cloud background and white active state. Moved Refresh outside the tablist as a separate secondary action and added proper tab accessibility state. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed; authenticated local browser review confirmed the shared segmented appearance, active state, alignment and separate Refresh action. | Presentation only; Finance navigation state and operations are unchanged. |
| M4-004 | 2026-10-22 | Finance - Invoices | Make the Invoices tab the home for official confirmed invoices, add patient and date filtering, simplify invoice cards and show the branded invoice on selection. | Removed the completed-session draft queue and draft/review records from the official Invoice list. Added All patients, Last week, Last month and Custom date-range filters. Reduced each invoice card to patient, confirmation date/time, therapist and total. Added a live branded invoice document on the right using the immutable party, issuer, branding, banking and line snapshots. Preserved separate Issue Invoice, Record Payment and PDF actions under their existing lifecycle eligibility rules. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing invoice snapshots, lifecycle RPCs, permissions and Storage operations remain authoritative. | `npm run build` passed; `git diff --check` passed; authenticated local browser review confirmed nine official invoices, the requested card fields, filters and branded invoice rendering. | Advanced technical invoice detail remains below the branded invoice for now. Consolidated invoicing still requires the separately proposed protected backend extension. |
| M4-005 | 2026-10-22 | Finance - Invoices | Move invoice action items above the branded invoice. | Reordered the existing Issue Invoice, Record Payment, Generate Invoice PDF and View PDF action row so it appears directly above the selected invoice. No action eligibility or behavior changed. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed; authenticated local visual review confirmed the action row appears immediately above the branded invoice. | Layout only. |
| M4-006 | 2026-10-22 | Finance - Invoices | Remove all other sections from the Invoice tab page. | Reduced the selected-invoice workspace to the contextual action row and branded official invoice. Removed the technical overview, draft review, line editor, totals, status history, workflow events and patient-history verification sections from this tab presentation. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing finance records, protected lifecycle operations and permissions are unchanged. | `npm run build` passed; `git diff --check` passed; authenticated local visual review confirmed the page ends after the branded invoice footer with no residual technical sections. | The removed technical presentation remains excluded from the Invoice tab; no backend records were deleted. |
| M4-007 | 2026-10-22 | Finance - Invoices | Replace the duplicated Invoices / Official invoices heading and refine the filter and invoice-card layout to match the established Practice 2.0 design. | Replaced the framed list panel with an unframed invoice browser, retained one compact Invoices heading with a result count, added a restrained filter divider and restored clear compact card boundaries, hover state and selected state. Corrected this section's legacy undefined colour-token references so its borders and selected accent render reliably. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. Filtering, invoice selection, lifecycle actions and tenant-scoped data access are unchanged. | `npm run build` passed; `git diff --check` passed; authenticated local visual review confirmed the single heading, aligned filters, compact white cards and orange-accented selected state. | Presentation only. |
| M4-008 | 2026-10-23 | Finance - Invoices | Simplify official-invoice actions to Share Invoice and Generate PDF; remove the Update Invoice proposal; define the safe correction boundary for major invoice errors. | Share Invoice now reuses the protected, idempotent issue operation: first share publishes the invoice to Patient Link and patient history, while repeated use reports that it is already shared without duplicating history. Generate PDF retains secure generated-document Storage and now downloads the generated file automatically after upload succeeds. Record Payment and View PDF were removed from this action row. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | No schema or permission change. Existing `issue_invoice(...)`, generated-document Storage and signed metadata remain authoritative. | `npm run build` passed; `git diff --check` passed; authenticated local visual review confirmed only Share Invoice and Generate PDF are displayed. Generate PDF remains disabled until the invoice has been shared/issued. Mutating Share and PDF generation clicks were not performed during visual review. | Invoice cancellation remains intentionally absent: it belongs in Finance rather than Session and requires a protected reasoned cancel/void operation with payment-state safeguards. Weekly shared-invoice/payment-due notifications are recorded as a future notification-cycle requirement and are not implemented here. |
| M4-009 | 2026-10-23 | Finance - Invoice classification | Distinguish Session invoices from future monthly consolidated invoices on invoice cards, and define monthly billing as one official receivable rather than several separately payable Session invoices. | Added a compact `Session invoice` badge derived from the existing authoritative `source_type = session` and `session_id` relationship. Recorded the approved monthly rule without displaying a misleading Monthly invoice badge before the backend can create one safely. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No runtime backend change. Monthly consolidation still requires an approved forward-only extension providing an explicit monthly invoice classification, authoritative invoice-to-Session relationships, protected grouped draft creation and duplicate-billing prevention. | `npm run build` passed; `git diff --check` passed; the restarted local server returned HTTP 200. Final authenticated visual inspection was not completed because the controlled Chrome tab rendered blank after restart. | Current invoices can be identified as Session invoices. Monthly invoice creation is not implemented. Already issued Session invoices must not be silently absorbed into a later monthly invoice; consolidation applies to eligible, unissued Session charges through a future protected operation. |
| M4-010 | 2026-10-23 | Finance - Invoice payments | Add an invoice-level Add Payment action that shows the selected invoice balance, records full or short payments, updates the patient account and optionally stores proof of payment. | Added a focused right-side payment panel for issued/payable invoices. It locks payment allocation to the selected invoice, defaults the amount to the authoritative outstanding balance, previews the remaining short-payment balance or resulting account credit, and records through `record_payment(...)`. Optional PDF/JPG/PNG proof is uploaded privately through the existing document-intent, Storage and finalisation workflow and linked to the created payment. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema or permission change. Existing Finance RPCs recalculate invoice/payment status and balances; existing private Storage contracts link `proof_of_payment` documents to payments. The same allocation flow will apply to a future monthly invoice because payment is attached to the selected official invoice, not its constituent Sessions. | `npm run build` passed; `git diff --check` passed. Authenticated browser review confirmed Add Payment is disabled for a confirmed/unissued invoice and enabled for an issued payable invoice. Card labels rendered correctly. The panel itself and mutating payment/proof operations were not browser-tested because Chrome focus moved to another active user window before that inspection could complete. | Monthly invoice creation remains unimplemented. Payment proof upload follows payment creation; if Storage fails, the payment remains valid and the UI reports that only the proof failed, preventing duplicate payment retries. |
| M4-011 | 2026-10-23 | Finance - Payment date validation | Allow valid payments dated today or in the past while preventing future-dated payment capture. | Replaced the timezone-sensitive local-midnight-to-UTC comparison with strict calendar-component validation. Payment forms now default to the actual local date, allow any valid past date, constrain the date picker to today and return a specific error for future dates. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | No database change. The existing `record_payment(...)` operation continues to store the supplied date. | `npm run build` passed; `git diff --check` passed. Direct rule checks passed for yesterday and today, rejected an impossible date, and identified tomorrow as future. A payment was not submitted during validation. | The deployed RPC currently accepts a future date if called outside this frontend. An authoritative database-level future-date rejection would require a separately approved forward-only migration. |
| M4-012 | 2026-10-23 | Finance - Invoice payment notices | Show when an invoice is Paid, Outstanding or Late and allow the invoice list to be filtered by those payment states. | Added mutually exclusive payment notices to official invoice cards. Paid is shown when an issued invoice has no remaining balance; Late is shown when an unpaid issued invoice is overdue or past its due date; Outstanding is shown for other issued invoices with a balance. Outstanding and Late notices include the remaining balance. Added an All / Outstanding / Paid / Late filter using the same rules. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No backend change. Notices derive from authoritative invoice issue state, `balance_due`, `payment_status` and `due_date`; payment recording already refreshes these values. | `npm run build` passed; `git diff --check` passed. Direct rule checks confirmed no notice for confirmed/unissued, Outstanding for current issued debt, Late for past-due debt including a short balance, and Paid for a zero-balance paid invoice. Authenticated rendered-browser review was not performed for this increment. | Confirmed but unissued invoices intentionally receive no payment notice because they are not yet receivables. Monthly invoices will use the same rules once the protected monthly invoice workflow exists. |
| M4-013 | 2026-10-23 | Finance - Invoice payment notices | Remove the repeated monetary amount from Outstanding and Late card notices. | Simplified invoice payment badges to display only Paid, Outstanding or Late. The existing invoice amount remains visible in the card amount column. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. Payment-state derivation is unchanged. | `npm run build` passed; `git diff --check` passed. | Visual-only refinement. |
| M4-014 | 2026-10-23 | Finance - Invoice patient filter | Replace the native patient dropdown with the searchable, browseable patient-selection pattern used elsewhere in Practice 2.0. | Added an accessible patient combobox to the invoice filters. It opens on focus, searches live tenant-scoped patients by name, patient number, email or phone, supports keyboard navigation, applies the selected patient filter and provides an All patients reset. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. The existing tenant-scoped patient query and invoice filter remain authoritative. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review was not performed for this increment. |
| M4-015 | 2026-10-23 | Finance - Invoice filter layout | Give the patient filter more room, make the date field smaller and prevent the patient results menu from feeling cramped. | Rebalanced the desktop filter columns so Patient is dominant and Date/Payment remain compact. Allowed the patient results popover to expand to a comfortable width while retaining single-column, viewport-safe behavior on narrow screens. | `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review was not performed for this increment. |
| M4-016 | 2026-10-23 | Finance - Invoice layout containment | Prevent the branded invoice preview from overlapping the invoice filters and cards. | Constrained both Finance grid columns and the invoice document to their assigned width, allowed the filter columns to shrink without overflowing and retained the existing responsive behavior that stacks the invoice below the list when horizontal space is limited. | `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed. | Rendered authenticated inspection was unavailable because no browser tab was exposed to the automation surface; Product Owner visual confirmation remains required. |
| M4-017 | 2026-10-23 | Finance navigation | Remove Payments and Receipts from primary Finance navigation because payment and receipt history belongs in patient-account and invoice context. | Reduced the visible Finance tabs to Invoices and Patient Accounts. Payment capture remains available from eligible invoices, and all existing payment, allocation, reversal, receipt and generated-document records and operations remain preserved. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing Finance Engine and Storage contracts are unchanged. | `npm run build` passed; `git diff --check` passed. | Patient Accounts still needs its Product Owner-led refinement to present complete payment and receipt history contextually. The legacy Payments and Receipts renderers remain in source but are no longer exposed by primary navigation. |
| M4-018 | 2026-10-23 | Finance - Invoice payment summary | Show payment evidence immediately above the selected official invoice. | Added one compact payment line per active invoice allocation, showing Paid, payment date, the amount applied to this invoice and the uploaded proof-of-payment filename when available. Proof files open through the existing permission-controlled signed-document operation; reversed payments and allocations are excluded. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing payment allocations and private `proof_of_payment` document records remain authoritative. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser inspection and proof-file opening were not performed for this increment. |
| M4-019 | 2026-10-23 | Finance - Patient Accounts | Add a searchable patient dropdown to the left side of Patient Accounts. | Generalised the existing Finance patient combobox and added it above the account list. Selecting a patient filters both directly linked financial accounts and accounts linked through that patient's responsible party; clearing the selection returns all accounts. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing tenant-scoped patient, responsible-party and financial-account reads remain authoritative. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review was not performed for this increment. |
| M4-020 | 2026-10-23 | Finance - Patient Accounts | Reduce the Financial Accounts list to patient names only and remove balances, credits, coverage and statement actions from each list item. | Removed the Outstanding balances and credits heading and replaced technical account cards with a deduplicated, selectable patient-name list. Direct and responsible-party-linked accounts resolve to the correct patient. The right-side credit data now follows the selected patient instead of continuing to show all tenant credits. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. Account, credit and statement-generation contracts remain unchanged. | `npm run build` passed; `git diff --check` passed. | Statement actions are no longer exposed in the patient list and will need contextual placement in the detailed Patient Account view. Authenticated rendered-browser review was not performed. |
| M4-021 | 2026-10-23 | Finance - Patient Accounts | Remove the persistent full patient-name list; the left side should be the patient search dropdown only. | Corrected the M4-020 interpretation by removing the always-visible patient list and its redundant header/count. Patient names now appear only in the searchable dropdown, and the selected patient remains in the field while their account data is scoped on the right. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review was not performed. |
| M4-022 | 2026-10-23 | Finance - Patient Accounts | Clarify that Patient Accounts requires both the search dropdown and a permanent patient-name list. | Restored the alphabetised patient-name list beneath the search field. The list is height-limited and scrollable for large practices, remains visible after selection and highlights the active patient while account data on the right is scoped to that patient. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed. | Supersedes the dropdown-only presentation in M4-021. Authenticated rendered-browser review was not performed. |
| M4-023 | 2026-10-23 | Finance - Patient Accounts | Show every tenant patient in the permanent list, not only patients who already have a financial-account record. | Changed the alphabetised left-side list to use the full live tenant patient collection. Search and selection remain available; selecting a patient with no financial account produces the appropriate empty account context rather than omitting that patient from the list. | `src/pages/Finance.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. Account detail still derives only from authoritative financial-account records. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review was not performed. |
| M4-024 | 2026-10-23 | Finance - Patient Accounts | Match the Patient Accounts top section to the approved Invoices heading and filter design. | Replaced the white card wrapper with the shared unframed Finance browser presentation: Patient Accounts heading, circular patient count, uppercase Patient label, full-width searchable field and divider, followed by the permanent patient-name list. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review was not performed. |
| M4-025 | 2026-10-23 | Finance - Patient Accounts | Show the patient's parent or responsible-party name on the right side of each patient row in smaller text. | Added the preferred primary responsible party to each patient-name row, falling back to the billing contact when no primary contact exists. Patient names remain prominent on the left; responsible-party names are muted, compact and safely truncated on the right. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing tenant-scoped responsible-party records remain authoritative. | `npm run build` passed; `git diff --check` passed. | Rows without a linked responsible party intentionally show only the patient name. Authenticated rendered-browser review was not performed. |
| M4-026 | 2026-10-23 | Shared patient search UX | Remove the duplicate clear icon displayed after selecting a patient. | Suppressed the browser-native search cancellation control inside the shared patient combobox, leaving the single AlliDesk clear button visible and functional. | `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed. | Visual-only correction. |
| M4-027 | 2026-10-23 | Finance - Patient Account workspace | Build the selected patient's working account view around invoices, payments, balances and history while retaining the permanent searchable patient list. | Replaced the account-credit placeholder with a patient-scoped workspace. It shows authoritative issued-invoice outstanding and overdue totals, available account credit, invoice rows with contextual Add Payment, current statement generation/viewing and a chronological history of Sessions, invoice confirmation/issue/share, payments, paid status and generated statements. Draft and confirmed-unissued invoices remain visible for management but are excluded from receivable totals. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema or permission change. Existing tenant-scoped invoices, payments, allocations, credits, Sessions, generated documents and protected Finance operations remain authoritative. The document query now includes private `proof_of_payment` records so existing invoice payment evidence can resolve correctly. | `npm run build` passed; `git diff --check` passed. The local Vite server started successfully on port 5176. Authenticated visual inspection was unavailable because neither Chrome nor the in-app browser was exposed to automation. | Monthly consolidation is deliberately not simulated. A protected multi-Session monthly-invoice operation and authoritative relationship remain subject to a separately approved migration. Current generated statements are live account snapshots rather than persisted historical monthly statement records. |
| M4-028 | 2026-10-23 | Practice - Billing Configuration | Allow each practice to choose its monthly billing cutoff instead of forcing the 27th. | Added a Monthly billing day field for monthly statement billing, restricted to calendar days 1 through 28. The selected day persists in existing billing-settings metadata, appears in the saved billing-cycle summary and drives the existing orange/red/black monthly finance-flag cycle calculation. The default remains day 27 for existing practices with no configured value. | `src/pages/PracticeBilling.tsx`; `src/lib/financeFlags.ts`; `docs/milestones/practice-2-official-milestone-04.md` | No schema, RLS or permission change. Uses the existing `billing_settings.metadata.monthly_statement_day` contract. This configures the cycle boundary only; it does not create monthly invoices or send them. | `npm run build` passed; `git diff --check` passed. TypeScript validates the updated metadata flow. There is no automated unit-test harness in this frontend package; authenticated browser saving was not performed. | Monthly draft preparation, practitioner acceptance/issue and email delivery still require the approved backend orchestration and delivery infrastructure. The day is constrained to 1-28 to avoid invalid or ambiguous month-end dates. |
| M4-029 | 2026-10-23 | Finance - Patient Account details | Add patient and parent contact details plus medical-aid context directly inside Patient Accounts so the practitioner does not need to leave Finance for routine calls or messages. | Added a read-only Patient Details tab beside Invoices and History. It shows patient number, date of birth, email and cellphone; every linked parent/responsible party with relationship, contact and billing/primary labels; direct Call, WhatsApp and Email actions; role-authorised medical-aid funding details; and an Open Patient File shortcut for full management. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema, mutation or permission change. Patient and responsible-party records use existing tenant-scoped reads. Medical-aid data is queried and rendered only for the existing Admin, Receptionist and Therapist care roles, matching its current RLS policy; a Finance-only role does not gain access. | `npm run build` passed; `git diff --check` passed. Authenticated rendered-browser inspection was unavailable in the current automation environment. | Contact links depend on correctly formatted stored phone/email values. Editing remains in the Patient File, preventing Finance from becoming a second patient-record editor. |
| M4-030 | 2026-10-23 | Patients - Patient File workspace | Make Patients the central filing cabinet for each patient's personal, clinical and financial records using the same compact workspace pattern as Calendar, Finance and Practice. | Removed the stale Patient Engine introduction and reorganised the page into a permanent searchable patient list and focused Patient File. Added primary Overview, Personal Details, Accounts, Process Notes, History and Reports tabs. Existing patient, contact, responsible-party, medical-aid, alert and consent forms are preserved as secondary Personal Details views. Accounts reads authoritative invoice totals and links to the selected Finance account; Process Notes lists saved and explicitly skipped outcomes and opens the source Session; Reports lists existing report-note records only; History retains the complete patient event stream. | `src/pages/Patients.tsx`; `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema, RLS, lifecycle or mutation change. Invoice records are loaded only for roles with `tenant.finance.view`. Process Notes and report notes are loaded only for roles with `tenant.clinical.view` and continue to rely on clinical-note RLS. Existing edit operations remain in their authoritative Patient, Session and Finance workspaces. | `npm run build` passed; `git diff --check` passed; the local `/patients` route returned HTTP 200. Authenticated rendered-browser inspection was unavailable in the current automation environment. | This increment provides read-only cross-workspace summaries. It does not add a report generator, duplicate Finance actions inside Patients or expose Process Note content outside its protected clinical workflow. |
| M4-031 | 2026-10-23 | Patients - Page header | Remove the redundant Workspace / Patients breadcrumb, Patients heading and explanatory description above the patient filing cabinet. | Excluded only the Patients route from the shared route-level PageHeader so the searchable patient list and Patient File now begin the page. | `src/routes/appRoutes.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | None. Routing, access control and patient data are unchanged. | `npm run build` passed; `git diff --check` passed. | Visual-only refinement. |
| M4-032 | 2026-10-23 | Patients - Creation entry point | Remove standalone New Patient creation because every new patient must enter through the New Booking workflow. | Removed the Patients-page New Patient button, the `?new=1` creation path and the empty create form. The patient form now updates an existing selected record only. When no patient is selected, the page directs the user to the New Booking workflow rather than exposing another creation path. | `src/pages/Patients.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | No backend change. Existing authorised inline patient and guardian creation in New Booking remains the sole frontend entry point; tenant RLS is unchanged. | `npm run build` passed; `git diff --check` passed. | Direct database/API patient insertion contracts remain available to authorised backend workflows; this decision governs the Practice frontend workflow. |
| M4-033 | 2026-10-23 | Patients - Status simplification | Remove prospective, intake, registered and archive lifecycle choices and retain only Active and Inactive patient states in the Practice experience. | Reduced patient status controls and filters to Active and Inactive, removed the separate Archive action and made New Booking create new patients as Active. Legacy prospective/intake/registered records present as Active; legacy inactive/archived/merged records present as Inactive. Inactive patients cannot receive new bookings. Saving a legacy patient normalises its stored status to the selected two-state value. | `src/pages/Patients.tsx`; `src/pages/Bookings.tsx`; `docs/milestones/practice-2-official-milestone-04.md` | No schema or RLS change. Historical database status values remain valid for compatibility, while the Practice frontend now exposes the approved two-state model. | `npm run build` passed; `git diff --check` passed. | Existing legacy records are not bulk-mutated. Their database status is normalised only when an authorised user saves that patient. |
| M4-034 | 2026-10-23 | Patients - Tab consistency | Match Patient File navigation to the tab UX used throughout Finance and Practice. | Replaced the legacy rounded patient pills with the shared segmented tab control, including the same active state, spacing, compact dimensions and horizontal overflow behavior. Personal Details secondary navigation already uses the same shared control. | `src/pages/Patients.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. | `npm run build` passed; `git diff --check` passed. | Visual-only consistency refinement. |
| M4-035 | 2026-10-23 | Patients - Notes navigation | Consolidate Process Notes, Session Feedback and Reports under one Patient File Notes area because all three are session-derived clinical records. | Replaced the separate Process Notes and Reports primary tabs with one Notes tab. Added shared segmented sub-tabs for Process Notes, Session Feedback and Reports. Each view reads its existing authoritative clinical-note type, preserves Process Note skip history and links session-derived records back to the source Session Workspace. | `src/pages/Patients.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema, RLS or clinical mutation change. Clinical-note reads remain restricted to roles with `tenant.clinical.view`; internal Process Notes remain internal. | `npm run build` passed; `git diff --check` passed. | The Reports tab lists existing report-note records only and does not introduce report generation. |
| M4-036 | 2026-10-23 | Patients - Embedded Patient Account | Make the Patient File Accounts view provide the same invoices, history and payment workflow as Finance Patient Accounts. | Reused the actual Finance Patient Account workspace inside the selected Patient File rather than maintaining a lookalike. The embedded view includes authoritative outstanding/overdue/credit totals, Invoices, History and Patient Details tabs, statement actions, invoice payment status and the existing Add Payment panel. Selecting an invoice opens its full Finance invoice view. Removed the redundant invoice query and calculation previously duplicated by Patients. | `src/pages/Finance.tsx`; `src/pages/Patients.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema, RPC or permission change. Payment capture continues through the existing protected `record_payment(...)` workflow, proof-of-payment Storage flow and Finance permissions. The embedded component uses the same tenant-scoped Finance queries and lifecycle rules as `/finance`. | `npm run build` passed; `git diff --check` passed. | Authenticated mutation and rendered-browser validation were not performed in this environment. Invoice document inspection still opens the authoritative Finance invoice workspace rather than duplicating the invoice renderer inside Patients. |
| M4-037 | 2026-10-27 | Finance and Patients - Payment history | Make completed payments unmistakable in both Patient Account history and the main Patient File history. | Added a green history marker and explicit Paid badge to authoritative `payment_recorded` and `invoice_paid` entries. Finance Account history derives the same state directly from payment records and paid invoices; other clinical and financial events retain their existing treatment. | `src/pages/Finance.tsx`; `src/pages/Patients.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing protected payment operations, invoice status and patient-history records remain authoritative. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review remains required. |
| M4-038 | 2026-10-27 | Finance and Patients - Account flags | Add a Flags tab to each Patient Account and expose the same view inside Patient File Accounts. | Added Flags to the shared Patient Account workspace. It displays the patient's authoritative monthly payment flag, configured orange/red/black month rules and the issued invoices with unpaid balances contributing to follow-up. Because Patient File Accounts reuses this workspace, the tab is available in both Finance and Patients without a duplicate implementation. | `src/pages/Finance.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema, mutation or permission change. Existing tenant-scoped invoices and Billing Configuration metadata drive the view through the shared monthly finance-flag engine. | `npm run build` passed; `git diff --check` passed. | The current flag engine intentionally activates only for per-statement monthly billing. Per-invoice and custom-statement flag rules remain undefined and are not inferred. Authenticated rendered-browser review remains required. |
| M4-039 | 2026-10-27 | Finance flags - Visual consistency | Ensure the orange finance flag is visibly orange everywhere and remains clear on faded historical Calendar appointments. | Added one canonical finance-orange token and applied it to Calendar, Session Workspace, Patient Accounts and Billing Configuration. Replaced unresolved legacy orange-token references. Changed Calendar fading to affect appointment content rather than the whole card so finance and action indicators retain full colour. | `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. Existing flag calculations, invoice balances and Billing Configuration thresholds are unchanged. | `npm run build` passed; `git diff --check` passed. | Authenticated rendered-browser review remains required. |
| M4-040 | 2026-10-27 | Patients - Overview | Simplify Patient Overview to show essential patient and parent/secondary-contact details, the editable internal note captured during first booking, and live labels for flags, completed Sessions and upcoming bookings. | Replaced the generic overview metrics with compact patient and contact detail cards, a saved-state internal booking-note card with pencil/save editing, and live activity labels. The flag label uses the shared monthly Finance flag engine and opens Accounts; Session and booking counts come from tenant-scoped authoritative records. Existing initial notes are updated in place and remain explicitly internal. | `src/pages/Patients.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | No schema, migration or permission change. Internal-note updates remain subject to the existing Admin-only patient-history update policy and force no patient-visible change. Booking, Session, invoice and Billing Configuration data remain read-only. | `npm run build` passed; `git diff --check` passed. | Authenticated note-save and rendered-browser validation remain required. Users without Finance access do not see the finance-flag label; users without existing Admin update rights cannot edit the internal history note. |
| M4-041 | 2026-10-27 | Patients - Personal Details editing | Apply the shared saved/edit interaction to every Patient Personal Details tab. | Patient, Responsible Party, Address, Emergency Contact, Medical Aid, Alerts and Consents now show clean saved values without field boxes. An authorised pencil action at the top right reveals the existing form controls and becomes a save icon. Successful saves return to saved mode; validation or Supabase failures keep editing open. New Alert and New Consent continue to open their respective editors. | `src/pages/Patients.tsx`; `src/styles.css`; `docs/milestones/practice-2-official-milestone-04.md` | None. All existing tenant-scoped mutations, validation, RLS permissions and history-event writes are preserved. | `npm run build` passed; `git diff --check` passed. | Authenticated save and rendered-browser validation remain required. |

## Current Milestone Status

- **Milestone 4 started:** Yes.
- **Application changes:** Finance, Billing Configuration, Calendar and Patient File changes M4-002 through M4-041 are implemented locally and remain uncommitted.
- **Database changes:** None.
- **Pending migrations:** None.
- **Commit/push/deploy:** Not performed.
- **Next action:** Product Owner publication decision, curated release commit and authenticated post-deployment review.

## Development Publication Readiness - 2026-10-27

### Source candidate

- Branch and HEAD remain `practice-2-frontend` at published baseline `386a23fc19b3536d06436ae33d5e87172d4007d0`; all Milestone 4 application work is currently uncommitted.
- Curated application files: `src/lib/financeFlags.ts`, `src/pages/Bookings.tsx`, `src/pages/Finance.tsx`, `src/pages/Patients.tsx`, `src/pages/PracticeBilling.tsx`, `src/routes/appRoutes.tsx` and `src/styles.css`.
- Include this milestone report: `docs/milestones/practice-2-official-milestone-04.md`.
- Exclude inherited `supabase/.branches/`, `.env*`, `dist/`, `.vercel/`, credentials, tokens and temporary output.
- No migration or generated database type file is part of Milestone 4.

### Verification evidence

- `npm run build`: passed on 2026-10-27. The existing Vite chunk-size advisory remains non-blocking.
- `git diff --check`: passed.
- Secret-pattern scan of the curated files found no Supabase key, service-role reference or embedded credential.
- Supabase CLI confirmed complete local/remote migration parity through `202607180012` against the linked development project.
- No schema, RLS, RPC, Storage policy or backend permission change was introduced during Milestone 4.

### Acceptance still required

- Authenticated browser acceptance has not been completed for the consolidated Milestone 4 source.
- Mutating workflows requiring explicit review include manual payment with a past date, partial payment allocation, proof-of-payment upload, internal booking-note editing and each Personal Details pencil/save path.
- Invoice Share, PDF generation/download, Patient Account embedding, paid-history labels and monthly finance-flag display require rendered browser confirmation.
- Monthly consolidated invoice creation, automatic statement generation/sharing, recurring payment reminders and protected invoice cancellation remain future backend/product work and must not be represented as operational.
- Per-invoice and custom-statement finance-flag rules remain undefined; current flags intentionally apply only to configured monthly statement billing.

### Recommendation

The current source is **ready for a curated controlled development publication** to the existing fictional-data AlliDesk testing site, provided the Vercel target and `allidesk-dev` environment variables are reverified immediately before deployment. It is **not ready for real-patient or customer production use**. Post-deployment authenticated smoke testing should be treated as release acceptance, and the previous deployment must remain available for rollback.

## Milestone Closure Requirement

When the Product Owner requests `CLOSE OFFICIAL MILESTONE 4`, compare the repository to this baseline, update every change-log entry with evidence, and include a final section titled `ALLIDESK OFFICIAL MILESTONE 4 - CHATGPT HANDOVER`. Do not deploy or begin Milestone 5 automatically.
