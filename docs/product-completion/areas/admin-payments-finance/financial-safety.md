# Financial safeguards — 27 November 2026

Implemented locally and verified with synthetic data. Accounts remains **IN PROGRESS**;
the [Accounts review](accounts-review.md) records the wider completion gaps.

## Protection and operator workflow

- Migration `3237_finance_write_guards` adds independent database enforcement for
  new postings. Posted ledger/source evidence cannot be updated, deleted, truncated,
  or extended after its creating transaction commits. Account identity and currency
  cannot be rewritten. Account locks serialize competing debits and enforce available
  funds, with a separately evidenced receipt-correction exception.
- Deferred commit checks require the expected entries and source evidence for
  transfers, COD remittances, receipts, refunds, expense payments, capital, asset
  sales, and non-cash shortfall waivers. A failed check rolls the operation back.
  Database-generated audit and outbox records commit with every new transaction;
  inability to store them also rolls money back. Existing historical anomalies are
  retained for investigation, never silently balanced or fabricated away.
- Authenticated Admin mutations under Finance, Payments, Refunds, and Assets check
  the enabled database triggers before executing. Missing/unavailable protection
  returns `FINANCIAL_PROTECTION_UNAVAILABLE` (503); reads remain available.
  Authorization, organization membership, and MFA still apply. A saved request's
  expected actor must match the authenticated actor. Guard violations return a safe
  409 error and request reference; financial diagnostic logs omit raw SQL parameters.
- Accounts/list/detail and the applicable Finance workspaces show **Financial
  safety**. An unrun, queued, failed, unavailable, or stale check is never represented
  as a clean result. Critical findings remain visible even when accepted for review.
  Authorized staff can queue `finance.core` and open System Integrity findings/runs.
  The existing Worker schedules this version of the check hourly; a result older
  than two hours is stale. A queued check requires Worker processing.
- System Integrity module summaries now require completed checks of the current
  registered version and schedule freshness before showing a clean assessment.
  Running Finance alone leaves other modules **Not run**. No recorded findings is
  distinguished from a completed check; interrupted runs and critical findings under
  investigation or accepted for review cannot clear the financial warning.
- Treasury commands save their exact body and idempotency key in per-tab session
  storage before HTTP submission, scoped to actor and organization. Lost/malformed
  responses retain that request across reloads. **Retry saved request** recovers its
  original result; changed requests are blocked until it is reconciled. Permission
  denial during recovery retains the uncertain original. Storage failure blocks new
  submission. Supported validated treasury and journal submissions also reserve
  their exact request on the server before running. The same actor can restore a
  pending request from another device using the original key. A different
  submission is blocked while it is unresolved. Confirmed outcomes settle the
  server record and successful treasury receipts remain available. A separate
  review capability exposes aged pending requests by operator and operation, with
  no payload, request key, or authority to retry on another actor's behalf.
  Clearing local recovery requires explicit activity review.

These controls prevent specific invalid writes and expose recorded discrepancies.
They do not prove every real-world event was recorded correctly, replace independent
bank statements, or protect against a privileged database administrator removing
guards. Runtime roles should lack schema/trigger ownership; separate migration-role
deployment is an environment control still requiring verification.

## Verification

- 108/108 tests across 16 focused database/API/Admin files passed. Coverage includes
  competing withdrawals, immutable evidence, missing/forged source documents,
  atomic rollback on audit failure, disabled guards, tenant/actor isolation, malformed
  success replies, storage failure, retry after reload and permission change, receipt
  reversal, shortfall waiver/reversal, refunds, COD, expenses, capital, and asset sales.
  A subsequent 17-test follow-up passed after the per-module coverage correction
  and added interrupted-run/investigating/accepted-finding assertions.
- Fresh PostgreSQL 18 installation and an upgrade from 3236 were exercised on
  disposable local databases. Upgrade deliberately preserves a historical broken
  posting which the checker then finds. The older populated receipt-upgrade test
  was updated to derive subsequent migrations from the registered migration provider.
- API/database builds, Admin production build, affected TypeScript and focused
  ESLint passed. Repository hardening, secret and migration-history checks are
  recorded in `verification.md`. Older `app.test.ts` fake-database auth cases still
  have unrelated schema-availability failures; this is not a full-suite pass.
- Authenticated browser checks observed unrun → queued → completed scan states,
  desktop/mobile/tablet safety and recovery controls, and a real local proxy dropping
  a successful transfer response after commit. Reload retained the original request;
  retry confirmed it and SQL found exactly one matching transfer. Disabling a guard
  in this disposable database showed the warning and blocked submission with a
  request reference; SQL found zero matching transfers. The guard was restored.
  This is focused evidence, not complete physical-device or assistive-technology
  acceptance. No staging, live provider, or real financial data was used.

## Persistent-environment compatibility

No persistent-environment migration or deployment was performed. Before deploying,
stop money-producing API/Worker instances, apply the registered migrations through 3247 once, then deploy
matching API/Worker/Admin builds. The capital producer now supplies its final source
ID on insertion; an older producer that updates posted transactions is incompatible
with the new immutable guard. No earlier deployed rollback release has been verified
compatible. Use a reviewed forward repair or a verified backup restore; do not disable
guards or run a destructive down migration to make old binaries work.

## Must-have capability review

| Workflow | Current evidence / remaining work |
| --- | --- |
| Account lifecycle, opening balance, ledger, transfers | Treasury directory, selectors and filters use bounded server search. Linked transfer and adjustment reversals are guarded. |
| Receipt, refund, expense, capital, asset-sale postings | Integrated with source and commit guards. Automatic accounting classification remains open. |
| COD remittance | Cross-page selection and atomic posting for up to 5,000 allocations per reference. Larger import workflow remains open. |
| Balance reconciliation and integrity findings | Retryable current and historical comparison, difference resolution, guarded statement close, and independent drift checks. |
| Statement operations and corrections | CSV import and export, eligible movement search, match and unmatch, and closure. Superseding closed evidence remains open. |
| Business accounting | Manual chart, balanced journals, linked journal reversals, period closing, trial balance and management reports. Source mappings and statutory reports remain open. |

Do not mark whole-module completion while these workflows remain open.
