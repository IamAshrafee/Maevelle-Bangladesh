# Maevelle Bangladesh Storefront Discovery Phase 10

17 November 2026 · Local Linux release-image qualification and staging preflight

## A. Executive summary

**Staging decision: Blocked. Phase 10 verdict: Partially complete.** All four approved-source Linux AMD64 images built and started. Both frontend artifacts resolved Next.js 16.4.6 and React/React DOM 19.2.8. Disposable PostgreSQL 18.7 passed fresh install and populated upgrades through 3229. Local Caddy smoke verified health, auth, public discovery and disabled external dispatch after both consent grants. API and Worker ship repository test and fixture paths, which failed the release packaging gate. Current staging identity, ledger, backups, rollback and environment acceptance remain unverified.

## B. Source integrity

- Runtime commit `f8f3ccfedd0c1748c80b4742fbe50972330c245b` has parent `02df7dfebdfef5753b52cdd8ee3582aaca011406`. The review tip `517017819f8df67e09cbce3eae2526fe89178742` is its direct child and adds only the Phase 09 report.
- Compared the Phase 08 commit `86cc6872e38c1b0295e4c124faaa700a364f999f` to the candidate. Only the Phase 09 inventory and Product Completion resume note differ. Recomputed the Phase 08 inventory aggregate over nine entries and verified all 122 Phase 09 SHA-256 entries against canonical Git bytes. The review-only Phase 09 report, including its historical mixed-ending analytics-file exception, is available from the review worktree or via `git show 517017819f8df67e09cbce3eae2526fe89178742:docs/architecture/storefront-discovery-phase-09.md`.
- Lockfile blob `d695d6da8985c14cc2ad38bb19ccc09d186d8f38`, SHA-256 `8729dd9d72b73ff2325b71e04748d501c8f88b147f2bbf8be2d6cd1363a62304`. The initial Windows archive converted line endings and was rejected before building. With explicit LF settings, all 2,868 tracked context entries matched their Git blobs byte for byte. Developer dependencies, credentials and ignored or untracked files supplied no inputs.
- Phase 10 lives in the isolated `Maevelle-Bangladesh-phase10` worktree on `release/storefront-discovery-phase10-preflight`. Original worktrees and the dirty main checkout were preserved.

[Phase 08 report](storefront-discovery-phase-08.md) · [Phase 08 inventory](storefront-discovery-phase-08-source.json) · [Phase 09 inventory](storefront-discovery-phase-09-source.json).

## C. Deployment architecture

| Component | Repository contract |
| --- | --- |
| Ingress | Historical staging topology uses shared Nginx for public TLS and a private Maevelle Caddy listener. The rootless executor expects `127.0.0.1:18080:80`. Caddy strips `/api` to Fastify, preserves `/admin` to Admin and sends remaining requests to Storefront. Verify exact trusted Nginx and API gateway peers. |
| API | Fastify at internal port 3000, with auth, media and DB readiness. SIGTERM closes Fastify and its pool. |
| Worker | Separate Node process, PostgreSQL startup ping, initial tick and 30-second default tick interval. Runs persisted outboxes, expiry, search, media and provider jobs. It has no public HTTP port. SIGTERM clears the timer and closes its pool. |
| Frontends | Standalone Next.js at internal port 3000. Admin has the `/admin` base path. Runtime internal API URLs serve server fetches. Browser auth/API requests use the gateway. Production Next fallback rewrites point to in-container localhost. |
| Persistence | Private rootless Podman/Quadlet network. PostgreSQL 18 persists at `/var/lib/postgresql`. For local media, API and Worker must share the verified `/app/var/media` mount and scoped ownership. App, Worker and DB ports stay private. |
| Compose | `compose.yaml` is local development. `compose.staging.yaml` models topology with migration → Owner/bootstrap → seed → app dependencies and declares only a PostgreSQL volume. Ordinary VPS rollout uses the scoped executor and skips bootstrap/seed. |
| CI and GHCR | CircleCI runs nonpublishing Checkout validation on main before the main-only publisher builds four images, runs migration/fresh/upgrade/module/API gates and emits immutable refs plus a scratch release image and artifact. The ready marker is conditional on the commit remaining remote main. The legacy manual GitHub workflow pins a different commit. |
| Existing rollout path | Rootless status/plan/apply/verify, a separate migration script, and a locked maintenance `cutover` path. A separately installed user timer can deploy a ready marker with zero pending migrations. Verify its actual state and hold it under a separately approved controlled rollout before publication. |

Publication of the exact candidate through the normal main-only workflow requires main at that exact approved SHA. Any packaging change or replacement SHA requires requalification. [Deployment strategy](development-deployment-strategy.md) · [CircleCI](../../.circleci/config.yml) · [Publisher](../../scripts/ci-publish-staging-images.sh) · [Caddy](../../infrastructure/caddy/Caddyfile) · [Operator deploy](phase-05-operator-staging-deploy.md) · [Auto-deploy](phase-07-auto-staging-deploy.md).

## D. Linux image qualification

| Service | Dockerfile under `infrastructure/docker/` | Build and runtime | Local image size |
| --- | --- | --- | ---: |
| API | `Dockerfile.api` | Passed. Fastify API, Maevelle package 0.0.0, live/ready, DB-backed discovery, Better Auth, restart. | 1,327,425,416 B |
| Worker | `Dockerfile.worker` | Passed. 0.0.0 app, database-connected isolated startup, stop/restart logs. | 1,320,864,694 B |
| Admin | `Dockerfile.admin` | Passed. Standalone Next.js 16.4.6, HTML and static asset routing, login and protected redirect, restart. | 1,394,765,944 B |
| Storefront | `Dockerfile.storefront` | Passed. Standalone Next.js 16.4.6, HTML and static assets, public discovery and restart. | 1,354,631,100 B |

All images used Linux AMD64 on Docker Desktop 29.8.2, Buildx 0.37.2. Each ran as UID 1001. Confirm actual VPS architecture and Podman/OCI compatibility. Local image IDs, index/platform/config digests and creation timestamps are in the [proposed manifest](storefront-discovery-phase-10-release.json).

The lab used the checked-in Caddyfile on an internal Docker network, with no published ports, disposable PostgreSQL 18.7 and ephemeral media paths. Worker had no default route. Email/SMS were disabled, provider credentials absent and all data synthetic. The gateway served liveness/readiness, discovery and commerce page loads, denied the draft PDP, served hashed chunks and completed synthetic Owner sign-in/session and privacy API round trips. API and Worker stopped with exit 0 and shutdown logs. Next processes accepted SIGTERM and exited 143 without OOM. The gateway briefly returned 502 while API restarted. Readiness requires all three HTTP surfaces. In-flight drain was not exercised. The six disposable lab containers, anonymous lab data volume and internal network were removed after verification. The four local images and build metadata were retained.

## E. Dependency and security checks

- Node v24.22.3 in the final images. Corepack downloaded and used pinned pnpm 11.19.0 for frozen workspace install. Both standalone entrypoints resolve Next 16.4.6 and its actual peers resolve React/React DOM 19.2.8. The production dependency audit found zero advisories across 510 dependencies including optional packages. A base OS and full runtime CVE scan was not run.
- Buildx provenance recorded `node:24-bookworm-slim` index `sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54`. Linux AMD64 resolved `sha256:0e2646ab57e77b7a384a0cb59b6815b182c77e1f9c3ba36bd8435bd9c4e6680e`, created `2026-11-11T18:43:08.365736666Z`. A reviewed release-only pin can use this platform digest for both Node stages of every Dockerfile, or the publisher can verify identical resolution before publication. Bit-for-bit reproduction across independent builders was not exercised.
- Source architecture, secrets and hardening checks passed. Hardening covered 1,996 sources, 684 Admin handlers and 92 API route modules. Targeted final `/app` inspection found no suspicious dotenv, Git, SSH, key or local database filenames and no high-confidence credential literals in scanned non-vendor text. Archive and ignore rules excluded developer dependencies, caches and local environment files. This was a targeted inspection.
- **Artifact exclusion failed.** The API contains 116 and Worker 86 project paths matching test/fixture patterns. Both Dockerfiles copy entire app/package trees, and API explicitly copies the migration-policy test. Both frontend Dockerfiles also copy root workspace dependencies to accommodate tracing. A focused packaging review should retain the existing Dockerfiles, move source tests/fixtures and the CI policy test into a CI-only target, keep runtime exports and the staging migration validator with its baseline/source files, and requalify final images. No Dockerfile edits were made.

## F. Database and migration readiness

The final local ledger was 78 applied, zero pending. The 51 immutable entries end at `3202_messaging_performance`. The compiled CLI applied `3227_checkout_delivery_areas`, `3228_catalog_category_paths`, then `3229_catalog_merchandising`. The existing clean-install test and all 27 populated post-baseline upgrade cases passed. The migrator requires PostgreSQL 18 or later. Exact VPS version/ledger still need verification.

3229 extends Catalog with first-publication tracking, collection snapshots and reserved handles, rankings and homepage sections. It copies eligible active collection data into baseline snapshot rows without public directory publication. Legacy product publication time remains unknown. The down migration explicitly refuses. Candidate catalog and merchandising reads require the new schema. API readiness only checks connectivity. Worker can start with a DB ping and processes Catalog imports and search outbox work. Its full workload against pre-3229 or an older rollback schema was not qualified. Treat 3229 as required for the coordinated release.

The SQL retains existing relations, but legacy Catalog writers can mutate authoring structures independently of publication snapshots. Pause them, including external import writers, before migrating. Keep them offline until the compatible set is active. Compare the actual ledger prefix and schema with the target, review every pending migration and prove the exact prior release against the post-migration ledger before relying on rollback. [Migration tooling](phase-02-migration-tooling.md) · [3229](../../packages/database/src/migrations/3229_catalog_merchandising.ts).

## G. Staging inventory

Current staging inspection was **Not Run**. Historical notes name `maevelle-staging.duckdns.org`, shared Nginx and the private Caddy listener. Treat those as lookup leads. After read-only access is explicitly approved, capture the following privately.

| Area | Required current evidence |
| --- | --- |
| Public network | Provisioned hostname, A/AAAA answers, certificate SAN/chain/expiry, canonical redirects, Nginx and Caddy versions/routing/trust, listener bindings and ingress headers. |
| Release | Full deployed SHA, four immutable image refs, Podman/Quadlet unit and actual image match, current/previous verified manifests, unit health and timer/checker state. |
| Data | Database identity/version and clients, exact ledger/schema, extension support, DB roles/pools, volumes, API and Worker media mappings/ACLs and configured media backend. |
| Auth/config | HTTPS origin, trusted origins, callback origins, cookies, storefront tenant, internal API and media origins, protected secret presence, modes and custody. |
| Capacity/visibility | CPU architecture and caps, available memory, swap/disk, image-pull space, database/media/backup headroom, journal retention, health/alerting and recent errors. |
| Recovery | Off-host backups, coordinated restore evidence, recovery point, last compatible images and whether VPS snapshots/provider backups actually exist. |

Use existing operator `status` and recovery inventory interfaces. Operator `plan` can transfer manifest metadata, and `verify` can update release records, so use strictly read-only commands for initial inventory. [Recovery inventory](../staging-recovery-inventory.md).

## H. Backups and recovery

**Blocked.** A recent coordinated recovery set, off-host readback, restore proof, snapshot/automatic backup status and schema-compatible prior deployment are unconfirmed. The existing backup tool supports an online DB-only checkpoint and a coordinated capture that stops scoped API/Worker writers for matching PostgreSQL and media. Check shared media mount, explicit staging sentinel, private off-host destination and recoverable encryption-key custody. Record matching release, ledger, set ID, timestamps, checksums/sizes, recovery point and operator. Keep VPS snapshots as supplementary recovery evidence.

For an authorized isolated rehearsal, fetch the off-host set, verify integrity and decrypt it, restore PostgreSQL with supported tools and restore media into disposable targets. Validate ledger, roles/extensions, representative Catalog and commerce data, auth dependencies, media references and pinned images. Record restore ID, time and potential data loss. Retain protected auth/crypto configuration and Owner MFA recovery separately. [Backup runbook](../staging-recovery-backup.md) · [PostgreSQL SQL dump guidance](https://www.postgresql.org/docs/18/backup-dump.html).

An image rollback retains newer SQL. The current executor rejects a prior manifest with a shorter ledger, even if an older query happens to work. Verify the exact previous images and writer semantics against the retained schema and record an operator-supported rollback path. If compatibility cannot be proved, keep writers quiesced and use reviewed forward repair. A separately authorized coordinated restore may lose changes after the recovery point and requires reconciliation before traffic resumes.

## I. Deployment sequence for an authorized window

| Stage | Procedure and stop condition |
| --- | --- |
| A · Inventory | Close runtime packaging findings and approve the exact resulting source. Inspect staging identity, running digests, ledger, ingress, capacity and timer/checker. Hold auto-deploy for a controlled rollout before publishing any ready marker. |
| B · Backup | Verify coordinated DB/media off-host readback and isolated restore. Record the recent pre-change recovery point, matching current manifest, ledger and approved maintenance window. Stop if recoverability is unproven. |
| C · Migration decision | Fetch four published digests and the version-1 manifest from the approved CircleCI artifact. Compare all target migrations with the exact live prefix. Use image-only apply for zero pending after compatibility review. For pending migrations, confirm the installed locked cutover procedure and a valid prefix. Stop on missing/gapped/extra ledger or schema drift. |
| D · Writer cutover | Suspend intake and any separate Catalog/import writers. Verify auto-deploy timer/checker inactive. The existing `staging-deploy.py cutover --release <published-release.json> --confirm <full-sha>` requires a verified running release that matches the current ledger, four changed images and pending migrations. It validates/pulls source-matched images, stops Worker, Storefront, Admin and API, runs the pinned API migration once and verifies the full ledger under the shared lock. If installed tooling lacks cutover, review the existing one-shot `staging-migrate.sh status/preflight/apply` with equivalent quiescence and serialization. Stop and retain evidence on failure. |
| E · Application rollout | Update only scoped app Quadlets. Start API → Admin → Storefront → Worker with per-unit checking. Existing image-only deployment coordinates all four when API/Worker changes. Keep the DB, Caddy, shared Nginx, other sites and volumes outside application replacement. |
| F · Health | Verify expected image refs/ledger, DB readiness, frontend HTML and hashed assets, Worker startup/queue health and restart state. Hold traffic until the stack is healthy. |
| G · Acceptance | Run J–O on the approved HTTPS hostname with isolated accounts and fixtures. Record source, digests, schema, settings, operator, times and acceptance results. |
| H · Recovery | Retain current/previous manifests, attempt records, recovery-set IDs and scoped logs. Stop and choose verified compatible rollback, forward repair or separately authorized coordinated restore. Re-enable scoped automation after reviewing its pending candidate and status. |

[Host executor](../../scripts/staging/execute.py) · [Migration command](../../scripts/staging-migrate.sh).

## J. HTTPS, ingress and cookies

1. Resolve A/AAAA against the intended host. Verify certificate chain/SAN/expiry and HTTP→HTTPS canonical redirects. From desktop and mobile check there are no mixed-content assets, broken static chunks or insecure product-image origins. Confirm Nginx forwards only to the intended private Caddy listener and untrusted forwarding headers cannot spoof client identity or HTTPS.
2. Run `STAGING_BASE_URL=<approved HTTPS origin> node scripts/staging-smoke.mjs`. Independently verify `/api/health/live`, `/api/health/ready`, `/admin/login`, both hashed asset prefixes and sitemap. Check security and cache headers at the externally served endpoint.
3. Align `BETTER_AUTH_URL`, `AUTH_TRUSTED_ORIGINS` and `STOREFRONT_BASE_URL` with the canonical HTTPS origin. Caddy should strip the `/api` prefix once for `/api/auth/*`. Test trusted callbacks and return destinations, login/logout, organization switching, expired/revoked sessions and 2FA using test accounts.
4. Inspect cookies for Secure, HttpOnly, intended SameSite, path/domain and expiry. Verify private/no-store on Admin authorization-sensitive pages and APIs through both proxies. Check API CSP, content-type/frame protection and applicable TLS/HSTS behavior.
5. Verify active aliases redirect permanently, withdrawn handles return 404, sitemap freshness, media origins and mutable discovery reads with no-store.

## K. CSP and Admin security

The checked-in Caddyfile sets no HTML CSP. Fastify sets a restrictive API CSP. The Phase 08 scanner approves the exact static theme declarations and sink. The rendered Linux Admin login script hashes to `'sha256-jybUAJIvSkM0rjkuA703yb/JbIhMKV4UP7x8ewnapNY='`. Before using the hash in `script-src`, recompute it from staged HTML and test a reviewed report-only policy on login, 2FA, denial and private pages. Check initial theme, dark/light persistence, hydration and navigation. Next framework inline scripts require separate coverage. An app-aware per-request nonce on dynamic Admin routes is an option if a stricter policy is needed. Keep broad `unsafe-inline` and analytics origins out of a new policy. [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy).

Phase 09 observed a signed-in low-capability denial document at HTTP 200, with private/no-store, noindex and no private workspace content. The protected API returned 403. Preserve that behavior and monitor the document outcome and API separately. Phase 10 confirmed local Linux unauthenticated redirect, synthetic sign-in/session and rendered theme bytes. Staging must additionally verify denied direct API access, cross-organization enforcement, 2FA and secure HTTPS cookies.

## L. Analytics privacy

The build used no provider arguments. The Storefront Dockerfile defines none. A targeted scan of 56 deployed client static files found zero GA4/GTM or Meta initialization-ID hits, including the fixture Meta value. The running privacy API kept `externalDispatchEnabled: false` before and after analytics and advertising were both granted. No source policy or build configuration changed. Phase 09 previously captured zero external provider requests in Chromium. The Phase 10 HTTP test did not repeat the browser capture.

Keep GA4/GTM/Meta public IDs and debug variables unset. Next public values are baked at build time. Maintain first-party measurement, independent consent, sanitized route/referrer/search values and zero browser Purchase. Stage a browser network capture across grant, denial, expiry and withdrawal. Expect zero Google/Meta script or beacon requests. Any future GA4/GTM/Pixel/CAPI activation requires separate authorization.

## M. Functional acceptance

Use approved synthetic products, collections, an alias, variants, categories, scheduled prices, media and test identities.

- **Admin merchandising:** Create, reorder and preview collections, publish and withdraw, rename and follow the alias. Test Shop/category rankings, explicit-sort precedence, homepage sections, fallback and published-empty layouts, version conflict recovery and permissions.
- **Storefront discovery:** Homepage, Shop All, nested categories, Search with matches and zero results, collections, New Arrivals, Sale entry/exit dates, filters including same-variant matching, sorts, pagination/history, PDP direct navigation, imagery, variant prices and availability.
- **Publication and SEO:** Withdraw products and collections, then check both old and canonical URLs, sitemap changes, permanent redirects prior to withdrawal, correct 404, draft/alias exclusion, canonical tags, noindex for Search/filtered pages and no-store freshness.
- **Commerce:** Guest and signed-in Wishlist, cart handoff, Buy Now, guest and account checkout, COD, manual claim, private order status and retry/replay. Check authoritative pricing and stock, inventory changes, claim authorization and no live payment/provider effects.
- **Security and privacy:** Admin 2FA, restricted membership, cross-organization isolation, private draft exclusion, session/cookie/cache rules, CSP, independent consent and no provider dispatch or browser Purchase.

## N. Mobile and performance acceptance

Use physical iPhone Safari and Android Chrome alongside tablet and narrow viewport checks. Cover portrait/landscape, native keyboard, safe areas, overlay containment, background scrolling, page navigation, responsive product grids, image layout stability and checkout form validation/recovery. Record devices, OS/browser versions and defects.

Local near-idle snapshots were API ~305 MiB, Worker ~94 MiB, Admin ~83 MiB, Storefront ~78 MiB, PostgreSQL ~89 MiB and Caddy ~16 MiB on a 12-CPU, 7.63-GiB Docker VM. App trees were about 36.7 MB Admin and 6.2 MB Storefront, with ~659.5 MB in each root dependency tree. Check the actual VPS budget for simultaneous image unpack/recovery, app RSS, PostgreSQL work and pool limits, backup staging and media. Default pool maximum is 10 per API/Worker process. The Worker tick runs multiple bounded processors sharing its pool.

On staging, exercise cold start, representative browse/search/filter/sitemap/PDP/Cart traffic, Admin publication and outbox load with real-media sizes and throttled phones. Measure throughput, p50/p95/p99, 5xx, TTFB, LCP, INP, CLS, CPU/RSS/swap, locks, pool pressure, queue age and media errors. Use an agreed baseline and budgets. Preserve the existing three-request homepage section cap and check publication-revision retry and no-store effects under load. This phase produced no production Core Web Vitals or VPS load measurements.

## O. Monitoring and observability

- Use rootless systemd/Podman and the existing release logs. Check application image refs, health, restarts/OOM, Caddy/Nginx errors, API liveness/readiness, frontend HTML/paths/hashed assets and auth/session probes.
- Correlate Pino API requests by ID and route. Watch unusual 401/403/404, cross-tenant denials, discovery and homepage latency/errors, payment/checkout failures, image 404/5xx, ingress rejections and connection errors. Check redaction across proxy and app logs.
- Verify Worker start/tick/queue progress, audit/outbox age, retries/dead letters. Check PostgreSQL pool saturation and lock waits, disk, memory and media. Review `current.json`, `previous.json`, last attempt, migration ledger, backup references and failure logs. Target monitoring availability and thresholds still need inventory.

## P. Proposed release manifest and reproduction

[Machine-readable proposed release manifest](storefront-discovery-phase-10-release.json). It follows existing version-1 service/revision/schema naming with local extensions and `status: proposed`. The published validator is expected to reject it. Registry and target values require publication and live verification respectively. Local image inspection IDs may be OCI index digests with Docker Desktop's containerd-backed store.

Repeat from the candidate's Git objects on Linux:

```bash
set -euo pipefail
sha=f8f3ccfedd0c1748c80b4742fbe50972330c245b
lab=$(mktemp -d)
mkdir "$lab/context"
git -c core.autocrlf=false -c core.eol=lf archive "$sha" | tar -xf - -C "$lab/context"
cd "$lab/context"
printf '%s  pnpm-lock.yaml\n' 8729dd9d72b73ff2325b71e04748d501c8f88b147f2bbf8be2d6cd1363a62304 | sha256sum -c -
for service in api worker admin storefront; do
  docker buildx build --pull --load --platform linux/amd64 --progress plain \
    --metadata-file "$lab/build-$service.json" \
    --label "org.opencontainers.image.revision=$sha" \
    -f "infrastructure/docker/Dockerfile.$service" -t "maevelle-phase10/$service:f8f3ccfe" .
done
```

Compare base materials, platform and label before comparing final digests. The commands use the checked-in Dockerfiles without provider arguments, secret mounts, publisher invocation or registry uploads. [Buildx metadata reference](https://docs.docker.com/reference/cli/docker/buildx/build/).

Reproduce local schema gates with the project's existing API-image commands in `scripts/ci-publish-staging-images.sh`. Run only the verification steps against a new internal Docker network and a disposable PostgreSQL 18 container named `maevelle-ci-pg-<12 hex>` with dedicated `maevelle_ci` and `maevelle_test` databases. Run the final API image's history script and tests, the targeted fresh Vitest migration test, `upgrade-test-cli.js` with `UPGRADE_TEST_ALLOW=1`, and the compiled `migrate-cli.js` and its `--status` check. For runtime smoke, attach the four apps and checked-in Caddyfile to that network with aliases `api`, `worker`, `admin`, `storefront`, `gateway`. Set the runtime URLs in the manifest and use the API-only Owner/bootstrap and seed commands solely for the disposable fixture. Run gateway health, auth, discovery/private draft, asset and consent HTTP probes from inside that isolated network. Avoid running the CI publisher itself.

## Q. Executed verification

| Gate | Status |
| --- | --- |
| Immutable source, byte-identical archive, inventories, lockfile and worktree protection | Passed |
| Linux AMD64 builds and frozen install for four images | Passed |
| Finished entrypoints, UID, framework/peer versions | Passed |
| Source hardening/architecture/secrets, frozen-lockfile production audit, targeted final-image credential scan | Passed |
| API/Worker test and fixture exclusion | Failed |
| Registry, five migration-policy tests, fresh install and 27 populated upgrade cases | Passed |
| Isolated gateway smoke, DB readiness, Worker startup, HTTP auth session, public discovery and assets | Passed |
| Stop/restart and eventual HTTP readiness | Passed. A transient API 502 and Next.js SIGTERM exit 143 were observed. |
| Disabled-provider bundle scan and server false after both consent grants | Passed |
| Base OS/full runtime CVE, in-flight drain, rollback-image compatibility | Not Run |
| Staging read-only inventory, TLS/ingress/CSP, approved live recovery evidence | Not Run |
| Staged functional commerce, physical devices, signed-in Wishlist, real media/load, browser vendor capture | Not Run |
| Authorization and prerequisites to change staging | Blocked |

The initial privacy probe used the wrong response field. It passed on the corrected `effectiveDecision` check. The restart probe was widened from Storefront readiness to all three HTTP services after seeing a startup 502. The dependency probe was corrected to resolve React peers through Next's actual pnpm resolution. The hardening scan passed after installing the frozen dependencies in the isolated worktree.

## R. Remaining risks

| Priority | Required disposition |
| --- | --- |
| P0 | No critical local failure identified in the executed scope. |
| P1 | Trim API and Worker runtime test/fixture content, then requalify the exact approved candidate. |
| P1 | Inspect live staging, confirm compatible ledgers and writer cutover, validate the coordinated off-host recovery set and prior-image rollback path. |
| P1 | Confirm capacity, real registry identities, current timer and TLS/ingress/auth/CSP, and complete staged real-media, mobile, privacy and commerce acceptance. |
| P2 | Keep Admin document denial and API 403 distinct in monitoring. Verify in-flight request handling against the maintenance stop budget. |

## S. Staging go/no-go

**Blocked.** Resolve runtime artifact exclusion, verify staging identity/ledger and writer coordination, find a compatible rollback path and prove recovery from an off-host coordinated PostgreSQL/media backup. Publication and rollout also need owner authorization.

## T. Final verdict

**Phase 10 partially complete.** Local Linux build, runtime, security and migration qualification are recorded along with the failed packaging gate and the future staging checks. Application source and deployment tooling remain at the approved revision. No merge, push, image publication, provider activation or staging/production operation took place.
