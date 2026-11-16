# Maevelle Bangladesh Storefront Discovery Phase 11

17 November 2026 · Backend runtime artifact hardening and Linux requalification

## A. Executive summary

Phase 11 separates deployable backend images from API verification. The final API and Worker images contain their compiled workspace code, selected frozen production dependencies, and the operational files each service uses. API keeps the one-shot migration and staging bootstrap paths. CI retains the migration policy, clean-install, and populated-upgrade tests. Staging readiness still depends on target ledger, recovery, rollback, ingress and operator evidence.

## B. Source and Git integrity

Packaging source `ed029020be3a66e2944e3ce4cbd03a475a490180` directly descends from the approved runtime commit `f8f3ccfedd0c1748c80b4742fbe50972330c245b`. Phase 11 is isolated in `Maevelle-Bangladesh-phase11` on `release/storefront-discovery-phase11-packaging`. The Phase 09 review (`517017819f8df67e09cbce3eae2526fe89178742`) and Phase 10 preflight (`2df4bb3a00ad60c85f7a7ec9dbf1c314c88294c3`) were read from their Git objects and left in their original worktrees. The packaging tree was tested provisionally, committed, then used for the exact SHA-labeled builds and final checks. The lockfile blob and SHA-256 match Phase 10. See the [source and artifact inventory](storefront-discovery-phase-11-source.json) and [release proposal](storefront-discovery-phase-11-release.json).

## C. Artifact inventory

Both retained Phase 10 images were inventoried directly under `/app`, treating vendor dependency directories separately. The inventory gives every historical file match, service, originating package, media type, assessed role, representative import/CI reference and observed disposition. It also records additional fixtures that the original suffix scan missed, plus the files intentionally retained for staging operations.

| Class | Examples and production disposition |
| --- | --- |
| Unit and integration | API route/service tests, database Vitest suites and emitted JS copies from shared packages. Excluded from both final images. No project browser test files matched in the two backend images. |
| Fixture and test support | Cart, payment and whole-taka helpers, wire-fault harness, testkit and the commerce benchmark. Excluded. Some appeared as compiled JS, declarations and maps in addition to TypeScript. |
| CI-only upgrade verification | Upgrade CLI and case modules, migration-history Node test, Vitest and its configuration. The API verification stage retains them. |
| Local seeding/import tools | Generic DB seed CLI/data and Skybuy developer CLI wrappers stay in the repository and verification stage. The actual Skybuy workbook/import code remains. |
| Runtime migration and operator paths | Compiled registry and migrations stay in both backend dependency trees. API additionally keeps the compiled migrator, rule checker, canonical TypeScript migration registry/sources and immutable baseline. The staging Compose Owner/bootstrap and guarded staging seed entrypoints also stay in API. |
| Runtime code with test-like behavior | The packaged SMS provider module retains the configured mock adapter used in supported nonproduction runtime. Worker statically imports its factory and selects it through validated configuration. API and Worker keep provider adapters, native media dependencies and application data defined in production code. |

## D. API packaging correction

The Dockerfile still builds from the shared frozen workspace. Its `verify` stage keeps the complete source and tooling. The final image copies the assembled `/artifact` tree with root-owned code and a service-writable media directory. It runs `node apps/api/dist/src/server.js` as UID 1001. The published-image contract keeps `/app/scripts/check-migration-history.mjs`, `/app/packages/database/dist/src/migrate-cli.js`, and the baseline plus source tree needed by the on-host validator. No migration content changed.

## E. Worker packaging correction

The Worker uses the same assembler and root-owned layout with `node apps/worker/dist/src/server.js` as UID 1001. It retains compiled search/outbox, notification, media, expiry and external integration processor code. Packaging copies the eight declared runtime workspace packages and the reachable pnpm dependency links, including platform-appropriate native packages. It excludes API-only operational commands. Worker never requires a separate copy of the API migration integrity source assets.

The first trial showed that pnpm's frozen filtered production install still linked optional UI/testing peers into Better Auth and left unrelated packages in the shared virtual store. The assembler now traverses runtime dependencies and present peers from the service manifests. It excludes only Better Auth's optional Next/React/Vitest edges, which the backend Node/Kysely application does not use. Required backend and transitive dependencies must resolve. The final-image check also refuses standalone frontend/test tools in the backend virtual store. [Docker multi-stage builds](https://docs.docker.com/build/building/multi-stage/) · [pnpm workspace deployment behavior](https://pnpm.io/tr/11.x/cli/deploy).

## F. Migration and CI compatibility

The existing CircleCI publisher builds the four default runtime targets. Before authentication to GHCR, it builds the API verification target under a local tag and calls the artifact checker inside the two final backend images. It runs migration history against the final API filesystem, the Node policy tests and database scenarios from the verification target, and the one-shot migration and service/module/standalone checks against the final images. CI trigger, publication permissions, GHCR names, digest manifest schema and ready-marker code remain unchanged. The verification image has no publication path. The existing rootless migration and release tools keep their current file paths.

## G. AMD64 image build results

See the attached proposed manifest for all four local IDs, local OCI index and platform digests, build timestamps, sizes, Node/Next/React resolution, OCI revision label, per-Dockerfile blob and startup commands. Images were built from an LF-normalized Git archive with the original frozen lockfile, Linux AMD64 and no provider arguments, developer dependencies or private build inputs. No local digest is used as a registry reference.

| Service | Linux AMD64 local OCI image ID | UID | Runtime |
| --- | --- | ---: | --- |
| API | `sha256:9bfa51da0a37f124569b0da10267632b30befb65cdea43c98d9a3e48af7ef0c2` | 1001 | Node 24.22.3 |
| Worker | `sha256:9c3aeba54b977bd70d4d0943c49c6bef1625d44340643574763128a85ac1d57e` | 1001 | Node 24.22.3 |
| Admin | `sha256:f4b26990009499165ce406356ec389ffa52166e1e2bd230b68805abc4653af03` | 1001 | Node 24.22.3, Next 16.4.6, React/React DOM 19.2.8 |
| Storefront | `sha256:e829aefbb57e44aec1488fb5b35d7da223dd1c2438d2048a879ddaf915eea3ff` | 1001 | Node 24.22.3, Next 16.4.6, React/React DOM 19.2.8 |

All four Buildx provenance records identify the same `node:24-bookworm-slim` image index as Phase 10. The proposal specifies the AMD64 child digest. The pinned pnpm is 11.19.0. The frontend Dockerfiles were left intact.

## H. Runtime verification

The four final images ran on an internal Docker network with the checked-in Caddy routing, synthetic Owner and catalog fixture, disposable DB and ephemeral local media paths. Only Caddy was available on a loopback port. API/Worker were not attached to the browser-facing bridge. Worker had no default route. Email/SMS were disabled, and no real provider credentials or queues were supplied.

- API liveness, readiness, public discovery and merchandising worked through Caddy. The draft scarf returned 404, while Shop All showed the published synthetic Kurti. Better Auth sign-in and authenticated session retrieval passed. The final API also ran the migration validator, migration and status, Owner bootstrap, and guarded staging seed.
- Worker initialized against PostgreSQL and processed nine synthetic search outbox receipts. Both backend image entrypoint import graphs and native Sharp PNG transformation passed. The backend processes exited zero on SIGTERM and passed full gateway smoke after restart. The test exercised this search workload, not populated real media, courier or external-provider queues.
- Admin returned its login page and static chunk, redirected unauthenticated merchandising access and rendered the reviewed inline theme bytes. Storefront rendered homepage, shop, search, category, collection, automatic merchandising, Cart/Checkout routes and sitemap. These checks establish application compatibility, not staging commerce or authorization acceptance.

## I. Database verification

Disposable PostgreSQL 18.7 successfully exercised the final API history validator with 78 registered migrations and the same 51 immutable baseline files. The API verification target ran five policy tests, a fresh-database Vitest case with safe rerun, and 27 populated post-baseline upgrade cases. The final API also migrated a separate empty lab schema and reported `78 applied, 0 pending` through `3229_catalog_merchandising`. Registry and SQL remained byte-identical to the approved source.

## J. Security verification

Source architecture, secrets and hardening scans passed. Hardening covered 1,997 source files and 684 Admin handlers in 92 route modules. The production lock audit reported zero advisories across 510 entries including optional dependencies. Artifact inspection verified UID 1001, root-owned project files, allowed runtime layout, required module links, no project credential filenames and no high-confidence credential text in the scanned project files. Admin/Storefront passed targeted artifact checks.

OCI layer scans found zero project test paths, credential-like filenames or whiteouts under the backend app roots. The release stages copy only the prepared app tree. Two archives shipped by the pinned upstream `thread-stream@4.2.0` package are listed in the inventory. They remain part of the unmodified upstream distribution, outside the project artifact and project-test gate. Each ZIP contained one member and neither member name matched a credential-file pattern. The scan did not provide a full vendor asset or base OS CVE assessment.

## K. Packaging exclusion gate

| Image | Phase 10 project matches | Phase 11 project matches | Project files before → after |
| --- | ---: | ---: | ---: |
| API | 116 | 0 | 2,616 → 522 |
| Worker | 86 | 0 | 2,097 → 342 |
| Admin | 0 | 0 | Build path unchanged |
| Storefront | 0 | 0 | Build path unchanged |

The exact CI checker passed on both final backend filesystems. It rejected a disposable negative control that mounted a test JS file inside the API compiled tree. The preserved API migration/audit and guarded operator files are explicitly classified in the inventory. Vendor test assets remain managed as part of the audited package distributions.

## L. CI/CD readiness

Bash syntax, the three existing release manifest tests and all relocated migration commands were exercised without invoking the publisher. The API verification target worked on the pinned Linux build. The runtime artifact checker was executed from stdin inside both final backend images using the same entrypoint as CI. The manifest tests used synthetic push logs. CircleCI orchestration, GHCR login/push, published digest resolution, ready-marker emission, and the VPS timer were not executed.

## M. Privacy and analytics

The disabled-provider Storefront used no provider build arguments. A scan of 56 client static assets found zero provider-ID matches. The real local API returned `externalDispatchEnabled: false` before and after both independent grants. In the in-app browser, the synthetic storefront rendered Shop All, both preferences were saved, and no provider script or matching browser error was observed. The browser-only lab gateway used a temporary policy blocking third-party script, image and connection requests. That policy is separate from the checked-in ingress. The automatic approval check rejected the standalone headless CDP launch with a policy block, so a full provider-request wire capture was not run. Fifty-three focused analytics tests passed, including the Meta browser Purchase prohibition. A purchase journey and live analytics were out of scope.

## N. Files changed

- `infrastructure/docker/Dockerfile.api` adds a production dependency install, explicit verification stage and final artifact copy.
- `infrastructure/docker/Dockerfile.worker` adds the production dependency install and final artifact copy.
- `scripts/release/backend-artifact.mjs` assembles the backend dependency and compiled-code set and inspects actual runtime filesystems.
- `scripts/ci-publish-staging-images.sh` keeps the validation sequence while moving source-based database suites to the API verification target and adding final-runtime exclusion checks.
- The report and two Phase 11 JSON documents record the qualification and proposed release. The Phase 09 and Phase 10 handoffs remain in their original revisions.

## O. Verification

| Check | Result |
| --- | --- |
| Canonical archive vs. all 2,869 Git blobs, runtime source ancestry and lockfile | Passed |
| Four final Linux AMD64 builds, frozen pnpm and frontend framework resolution | Passed |
| Actual backend project exclusion and injected test-file negative control | Passed |
| Runtime module and native media import, root/nonroot layout, gateway, API/Worker shutdown and restart | Passed |
| Final API migration validator and CLI, 5 policy tests, fresh test and 27 populated upgrades | Passed |
| Bash syntax and 3 release-manifest tests | Passed |
| Source architecture/hardening/secrets, final artifact credential checks and production lock audit | Passed |
| Privacy API, local UI with outbound browser policy, provider bundle scan and 53 focused analytics tests | Passed |
| Initial filtered-only pnpm attempt | Failed, then corrected. The final backend graph excludes accidental UI/test peers. |
| Full browser wire capture, real provider jobs, full runtime/base OS CVE audit, CircleCI orchestration and GHCR | Not Run |
| Live ledger, rollback compatibility, backups/restore, target ingress and physical devices | Not Run |
| Staging deployment | Blocked |

## P. Image comparison

Docker-reported sizes in bytes from the retained Phase 10 and final Phase 11 images.

| Image | Before | After | Difference |
| --- | ---: | ---: | ---: |
| API | 1,327,425,416 | 502,758,047 | −824,667,369 (~62.1%) |
| Worker | 1,320,864,694 | 458,753,407 | −862,111,287 (~65.3%) |
| Admin | 1,394,765,944 | 1,394,765,763 | −181 |
| Storefront | 1,354,631,100 | 1,354,630,363 | −737 |

The backend size changes combine the narrower workspace artifacts and selected dependency graphs. Frontend differences are build variation. No production performance was measured.

## Q. Proposed release manifest

The [Phase 11 proposal](storefront-discovery-phase-11-release.json) records the source SHA and parent, lockfile and Dockerfile identity, local image digests and configuration, runtime requirements, local tests and unresolved environment values. It has `status: proposed` and null registry digest/reference fields. The operator still requires the established published manifest generated by the authorized CircleCI flow.

For a repeat build, archive `ed029020be3a66e2944e3ce4cbd03a475a490180` with `git -c core.autocrlf=false -c core.eol=lf archive`, verify the lockfile from the manifest and use `docker buildx build --platform linux/amd64 --pull --load --metadata-file <file>` with the listed Dockerfile, local tag and full `org.opencontainers.image.revision` label. Select `--target verify` only for the local API test image. Run the checked-in publisher's individual verification commands against disposable PostgreSQL and locally tagged images. Keep the publish and ready-marker steps outside local qualification.

## R. Remaining operational blockers

Current staging image/CPU/DB inventory, live ledger and cutover scope, compatible prior images, current auto-deploy timer state, off-host coordinated DB/media backup with readback and isolated restore, rollback/forward-repair, HTTPS and auth callback/cookie trust, CSP, VPS capacity and physical-device acceptance all remain pending. If 3229 is pending, verify every ledger entry and quiesce the old Catalog writers during the authorized cutover. The Phase 10 procedure remains the environment handoff. No application rollback automatically reverses migrations.

## S. Staging readiness

**Locally packaging-qualified, staging prerequisites pending.** The specific Phase 10 project test and fixture failure is closed. Neither registry publication nor a staging change is qualified or authorized by this report.

## T. Final verdict

**Phase 11 complete with environment prerequisites pending.** Phase 11 was committed only on the isolated branch. The disposable app/DB containers, lab volume and networks were removed. Final images and local verification records were retained. No main merge, push, image publication, ready marker, provider activation, shared database operation or VPS access occurred.
