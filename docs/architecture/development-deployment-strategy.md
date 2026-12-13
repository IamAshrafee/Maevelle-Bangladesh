# Development deployment strategy (Phase 00 audit)

The VPS staging environment described here was retired on December 13, 2026.
See the [staging archive](../historical/staging/README.md) for the current
repository commands and decommissioning record.

Status: architecture decision and repository audit, 2026-10-27. No deployment automation, database operation, or VPS inspection was performed in this phase. This document governs development staging; it is not production launch approval. The user reports that release `ccd405c1e6fa8c827307977b947a4a3dbce859f5` is running on the VPS. Treat its exact host state as unverified until a read-only operator audit.

Phase 01 update: the supplied VPS migration ledger and schema-only dump were compared with a disposable local replay of that exact commit. All 51 names matched, and the schema dumps matched after removing only pg_dump restriction tokens. Historical migration-file edits are confirmed, but structural drift was **not observed** in the supplied VPS snapshot. See [the Phase 01 compatibility audit](phase-01-staging-compatibility-audit.md). The user-verified Quadlet/volume/network inventory narrows host uncertainty; actual unit configuration, ownership/ACLs, backup recovery and future upgrade behavior still need verification before automation is activated.

## 1. Current architecture and evidence

| Area | Repository evidence | Assessment |
| --- | --- | --- |
| Monorepo | Root `package.json`, `pnpm-workspace.yaml`; Node 24, pnpm 11, TypeScript; four app packages | Established |
| Images | Four `infrastructure/docker/Dockerfile.*` files use Node 24, non-root runtime users, compiled API/Worker and Next standalone outputs | Build path exists; image size and service-specific change detection are not addressed |
| CI and registry | `.circleci/config.yml` runs `scripts/ci-publish-staging-images.sh` on `main`; it builds all four images, checks module loading/Next files, migrates a disposable PostgreSQL 18 and starts API, then pushes GHCR `staging-<12-char SHA>` tags | Working candidate path; no digest manifest, upgrade-from-prior-schema test, deploy job, or full test gate in this script |
| Other image publisher | `.github/workflows/maevelle-staging-images.yml` is manually dispatched and pins an older commit `dac53902...` | Legacy/parallel publisher; do not use as automatic deploy authority. Decide whether to retire after verifying registry use |
| Staging Compose | `compose.staging.yaml` defines PostgreSQL, migration, Owner bootstrap, staging seed, four apps and Caddy; `infrastructure/caddy/Caddyfile` routes `/api/*`, `/admin*`, and Storefront | Useful topology reference, not evidence of the actual rootless Podman/Quadlet host configuration |
| Host runtime | User reports Ubuntu 24.04, rootless Podman/Quadlet, private Caddy, shared Nginx, and a verified six-service staging deployment | **VPS verification required**: Quadlet files, user, network, mounts, firewall, host proxy, images, ports, and service health are not checked into this repository |
| Migrations | `packages/database/src/migrations/index.ts` explicitly registers Kysely migrations; `migrate.ts` checks PostgreSQL 18 and migrates to latest; `migrate-cli.ts` supports `--status` | Fresh migration path exists. No documented applied-migration checksum or shared-host schema reconciliation gate |
| Bootstrap/seeds | `apps/api/src/bootstrap-owner.ts`, `packages/database/src/seed/`, and `packages/database/src/staging-seed.ts`; root commands `bootstrap:owner`, `db:seed`, `seed:staging` | Initial Owner and sample data are possible. Staging seed guard is only `ALLOW_STAGING_SEED=1` plus Owner identity; stronger environment/target guard and repeatability review needed |
| Backup/recovery | `scripts/postgres-backup.mjs` supports local Docker Compose backup and isolated restore drill; root `backup:local`, `restore:drill`, `smoke:staging` | Reuse concepts; no verified Podman staging backup, off-host retention, staging restore, or release rollback command |
| Configuration | `.env.staging.example`, `packages/config/src/index.ts`; Next configs use standalone output and Admin `basePath: '/admin'` | Server env validation exists, but staging HTTPS values and build/runtime split require audit |
| Deployment tests | `packages/database/src/migrate.test.ts` covers fresh schema and rerun; seed tests cover idempotency/dry-run; `scripts/staging-smoke.mjs` checks public routes | Upgrade test and VPS acceptance are missing. The smoke script checks HTTP status, not authenticated flows or browser behavior |

The working-mode documentation in `docs/development-working-policy.md` was aligned with the migration-first policy in Phase 02. `docs/quality/release-security-audit-2026-10-26.md` warned that `0300_sizing` and `3200_messaging_core` gained SQL after introduction. Applied names do not rerun; Phase 01 compared the VPS snapshot with a fresh replay and found no structural drift at that time. Do not infer future upgrade safety from this snapshot alone.

## 2. Target workflow and responsibility split

The Admin and Storefront build scripts compile `@maevelle/contracts` before running Next.js. TypeScript reads the package’s source types, while runtime imports use its emitted JavaScript. The Docker context excludes local `dist` directories, so frontend images compile contracts from the checkout.

Developer: make a focused change, add a forward migration when schema changes, run focused local checks, commit and push. CircleCI: build and test the exact commit, test fresh install and upgrade, publish images, capture full SHA and per-image digest in a release manifest. It must not SSH to the VPS as a side effect of a push until an explicitly designed deploy gate exists. Developer invokes deployment for a selected approved manifest. VPS-side Maevelle-only scripts perform preflight, backup when required, one-time migration, selective service update, verification and release-record write. Manual authorization governs staging reset and destructive restore; a normal deploy is an operator-triggered action with clear logs.

| Conceptual command | Existing equivalent | Recommended owner and behavior |
| --- | --- | --- |
| `deploy` | No VPS command in repo | Local thin invocation passes manifest/release ID to VPS Maevelle deploy script; VPS script verifies digest, compatibility, target identity, then updates selected Quadlets |
| `status` | `db:migrate:status`, Compose `db:status`, smoke script | VPS read-only status combines current/previous release, exact digests, systemd user units, health, migration ledger, and recent errors |
| `migrate` | Database CLI, staging Compose one-shot service | VPS one-time job from target API image, serialized with a deployment lock; preflight/status before applying |
| `reset` | Local `docker compose down --volumes` only | VPS explicit staging-only recovery workflow, never CI push-triggered; independent of normal deploy |
| `seed` | `db:seed`, `seed:staging`, Owner bootstrap | VPS one-time, explicit after fresh install/reset; improve guard and deterministic synthetic dataset, keep credentials external |
| `backup` | Local Docker script | VPS scoped `pg_dump` plus media snapshot and manifest; private storage and a separately verified restore drill |
| `restore` | Local `restore:drill` only | VPS manual, destructive staging operation using selected backup, target confirmation and downtime; test first on isolated database |
| `rollback` | No command | VPS selects prior compatible image digests, no automatic database down migration; otherwise forward-fix or restore coordinated backup |

Avoid duplicating Kysely or seed logic in shell: wrappers call the existing compiled CLIs. Use one serialization lock for deploy/migrate/reset/restore. A release manifest contains source full SHA, image names and immutable digests, build result, schema compatibility notes, and creation time. The VPS records previous/current manifests and step logs outside the application containers. Use the digest for pulling; the `staging-<short SHA>` tag is a human aid, not an immutable guarantee.

Selective deployment is safe only after checking shared contracts and schema compatibility. UI-only changes may update Admin or Storefront alone. API/Worker message, schema, auth, or public contract changes may require a coordinated group update. PostgreSQL and Caddy should not be restarted just because application images changed. Stop on preflight or migration failure before changing application units; retain the failed manifest, job output, and prior running release. After partial service failure, restore compatible prior images only if they work with the migrated schema; otherwise use a forward repair.

## 3. Database lifecycle

1. **Normal development:** each schema change adds a new migration to the explicit registry. Do not edit applied files. Include data transformation when needed. Review Kysely's migration ordering, transactional behavior, and lock behavior against the actual implementation before automating the one-time job. CI constructs a fresh PostgreSQL 18 database from all checked-in migrations and upgrades a database built from the previous deployable commit; verify expected data and application startup. Keep a small prior-release fixture or build prior-release schema in CI.
2. **Before deployment:** compare VPS ledger and relevant schema objects read-only with the release baseline. Resolve any historic drift, especially the `0300`/`3200` issue, using a reviewed forward reconciliation migration or an explicitly coordinated reset. Back up and verify restore readiness before breaking migrations. Declare the last compatible app release and whether API/Worker can overlap during upgrade. Use expand/migrate/contract when overlap is required; otherwise schedule short downtime and deploy as a compatible unit.
3. **Reset:** require manual authorization, exact staging host/user/database identifiers, an explicit typed confirmation, a checked backup and media decision, a non-production environment sentinel, and a scoped Podman volume/database target. Stop Maevelle writers only; never use a broad host prune or unscoped Compose volume removal. Recreate the database, run migrations once, bootstrap organization/Owner, run deterministic synthetic seed, then verify. Record backup ID, release, and result.
4. **Rebaseline:** exceptional development operation. Inventory all environments and applied ledgers, choose coordinated resets or forward reconciliation, update migration registry/test fixtures, verify clean build and upgrade behavior, then record the new base commit. Never let a changed migration file quietly masquerade as an unapplied upgrade.

Staging data survives ordinary deployment. Staging seed is an explicit operation, not an API/Worker startup dependency. `compose.staging.yaml` currently chains `migrate -> bootstrap-owner -> seed-staging -> API/Worker`, which conflicts with this desired ordinary-deploy behavior and must be changed only in a later implementation phase. Do not treat `ALLOW_STAGING_SEED=1` alone as a safe reset or seed authorization.

Migration `3232_sizing_guide_schema_repair` reconciles the guide and product
assignment tables on databases that recorded an older version of `0300_sizing`.
Run it before starting the API on an affected database. It preserves direct
guide assignments and existing measurements. Afterward, check that a signed-in
Admin can open a product and load its sizing details.

## 4. Network, media, origins and secrets

Keep the current host topology: public HTTPS hostname -> shared Nginx vhost -> Maevelle private Caddy listener -> isolated API/Admin/Storefront; Worker and PostgreSQL remain internal. Nginx and all other sites are shared host assets and excluded from routine Maevelle deploy. Before opening access, verify actual listener binding, firewall and rootless Podman network; `compose.staging.yaml` binds Caddy to loopback. The real Quadlet binding and trusted peers still require verification. Keep DB and app ports unexposed. Any shared Nginx hostname change is a separate, reviewed host task.

Use one canonical HTTPS public origin where practical. In the verified private staging setup, `BETTER_AUTH_URL=http://127.0.0.1:18080` is the correct origin: Fastify Better Auth uses `basePath: '/auth'`, while Caddy strips the external `/api` prefix before forwarding `/api/auth/*`. `GET /api/auth/get-session` returned 200, an empty sign-in POST returned 400, and the Owner subsequently signed in. For a future hostname, use its HTTPS **origin** as `BETTER_AUTH_URL` without `/api`; configure `AUTH_TRUSTED_ORIGINS`, `STOREFRONT_BASE_URL`, Storefront organization code, OAuth/webhook callbacks, secure cookie behavior and proxy forwarding consistently. Admin and Storefront browser clients call `/api/auth/*` directly; check `/api/*` stripping, Admin `/admin` basePath, Storefront links and redirects on desktop and mobile. The config's local fallback URL contains `/api`, but the verified staging env value overrides it. Next rewrites hard-code localhost for development and should be assessed separately for build-time versus runtime use. Keep build output free of host-specific secrets; public settings baked into a Next build require a rebuild when changed.

The staging Compose file declares only a PostgreSQL volume. API Dockerfile creates `/app/var/media` in the image, and `.env.staging.example` points local media there; no persistent staging media mount is declared. Verify actual Podman media mount and backup scope before an update. Use service-specific secret files or protected environment on VPS, strict permissions, secret redaction, and no credentials in Git, manifests or CI logs. Avoid real provider effects from synthetic fixtures.

## 5. Recovery and verification

Before rollout, retain a database backup and media snapshot appropriate to the change, with release ID and timestamp. Test restore into an isolated target; do not equate a successful `pg_dump` with recoverability. Normal image rollback reads the previous manifest and compatibility note, pulls pinned digests, updates only affected Maevelle units, and verifies health. It does not undo SQL. Incompatible migrations require forward repair or downtime plus coordinated database/media restore and compatible image rollout. Preserve logs and backup IDs through failed attempts.

Deployment verification: migration status, all required user units active, API `/health/live` and `/health/ready`, worker heartbeat/queue health, public route smoke (`scripts/staging-smoke.mjs` can be reused), an authenticated Admin sign-in/session check, a Storefront browse/cart flow, and targeted behavior for changed areas. Log step timing and errors without secrets. CI and repository checks establish candidate quality; only VPS status and browser checks establish deployment success.

## 6. Implementation phases and acceptance criteria

| Phase | Work | Acceptance criteria |
| --- | --- | --- |
| 00 — audit/policy | This repository audit, root policy and architecture strategy | Only documentation changes; unresolved host facts marked; no host/database operations |
| 01 — host inventory and schema reconciliation | User-supplied VPS inventory and read-only database exports compared with `ccd405c1...`; inspect actual unit configuration separately before scripting | Ledger and structural schema match at the supplied snapshot; Quadlet configuration and ownership/ACLs remain unverified; other applications untouched |
| 02 — database discipline | New forward migration pattern, upgrade test from previous release, clean install test, controlled migration job | CI detects changed prior migration files and upgrade errors; VPS preflight detects target ledger/schema drift; both database paths pass; migration runs once with useful failure logs |
| 03 — release/deploy | CircleCI test gates, per-image digest manifest, Maevelle-only VPS deploy/status and selective update | Commit -> verified digests -> operator deploy -> exact running digests and health are visible; failed deploy stops safely; unrelated units unchanged |
| 04 — data recovery | Scoped backup, isolated restore drill, guarded reset, deterministic seed and Owner bootstrap | Backup+media restore verified; reset requires manual typed target confirmation; fresh staging rebuild is reproducible; normal push never resets |
| 05 — HTTPS/browser access | Dedicated hostname and reviewed Nginx->Caddy routing, origin/auth/callback settings, browser smoke | Valid HTTPS across devices; sign-in and cookie/session flow, `/admin`, Storefront, API and callbacks work; internal ports remain private |

Dependencies: the read-only VPS audit must precede any proposed host script or schema reconciliation; the migration drift decision precedes ordinary schema deployment; secure hostname and provider callbacks need DNS/TLS and host Nginx ownership. This roadmap is an implementation plan, not a claim that phases 01–05 are complete.
