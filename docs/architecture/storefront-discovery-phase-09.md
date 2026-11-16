# Maevelle Bangladesh Storefront Discovery Phase 09

17 November 2026 · Controlled source consolidation and release-source handoff

## A. Executive summary

Controlled consolidation succeeded on `integration/storefront-discovery-phase09-review`. The branch starts from the current main commit and carries the reviewed Phase 04 through 08 source. The consolidated application and lockfile match the reviewed Phase 08 Git tree. The local verification rerun passed 462 tests in 56 files, both production builds, both standalone browser probes and the production dependency audit. The candidate is ready for owner review. Staging acceptance remains pending.

## B. Git preflight

| Worktree directory | Branch at preflight | HEAD | Index and working state |
| --- | --- | --- | --- |
| `Maevelle-Bangladesh` | `main` | `02df7dfebdfef5753b52cdd8ee3582aaca011406` | Empty index. 4 modified and 29 untracked paths |
| `Maevelle-Bangladesh-phase06` | `integration/storefront-discovery-phase07` | `86cc6872e38c1b0295e4c124faaa700a364f999f` | Clean |
| `Maevelle-Bangladesh-phase07` | `Admin-v2-and-Storefront-V2-Gemini` | `4ba7276bb23de05aeb83581ec8932de940866c89` | Clean. Outside the approved source set |

The Phase 06 branch ref, `feat/storefront-discovery-phase06-analytics`, still resolves to `62aec287186604b6246f6d60a9c7a76e28063ecb`. It had no checked-out worktree at preflight. The directory names had changed roles since Phase 08, so provenance was tied to refs and immutable objects. The common ancestor was `a9b27c7adff37a6f975e09c159cdbba94366288c`. Main had one Phase 05 commit above it and the integration history had the Phase 07 and Phase 08 commits. The 33 dirty main paths were read and hashed. All original worktrees retained their observed heads and content.

## C. Consolidation strategy

Created `D:/Projects FINAL/Web Development/Nextjs/Maevelle-Bangladesh-phase09` from the exact main HEAD. Compared main's additions with the reviewed Phase 08 tree against the common base. All 28 paths from the Phase 05 main commit were accounted for. Twenty-three already matched the reviewed tree, and five contained audited Phase 07 updates. A merge simulation showed conflicts confined to those same five paths. The review worktree received the exact `git diff --binary --full-index --no-renames` from main to Phase 08, with `git apply --check --index` before application. The staged tree matched the full Phase 08 Git tree `53679c3d65a8f1a9472872ece82e88e87d87dfdf` before the Phase 09 documents. This preserved main ancestry and transferred each implementation once.

## D. Source provenance

- Phase 03 and prior work remain inherited from the common base. That includes tenant-aware discovery, publication authority and the migration ledger.
- Main's dirty Phase 04/resume input included 31 Admin files, the Phase 04 report and the resume note. The 32 Phase 04 paths match the reviewed Phase 07 copy after Git normalization. The note was intentionally updated through Phases 07, 08 and 09. The original worktree remains intact.
- The Phase 05 commit was already the parent baseline. Its 23 matching paths were retained by construction.
- All 50 paths in the Phase 06 branch commit were mapped to the Phase 07 manifest. Phase 07 intentionally changed the Search and navigation trackers during integration.
- Phase 07 recorded 113 changed paths, including 111 inventoried source entries and the two Phase 07 documents. Phase 08 was already committed and supplied ten changes, including the security patch, report and inventory.

## E. Conflict resolution

| Overlapping Phase 05 path | Reviewed Phase 07 changes retained |
| --- | --- |
| `apps/storefront/app/sitemap.ts` | Canonical PDP enumeration with bounded, no-store paging |
| `apps/storefront/features/catalog/components/catalog-browser.tsx` | Resolved listing context, offsets and single Search owner |
| `apps/storefront/features/catalog/components/product-grid.tsx` | Headless tracking through the canonical grid |
| `apps/storefront/features/merchandising/components/homepage-merchandising.tsx` | Stable section UUID and revision tracking on the reconciled public layout |
| `apps/storefront/features/merchandising/sitemap.test.ts` | Combined catalog and collection regression coverage |

The binary patch produced no unmerged entries. The Phase 09 resume note is the sole prior-document change from the reviewed Phase 08 tree. No source from the Gemini branch was transferred.

## F. Source integrity

The [Phase 09 source inventory](storefront-discovery-phase-09-source.json) records 122 paths with SHA-256 over Git blob bytes. It also records the original worktrees, all 33 dirty main paths and their raw hashes, all source refs, baseline and transfer path sets, the five overlaps and lockfile identity. The historical Phase 07 and Phase 08 manifests and their aggregate digests were checked and preserved.

The repository uses `* text=auto` and this Windows Git has `core.autocrlf=true`. Historical LF, CRLF and reconstructable mixed endings were compared against the recorded raw SHA-256 values. One exception is `apps/storefront/lib/analytics/events.ts`. Its historical raw hash could not be reconstructed from the normalized committed file. Its Git blob `f8c4577c258d0df59ca2ea53cf612ead8b7e3ea1` is identical in the Phase 06, Phase 07, Phase 08 and Phase 09 source trees. Phase 08 had verified the original working bytes before the later worktree move. The Phase 09 record leaves the historical hash in place and identifies the canonical Git comparison. There were no unexplained committed content differences.

## G. Admin compatibility

The collections directory/editor, product picker, ordered membership, previews, publication and withdrawal/archive, version-conflict recovery, rankings and homepage controls are represented by the reviewed Admin tree. The scoped Admin and real API tests passed capability, publication and concurrency checks. In Chromium, an unauthenticated request redirected to login, the protected API returned 403 for a signed-in standard member without catalog access, and the Admin document rendered the neutral denial with HTTP 200, `private, no-store` and `noindex, nofollow`. The protected workspace stayed hidden. The hash-checked theme script passed the hardening scanner and Chromium rendered dark mode with framework scripts blocked and light mode with hydration.

## H. Storefront compatibility

Local browsing passed for homepage, Shop All, categories and nested categories, Search, collections directory and detail, alias redirect, New Arrivals, Sale, PDP, Wishlist, Cart and Checkout. Filters, sorting, pagination and Back/Forward exercised the existing routes. API tests verified curated order, explicit-sort precedence, private draft isolation, revision and publication rules. The homepage retained its three-request concurrency limit, revision reconciliation, section ordering and distinct fallback and published-empty states. Checkout smoke used a synthetic review-only policy and confirmed fresh draft initiation.

## I. Analytics compatibility

The existing Product Grid and Product Card continued to supply impressions across all seven contexts and selections from real links. Tested selection paths included touch, keyboard and middle-click. A Wishlist heart did not emit selection, and the Cart add was measured after confirmation. The tests also retained variant-gated confirmed Wishlist, first-party recommendation ownership, receipt replay protection and fresh Checkout initiation. Search emitted the resolved result count and zero, preserved one occurrence through filter/sort/pagination/history, and kept the raw term out of Google data. Browser Purchase remained absent. The actual server returned `externalDispatchEnabled: false` after both grants. It made zero provider SDK requests. Positive provider checks used network-intercepted synthetic fixtures.

## J. Security and dependency state

Admin and Storefront both resolved Next.js **16.4.6** with React and React DOM **19.2.8**, on Node **24.14.1** and pnpm **11.19.0**. Their frozen install and production builds succeeded. The lockfile has Git blob `d695d6da8985c14cc2ad38bb19ccc09d186d8f38` and SHA-256 `8729dd9d72b73ff2325b71e04748d501c8f88b147f2bbf8be2d6cd1363a62304`. There was no 16.4.2 resolution or previous security build warning. The production audit reported zero findings. Hardening, architecture, secrets and migration-history checks passed. The reviewed Phase 08 patch and Admin CSP disposition were preserved.

## K. SEO and sitemap

The standalone sitemap contained 51 canonical PDPs across two discovery pages and the published collection. Historical alias and private entries were excluded, and Search and filtered Shop were noindex. Collection aliases redirected to a canonical handle while published. Withdrawing the collection removed both handles from routing and the sitemap. The withdrawn collection, its historical alias and the withdrawn PDP all returned 404. Published product and collection canonicals were checked. The existing 500-page, 24,000-product and 50,000-URL bounds and offset-snapshot limitations remain.

## L. Files consolidated

The delta from main transferred 99 files, including 65 additions and 34 modifications, with zero deletions. Paths and phase ownership are in the inventory. The source commit additionally contains the Phase 09 inventory and updates the resume note within the existing delta. This report lives in a documentation-only child commit. Local credentials, environment files, dependencies, build output, local logs, synthetic records and the unrelated branch were excluded. The fresh installation generated ignored tool output in the new worktree. The build-generated tracked Admin `next-env.d.ts` was returned to its checked-in state after each build.

## M. Verification results

### Passed

- `git apply --check --index`, `git apply --index`, staged and committed whitespace checks, and inventory verification before and after the local commit.
- `pnpm install --frozen-lockfile` and installed-version checks for both Next.js instances.
- `pnpm --filter '@maevelle/api...' run build`, including contracts and database. The remaining runtime dependencies were built with `node node_modules/typescript/bin/tsc --build packages/core/tsconfig.build.json packages/config/tsconfig.build.json packages/media/tsconfig.build.json packages/security/tsconfig.build.json packages/observability/tsconfig.build.json packages/testkit/tsconfig.build.json --pretty false`.
- `node node_modules/typescript/bin/tsc --project apps/storefront/tsconfig.json --noEmit --pretty false` and the equivalent Admin command.
- `pnpm --filter @maevelle/admin build` and `pnpm --filter @maevelle/storefront build` on the consolidated source. A provider-ID-free Storefront production build passed on the immutable source commit. The generated client was checked for the absence of the synthetic IDs.
- `node node_modules/eslint/bin/eslint.js --no-warn-ignored @files` for the transferred TypeScript, TSX and MJS paths. `node scripts/check-hardening.mjs`, `node scripts/check-architecture.mjs`, `node scripts/check-secrets.mjs` and `node scripts/check-migration-history.mjs` all passed.
- `pnpm audit --prod --json` exited zero with zero findings.
- `node packages/database/dist/src/migrate-cli.js` applied the existing migrations through 3229 on both disposable PostgreSQL databases. The history check found 78 migrations and 51 immutable baseline entries.
- The scoped rerun below passed **462 tests in 56 files**, with zero failures or skips.
- Both standalone Chromium probes exited zero, including the real server disablement, all seven listing contexts and Admin denial and theme checks.

```powershell
node node_modules/vitest/vitest.mjs run apps/storefront apps/admin/src/merchandising.test.ts apps/admin/lib/auth/access.test.ts apps/api/src/admin-access.test.ts apps/api/src/merchandising.test.ts apps/api/src/public-catalog.test.ts apps/api/src/privacy-preferences.test.ts
```

### Failed and resolved

The first invocation passed all 462 test cases but failed the privacy suite's 10-second cleanup hook while a production build was running. Rerunning the exact selection without a concurrent build passed. No application, test or timeout configuration was changed for the rerun.

### Not run

No Linux application-image build, full monorepo or release-readiness suite, shared database migration, deployment, physical-device acceptance or live vendor verification. PostgreSQL ran in a Linux container. The applications were built and run on Windows.

## N. Browser and HTTP acceptance

Chrome 157.0.8103.52 ran via CDP. The fresh standalone Storefront listened on 3470, Admin on 3471, Fastify on 3002 and the disposable PostgreSQL 18 container on 35437, all loopback. The reused Phase 08 probes and fixtures ran from `%TEMP%/maevelle-discovery-phase09` via `node admin-smoke.mjs` and `node smoke.mjs all` with the new worktree as the working directory. Synthetic data and provider responses stayed local.

The Storefront probe used a 390 × 844 emulated touch viewport and checked responsive containment, listing impressions and position offsets, search and navigation, Wishlist, Cart and Checkout, purposes and cross-tab withdrawal, absence of Purchase, revision/sitemap freshness and correct withdrawal statuses. The Admin probe covered a real low-capability session, denial and theme startup. There were zero uncaught browser exceptions. Signed-in Wishlist, real media, physical devices and deployed proxy/CSP behavior are separate acceptance gates.

## O. Build reproducibility

The source commit includes the reviewed lockfile and package pins. The existing Dockerfiles consume the same workspace lock with frozen install and generate standalone Next.js output. Local qualification installed directly into the new worktree with no copied runtime or environment. The pinned pnpm version came from the root manifest. Local Node was 24.14.1. The future image manifest should record the exact base and final image digests because the existing Dockerfiles use the Node 24 bookworm-slim tag. No local or published application image digest is asserted by this report.

## P. Immutable local review revision

- Review branch `integration/storefront-discovery-phase09-review`.
- Immutable runtime source commit `f8f3ccfedd0c1748c80b4742fbe50972330c245b` with direct parent `02df7dfebdfef5753b52cdd8ee3582aaca011406`.
- Reviewed inputs `8434717af5f21c62ce47a256a6ce1fff4d6fdd91` and `86cc6872e38c1b0295e4c124faaa700a364f999f`.
- The source commit contains the full reviewed application, lockfile and inventory. The qualification report is a documentation-only child. The branch finishes at that child with a clean index and worktree. Build commands can use the source SHA above or the report child with identical runtime paths.

## Q. Release preparation

1. After owner review and separate authorization, reconcile the local candidate with current main using its ancestry and inventory. Preserve the original dirty worktree. Build from the approved immutable source SHA with the frozen lockfile and existing CI/Docker workflow. Record matching Admin, Storefront, API and Worker image digests plus the base image and build inputs. Phase 09 versioned no deployment changes.
2. Inspect target service versions and the migration ledger. Verify compatibility through `3229_catalog_merchandising`, plan the old Catalog writer cutover, and verify a persistent PostgreSQL and media backup and recovery path. Run any required migration once through the controlled migration job before enabling dependent Admin and Storefront flows. Keep API and Worker compatible with the resulting ledger. Then roll out matching frontends and verify health. An application rollback does not reverse migrations.
3. Use the last verified **deployed, schema-compatible** manifest as rollback point and record it before deployment. If no prior release is compatible with the resulting schema, document a forward repair and verified backup/restore path. Phase 08's source commit is an available local comparison point. No deployed manifest or rollback digest was inferred.
4. Verify HTTPS, trusted callbacks and cookies, API health, private Admin routes, proxy denial semantics and CSP, canonical redirects/404, withdrawal and price-schedule freshness, sitemap freshness, real media, physical iOS and Android, signed-in Wishlist and production-style commerce smoke.
5. Keep provider IDs unset in the release bundle and retain the false server authority. IDs are build-time inputs. Future activation requires separate authorization, privacy checks, live Google/Meta network verification, GTM duplicate-tag audit and Meta feed identity matching. CAPI and Best Sellers provenance remain separate program work.

## R. Staging readiness

**Ready for owner review.** The runtime source is immutable and locally qualified. Staging still requires source approval, image publication authorization, compatible deployment and recovery evidence, and environment acceptance.

## S. Remaining risks

| Priority | Disposition |
| --- | --- |
| P0 | None identified in scoped verification. |
| P1 | Qualify the Linux release images, staging ingress, backup and recovery, migration and Catalog writer cutover before changing the environment. |
| P1 | Verify physical devices, signed-in Wishlist, real media, commerce, publication freshness, scheduled prices and vendor network privacy under the separately authorized acceptance plan. |
| P2 | Admin denial HTML remains 200 locally. The protected API returns 403 and the document has explicit noindex/private caching. Verify deployed ingress and CSP. |
| P2 | Restore full raw-byte provenance only if the historical mixed-ending checkout becomes available for `events.ts`. The canonical committed blob was verified across all phases. Large-catalog sitemap consistency and Best Sellers provenance remain separate work. |

## T. Final verdict

**Phase 09 complete with environment acceptance pending.** The reviewed code was reconciled once onto the current main parent and locally verified. Both local commits are confined to the Phase 09 review branch. No merge into main, push, image publication, deployment, shared migration or provider activation was performed.
