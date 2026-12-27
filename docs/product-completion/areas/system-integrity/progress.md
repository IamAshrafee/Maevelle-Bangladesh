# System Integrity Progress

## Current checkpoint

The [dashboard and Worker audit](coverage-worker-audit.md) records findings and local follow-up verification.

Worker lease and check-result fixes are implemented locally. Only the current lease can publish results. Findings, timeline entries, alert outbox rows, and check progress commit together. Recovery preserves completed checks and marks an interrupted in-flight check as skipped. Failed verification leaves a repair finding open.

Overview separates open findings, per-check coverage, and scan activity. Coverage reports current, stale, unrun, failed, interrupted, and older-version checks with their last successful run. Queued scans preserve earlier assessments and never hide critical findings. Local PostgreSQL, the authenticated Admin API, and component rendering covered stale and unrun checks alongside a queued scan and an active critical finding.

Nightly catch-up is implemented locally. After downtime, the Worker queues the latest due nightly scan per active organization. Migration `3264_integrity_schedule_buckets` keeps historical runs and enforces one canonical run per scheduled window. Local tests verified two Worker instances starting together, replay after completion, the Asia/Dhaka midnight boundary, and migration from populated history.

Finding investigation now uses the current detail response for evidence, the affected record, the next action, and recovery history. Projection rebuild previews identify the target and verification plan. Results distinguish resolution, a recurring discrepancy, an incomplete check, and a failed rebuild. The receipt links to the verification run. The API applies Finance and Costing evidence permissions before returning finding details. Product rating checks now detect score drift even when the rating count agrees. Local tests covered an actual missing Analytics order fact, a drifted product rating summary, stale confirmation, request replay, incomplete verification, and protected Finance evidence. Interactive browser verification remains open.

Notification integrity check v2 recognizes directly rendered staff inbox alerts by their registered source event and notification type. The reported local Messaging alert's finding resolved through a targeted rescan while the alert stayed unchanged. Template-backed notifications with missing references still produce actionable findings.

The Admin console includes:
- **Integrity Overview**: Data health, per-check coverage, queued and running scans, prioritized findings, and findings by domain.
- **Findings Worklist**: Advanced search (`q`), multi-facet filtering (severity, status, domain, check, repairability), quick operational filter pills, server-side pagination, and entity navigation linking directly to Orders, Products, Customers, Deliveries, and Reviews.
- **Investigation & Finding Detail Experience**: Slide-over sheet with plain-language explanations, business impact analysis, expected vs observed comparative panels, access-controlled financial evidence, audit event timelines, and optimistic-locked status management requiring minimum 8-character rationales for accepted tolerances.
- **Controlled Recovery Workflows**: Safety-first repair dialog with read-only previews (target entity, proposed operation, risk, preconditions, verification plan), idempotent domain rebuild execution, and immediate post-repair verification check outcome.
- **Checks Catalog**: Interactive registry of the worker's integrity checks with invariants, costs, categories, and targeted execution.
- **Scans & Run History**: Auto-polling active scan tracker, safe cancellation for queued runs, full historical execution table, and per-check detail modal showing inspected counts, duration, and error codes.
- **Operations & Health Diagnostics**: Clear separation of operational worker/queue health from business data integrity, with backlog monitoring and cross-domain recovery indicators.
- **Schedules & Settings**: Hourly and nightly check lists come from the same registry the worker uses. The tab also shows Asia/Dhaka timing, scan deduplication, and alert routing.

## Verification

- Local schedule and workflow check: the authenticated checks API matched the worker registry. A queued `platform.recovery` scan opened a `DEAD_LETTER_JOB` finding in the Admin API, and a clean worker rescan resolved it. The Settings grouping was verified by the Admin UI test.
- The Integrity database, scheduling and migration, Worker, and Admin component suites passed locally.
- TypeScript compilation (`tsc --noEmit`) passes cleanly with 0 errors across `@maevelle/contracts`, `@maevelle/database`, `@maevelle/api`, and `@maevelle/admin`.
- Compliance with Maevelle Admin visual system (Tailwind CSS v4, Base UI / shadcn component primitives, semantic tokens, zero-tolerance quality rules).

