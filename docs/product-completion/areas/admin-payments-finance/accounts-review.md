# Accounts & treasury review — 27 November 2026

Status: **IN PROGRESS. Do not mark the whole Accounts capability complete.**

## Repaired in this review

- Transfers and manual adjustments replay their original committed transaction before
  checking changed balances/status. Matching concurrent retries share one result;
  different payloads conflict. Completion records, audit, and outbox stay transactional.
- Opening balances require an unused active account, rather than merely a zero net
  balance. The account lock precedes the history snapshot, preventing competing initial
  balances. Opening descriptions participate in retry identity.
- COD settlement locks Payments before reading remaining allocations. Extra unrelated
  holding-account cash cannot permit competing over-settlement of one Payment.
- Monetary previews, account totals, and balance differences preserve four decimal
  places. Different currencies have separate totals. Invalid/range-exceeding amounts
  receive validation errors instead of silently rounded values.
- Dialog failures propagate to their forms. Exact owner-scoped submission identities
  now survive uncertain responses and reloads in per-tab session storage; edits cannot
  silently create a new transfer while the preceding result is uncertain. See
  [financial safeguards](financial-safety.md) for the independent database/API guards,
  check status, recovery workflow, and deployment compatibility.
- Fixed a hook-order crash when switching the shared workspace dialog to account
  creation, transfer, or balance comparison. Account creation no longer resets fields
  while the operator edits the name. Added proper field labels.
- Ledger/reconciliation failures have visible retry states instead of false empty
  histories. Successful empty responses replace old results. Stale workspace/ledger
  responses cannot overwrite a later request. Reconciliation management uses its own
  capability, independently of account metadata management.
- Balance checks have bounded server pagination, status filters, and an account-wide
  open count. Outstanding COD no longer silently stops at 200 Payments: it has server
  pagination and authoritative totals by currency across all pages.
- Fixed mobile page overflow, tablet crowding, clipped money figures, collapsed
  account filters, and unlabeled account actions. Filtered empty histories no longer
  claim that the account has never had any balance checks.
- Account/transfer identifiers and manual-adjustment explanations have boundary
  validation. Finance denials use structured errors. Ledger filters include asset sales.
- Removed two nullable-link type errors and updated stale Integrity test contracts to
  allow the affected Admin/API/database type checks to run cleanly.

## Verification

Focused coverage includes `finance.test.ts`, `finance/accounts.test.ts`,
`payments.test.ts`, `payments/cash-shortfall/settlement.test.ts`, the Finance HTTP
route test, treasury submission/presentation tests, and the adjacent Integrity UI test.
Financial integration checks use a temporary local PostgreSQL 18 cluster, never the
workspace or staging database. Final command outcomes are recorded in `verification.md`.

Authenticated browser checks used synthetic data and a temporary local API/Admin
instance. Verified account creation and refreshed listing; transfer dialog opening,
same-currency destination changes, four-decimal previews, and discard protection;
balance comparison, discrepancy resolution, and filtered empty history. Inspected
Accounts/list/detail/creation at mobile (390px), tablet (820px), and the existing
desktop viewport, including light/dark rendering and the design-system lab. Measured
mobile/tablet document width after repairs: no horizontal page overflow; long tables
and tabs retain their own horizontal scrolling. This is focused browser evidence,
not complete assistive-technology or physical-device acceptance.

## Contract/deployment notes

- `GET /admin/finance/reconciliations` now returns
  `{ data: { items, pagination, openCount } }`, accepting `accountId`, `status`,
  `page`, and `pageSize` (maximum 100).
- `GET /admin/finance/cod-settlements/outstanding` now returns
  `{ data: { items, pagination, totals, readyCount, blockedCount } }`, accepting
  `page` and `pageSize` (maximum 100). Amount totals are decimal strings by currency.
- Opening-balance POST now requires the caller's `idempotencyKey`.
- Deploy the API and Admin together for these internal contract changes. The subsequent
  safeguard work adds migration 3237 and coordinated API/Worker compatibility; follow
  [its deployment notes](financial-safety.md#persistent-environment-compatibility).
  No persistent-environment write, deployment, or live financial transaction occurred.

## Treasury and accounting continuation

- The treasury account directory searches and filters the organization on the server.
  Balance sorts group currencies, and exact active-account totals cover all accounts
  across pages. Transfers, balance checks, cash adjustments, ledger filters, and COD
  receiving accounts use bounded account search.
- COD remittances retain selected Payments and amounts across queue pages. Staff can
  select compatible Payments on a page, review the full selection, and post up to
  5,000 allocations under the original courier reference. The allocations are
  inserted together and remain subject to the existing Payment locks, grouping,
  duplicate-reference, and conservation checks.
- Historical balance checks use the organization's completed statement day. Account
  detail supports dated CSV export and bank statement CSV import, candidate search,
  match and unmatch, and closing only when statement lines, ledger entries, and both
  balances agree. Closing is validated independently in PostgreSQL. The live detail
  and Finance consistency check detect subsequent ledger differences.
- Internal transfers and manual cash adjustments can be reversed once, with the
  original preserved and an opposite posting linked in the activity history. A
  repeated request returns its saved result.
- Financial Safety shows durable successful treasury receipts across devices.
  Selected idempotent treasury and journal submissions also record their exact
  authorized request server-side before execution. The original operator can
  recover it across sessions. A separate, permissioned review queue shows the
  submitting operator and operation category without exposing request contents
  or keys. Newly submitted balance comparisons use a retry key as well.
- General Ledger has a chart of accounts, independently authorized manual journal
  posting and linked reversal, accounting periods and close, a trial balance, and
  single-currency summaries for income/expenses and financial position. Exact
  debit/credit equality, period locks, immutable posted lines, and mirrored
  reversals are enforced in PostgreSQL. Periods are entered explicitly by an
  authorized operator. Management figures reflect journals posted to the General
  Ledger.

## Open work and decisions

- Automatic source-to-journal posting, chart mappings, opening balance conversion,
  source reconciliation, reporting currency and FX policy, and statutory/tax
  reporting are open. The accounting workspace currently reflects manually posted
  journals. Business fiscal calendar and statutory policies still need confirmation.
- The exact recovery workflow covers supported idempotent submissions. The
  supervisory queue supports investigation and coordination. An authorized
  override for an unrecoverable server-side request and coverage of other Finance
  command families remain open.
- COD remittances larger than 5,000 allocations need an import or server-side
  draft workflow that preserves one courier reference. Wallet, expense, capital,
  and Payments screens outside the treasury workspace still have legacy account
  listing callers.
- Support for correcting imported statement evidence and closing a superseding
  statement after a prior close requires an explicit audited workflow. The live
  comparison exposes discrepancies in the meantime.
- Broader authenticated browser, accessibility, representative volume, and staging
  verification remain open. Preserve pre-existing inventory-valuation work.
