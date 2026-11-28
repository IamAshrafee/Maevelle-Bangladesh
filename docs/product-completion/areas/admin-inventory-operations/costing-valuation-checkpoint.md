# Inventory cost valuation checkpoint

28 November 2026. This checkpoint covers the stock-cost workflow; it does not close the broader Inventory or Accounts workstreams.

## Delivered behavior

- Existing on-hand stock uses documented source quantities, server previews, independent transactions, and recoverable posting attempts. Select up to 50 positions to work through the same form in sequence, with individual amounts and evidence.
- Finance can post late cost evidence across remaining stock, transfer stock, pending dispatch, delivered sales, and inventory losses. Corrections propagate through returns and resale without replacing original physical or monetary facts.
- Historical posting requires a reporting month, treatment, note, current revision, and separate permission to post reviewed costs. Existing external-review permission alone does not grant monetary posting. Owners retain full access. Review and posting location scopes intersect; the entire affected source must be authorized.
- Documented zero value requires explicit Finance confirmation. Unknown cost and unreconciled quantities remain pending. A review whose source quantity changed cannot post the old proposed amount.
- Exact decimal allocations carry their remainder through the source lineage. Subsequent dispatch and loss use the remaining monetary balance. Reports retain eight-decimal cost precision, and historical Costing facts use the approved reporting month independently of their actual creation timestamp.
- Costing's journal lists valuations, corrections, and loss entries with server pagination and period filters. Acquired and returned stock at the same position are aggregated; layer counts remain unique across warehouses.
- Verification can be retried independently. Consumed stock still awaiting cost evidence creates `HISTORICAL_COST_PENDING`, linked to the evidence page, even when physical stock is zero.
- New default development stock fixtures carry explicit synthetic acquisition-cost evidence. Re-running the stock-cost operation does not add another movement or layer. Existing stock is not automatically repriced; custom unvalued fixtures stay explicitly pending.

## Operator path

1. Open **Costing > Needs valuation**, or follow **Review Stock Valuation Evidence** from an Integrity finding. Check the SKU, warehouse, condition, and source.
2. For stock still held, enter its documented quantity and cost, review the server result, and post. Select several rows first to review a sequence of positions.
3. For moved or consumed stock, or a documented zero value, use **History and Finance review**. Submit the total for the entire unresolved source, excluding units already valued. A correction instead proposes the replacement total for the original valuation.
4. An authorized Finance operator selects **Review and post costs**, chooses the reporting month and treatment, and reviews the inventory, sales, and loss effects. Confirm zero value explicitly when applicable.
5. After posting, inspect the saved receipt and verification state. If the response was interrupted, retry the same review or reopen the position and journal before starting another case. Existing on-hand posting attempts also provide **Check posting status** and **Close posting attempt**.
6. Use **Cost adjustments and losses** for complete paginated history. Recording an external accounting reference records that decision only; it does not apply internal costs. In-page help dialogs explain these steps.

Posting cost evidence does not create a payment, supplier debt, or a general-ledger journal. The workflow records Finance's chosen period; it is not an accounting-period close system.

## Evidence

- PASS: 46 focused tests across Costing, Returns, Integrity, and the Integrity UI. Included source reconciliation, corrected return/resale costs, transfer receipt and shortages, replay, stale previews, zero-value confirmation, scoped staff access, revoked posting permission, journal reads, and synthetic seed idempotency.
- PASS: populated upgrade from `3237` through `3238` and `3239`. Three valued units and four pending units were preserved, then the reviewed remainder was posted with all seven physical units and their single original movement unchanged.
- Local upgrade through `3239` preserved **102 movement records, 1,583 units, and one existing valuation**. No new real cost or historical review posting was made. The authorization migration is additive and grants the new posting permission to Owners only.
- PASS: Contracts, Database, and API builds; Admin typecheck; focused lint; and `git diff --check`. Full suites and browser/device acceptance were not performed. No deployment or production/provider checks are claimed.

## Rollout and remaining business action

Apply ordered migrations before starting the updated API and Worker, then refresh Admin. The API, Worker, and Admin must use the readers and writers for this schema together; an older application must not be used to write or report the new cost facts. Application rollback does not undo migrations; repair forward or restore an explicitly selected verified backup.

Real inventory still requires matching acquisition documents and an authorized Finance decision. No cost is inferred from a SKU, selling price, warehouse, scan occurrence count, or synthetic test amount. No staging deployment or publication was performed.
