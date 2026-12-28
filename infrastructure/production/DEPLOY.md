# Deploy Maevelle to production

Start here when asked to “deploy” or “deploy all the changes we have now.” An
explicit deploy request authorizes the routine Maevelle release to
`https://maevelle.bd`. A request to discuss or plan a release calls for review
only. Use the [production runbook](README.md#routine-production-release) for
commands and the release history. CircleCI validates the candidate. The shared
VPS runs the live release under `maevelle-prod` in rootless Podman and Quadlet.

## 1. Identify what will ship

- Review `git status --short --branch`, staged and unstaged diffs, new files,
  and relevant commits. Include the intended current work when asked for “all
  changes.” Keep secrets, local data, unrelated edits, and generated output out
  of the candidate. If intended work is uncommitted, make a reviewed release
  commit using only those files. Build from that exact full SHA, preferably in
  a clean worktree. Preserve other local work.
- Verify the production SSH host key. Use the existing administrator SSH
  account and [VPS access commands](README.md#everyday-vps-access). Use the
  Git-ignored `var/releases/production-operator-notes.md` if available. Request
  a private handoff if access or the shared-service check list is missing.
- Read the deployed image ID and source revision for API, Worker, Admin, and
  Storefront. Check the current Quadlet files, migration status, and previous
  release records. Compare each running revision to the candidate because
  services may be on different releases. Include shared dependencies and
  contracts when choosing which images to update. Documentation-only changes
  need no image rebuild.

## 2. Check the host and plan the release

- Record health and HTTP results for Maevelle and the other websites and
  client backends before touching the VPS. If the baseline fails, identify the
  existing issue before proceeding. Check disk space, available memory, and
  whether another release is in progress.
- Read the changes and think through what could fail during a mixed-version
  rollout and after restart. Check migrations and backfills, orders and
  inventory, queued jobs and provider calls, public URLs and auth, and any
  persistent storage the change touches. These are prompts. Add checks for
  risks specific to the actual release.
- Choose a compatible restart order and recovery path. Before a risky schema
  or data change, capture a fresh database and media recovery point and test
  recovery on an isolated target with external sends disabled. Confirm old
  images work with the resulting schema and queued work, or plan a forward
  repair. Stop before applying the change if recovery is unresolved.

## 3. Build and validate

- Run checks for the affected modules. Use the existing [image build and
  runtime verification script](../../scripts/ci-verify-images.sh) as the
  reference for `linux/amd64` builds and revision labels. Build off-host when
  possible. Use the runbook's resource-limited method if building on the VPS.
- Load or pull the verified images into `maevelle-prod`'s Podman storage.
  Record full image IDs or immutable digests. Validate the candidate runtime
  config using the protected environment and check migration status using the
  candidate API. Keep environment values and provider secrets out of output.

## 4. Apply the release

- Confirm the live state still matches the preflight before making changes.
  Stop only the Maevelle writers that the migration or rollout requires. Run
  pending migrations once as a separate job. Confirm the migration status
  before starting services that require the new schema.
- Update only the affected installed Quadlets to the verified images, reload
  the service account's systemd units, and restart in the planned order.
  Keep production PostgreSQL and media volumes attached. Keep routine changes
  within Maevelle's own services. Host upgrades, shared ingress, DNS, provider
  settings, and data replacement require separate scope.
- If a step fails, stop the rollout and record what changed. Keep the logs,
  prior images, and current schema state. Revert images only if they can run
  against the current schema and queues. Recover data into a separate target
  first. Replacing live data needs explicit approval because newer orders and
  uploads may otherwise be lost.

## 5. Verify and leave a record

- Confirm running images, units and logs, the migration ledger, API readiness,
  Storefront, Admin, and the changed workflow. Run `pnpm smoke:deployment`
  with `DEPLOYMENT_BASE_URL=https://maevelle.bd`. Use approved test accounts
  and recipients for checks that create records or send messages.
- Repeat the other website and client backend checks and compare with the
  baseline. A CI pass or healthy home page alone cannot verify a release.
- Record the UTC time, full candidate SHA, running image IDs and revisions,
  migration status, recovery point and previous compatible release, and check
  results in `/home/maevelle-prod/production/releases`. Add durable changes to
  the runbook. Tell the operator what shipped, what passed, and what was
  blocked or still needs verification. Report any unperformed check plainly.
