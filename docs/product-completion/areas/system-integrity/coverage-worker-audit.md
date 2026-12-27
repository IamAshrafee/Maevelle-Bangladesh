# System Integrity dashboard and Worker reliability audit

Reviewed commit `f45f7086` and the current working tree, including the Settings catalog change. Five audit probes and ten existing Admin and database tests ran against a fresh disposable PostgreSQL database. The audit exercised the real scan scheduler and run processor, with a controlled scheduler clock and an expired lease fixture. It also traced which backend fields the Admin panels render. Browser interactions, a Worker process restart, and production behavior remain unverified.

## Findings in priority order

| Priority | Finding | Evidence |
| --- | --- | --- |
| P1 | A worker can write findings after losing its lease and overwrite the interruption. | A PostgreSQL lock paused the second check while it read the jobs table. A second worker identity ran lease recovery and Scans & Runs returned `INTERRUPTED`. Run detail still showed the second check as `RUNNING`. When the first worker continued, it opened a finding and changed the run to `SUCCEEDED`. |
| P1 | A failed check can leave a finding without its timeline event. | During a synthetic outage of the finding-events relation, the recovery check failed and the run reported zero findings. The worklist still returned the new finding. For checks outside the existing Finance and Costing transactions, detection, findings, audit events, and check outcome can commit separately. |
| P1 | Overview can show a green headline while coverage is incomplete. | A successful one-check run showed the green `HEALTHY_IN_COMPLETED_CHECKS` headline with Inventory `NOT_RUN`. The headline stayed green with a three-hour-old hourly result and an older Finance check version, while the affected module cards showed `ATTENTION_REQUIRED`. A successful targeted scan also replaced the incomplete headline from an unrelated failed run. With a critical finding still open, queuing a scan changed the headline to `SCAN_IN_PROGRESS`. |
| P1 | A missed nightly window leaves no catch-up scan or missed-run record. | Scheduler ticks at 17:59 and 19:01 UTC created two hourly buckets and zero nightly runs. At 19:01, another tick returned the same scheduled count with no new rows, inflating the Worker scheduling metric. |
| P2 | Admin progress and error states can mislead operators. | A run detail showed one successful check while the active-run summary showed `0/2`. The parent counters are written when the run completes. An unavailable definition increased the failed count but produced no per-check row. Source review found that Overview does not poll, only Scans & Runs polls while it knows about an active run, and fetch failures for Overview, Runs, and Findings are silently swallowed. Overview also describes queued scans as actively executing. |

## Behavior verified locally

- A queued `platform.recovery` scan processed by the Worker opened a `DEAD_LETTER_JOB` finding. The Overview counted it and the open worklist returned it.
- An actual SQL failure in the next run produced a `FAILED` run with `CHECK_EXECUTION_FAILED` in its detail. The existing finding remained open. After the source issue was removed, a successful rescan resolved the finding.
- Repeating the same scheduler tick left the existing run row in place. Existing integration checks also passed for tenant isolation and rejection of equivalent overlapping manual scans.

## Implementation order

1. **Fence Worker writes and persist progress.** Enforce current lease ownership when publishing findings and changing check or run state. Commit each check's findings, events, and durable outcome together, while preserving Finance and Costing serialization. Test a late worker resuming after another worker has reclaimed the lease, and reconcile unfinished check rows and counters when a run is interrupted.
2. **Separate dashboard health, coverage, and queue state.** Keep open critical findings visible during a scan. Expose current, overdue, outdated, failed, and never-run checks with their last successful assessment. Show queued and running work separately, retain data during refresh, and surface fetch failures with retry.
3. **Recover missed scheduled scans.** Queue a bounded catch-up for the latest missed nightly window and protect each schedule bucket with durable uniqueness. Report missed coverage and count only newly created runs. Verify concurrent schedulers, Worker startup after downtime, and backlog pacing locally.

## Worker reliability follow-up

Step 1 is implemented locally. Database regressions cover an expired worker resuming before and after recovery, rollback of findings, timeline entries, and alerts when the successful outcome cannot be stored, and an Analytics finding that stays open after failed verification. Earlier completed checks remain visible after interruption.

The Overview now separates data health, per-check coverage, and scan activity. The dashboard retains its last loaded results and shows retry feedback on refresh failure. Local database and authenticated API checks preserved the stale and unrun states and an investigating critical finding while a scan was queued. The Admin render test confirmed these appear together. Browser interaction remains open.

Nightly catch-up is implemented locally. Simulated downtime skipped intervening nightly windows and created only the latest due bucket. Concurrent Worker startups on independent database pools created one nightly run for the due bucket. Repeat ticks after completion created zero rows. The populated migration test preserved legacy duplicate runs and their recorded evidence while blocking new duplicates.

Source entry points include the [run processor and Overview query](../../../../packages/database/src/integrity.ts), the [Worker tick](../../../../apps/worker/src/worker.ts), the [Admin workspace](../../../../apps/admin/components/integrity/integrity-center.tsx), and the [Scans tab](../../../../apps/admin/components/integrity/scans-tab.tsx).
