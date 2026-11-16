# Maevelle Bangladesh Storefront Discovery Phase 07

17 November 2026 · Controlled integration and combined verification

## A. Executive summary

The isolated candidate combines Phase 04 Admin merchandising, Phase 05 public merchandising and Phase 06 browser measurement. Phase 07 attaches measurement to the shared server-rendered catalog grid, gives resolved Search results sole ownership of Search events and adds canonical PDPs to the public sitemap. The owner subsequently authorized a local commit of the reviewed candidate on its integration branch. The Git inventory below records the pre-commit verification state. Staging readiness is **Blocked** on the pinned Next.js security advisories and environment acceptance. Provider delivery remains disabled by the real privacy API.

## B. Git safety and worktree inventory

All three worktrees are siblings under `D:/Projects FINAL/Web Development/Nextjs`. Both inputs had HEAD `a9b27c7adff37a6f975e09c159cdbba94366288c` and empty indexes at preflight.

| Worktree | Branch | Initial inventory | HEAD at final source reconciliation |
| --- | --- | --- | --- |
| `Maevelle-Bangladesh` | `main` | 22 modified and 39 untracked files, covering Phase 04/05 and the resume note | `02df7dfebdfef5753b52cdd8ee3582aaca011406`, with 33 Phase 04/resume files still dirty |
| `Maevelle-Bangladesh-phase06` | `feat/storefront-discovery-phase06-analytics` | 18 modified and 32 untracked files, including the privacy contract | `62aec287186604b6246f6d60a9c7a76e28063ecb`, clean |
| `Maevelle-Bangladesh-phase07` | `integration/storefront-discovery-phase07` | Created at the common base | `a9b27c7adff37a6f975e09c159cdbba94366288c` |

Tracked paths came from `git diff --name-only HEAD` and untracked paths from `git ls-files --others --exclude-standard`. The index and ignored artifacts were inspected separately. The source inventory recorded SHA-256 before copying. Every one of the 111 destination files matched at transfer. The two source branches advanced independently during verification. Re-enumerating from the original common base accounted for the same 111 paths, and rehashing confirmed all source bytes matched the original snapshots. Both source worktrees were read only during this run. The transfer excluded environment files, local media, dependency stores, build output and ignored logs.

## C. Integration architecture

Catalog Browser reads the original published discovery result and passes a compact, optional tracking context to the existing Product Grid. The homepage supplies the same context after its existing revision reconciliation. Product Grid retains its server render and projects just the cards it renders into the Phase 06 contract. The provider dispatcher remains behind the existing first-party privacy preferences and provider initialization.

## D. Files integrated and conflicts resolved

- Phase 04/05 supplied the Admin routes, permissions, navigation and workspace plus public routes, navigation, catalog and homepage components, SEO policy and sitemap. The Admin paths were imported as captured.
- Phase 06 supplied the consent UI and contract, measurement clients and adapters, PDP and recommendation trackers and Cart, Wishlist and Checkout success hooks.
- The input path sets did not overlap. Phase 07 reconciled the shared behavior in `catalog-browser.tsx`, `product-grid.tsx`, `homepage-merchandising.tsx`, `search-tracker.tsx`, `navigation-tracker.tsx`, `app/sitemap.ts` and the existing merchandising sitemap tests. The original resumes and phase reports are identified in the source inventory.

## E. Product Grid measurement

The existing `ul` receives a stable ID. `ListingTracker` mounts next to it and renders no DOM. `discoveryCardToListingItem` supplies identity, representative variant and available pricing from the actual card DTO. A browser-local digest identifies the applied view and ordered result projection. Global zero-based positions use `(page - 1) * pageSize + index`.

Phase 06 observes matching `article[data-product-id]` elements at 25% intersection and batches for 300 ms, at most 50 items per dispatch. Seen IDs persist across rerenders of the same mounted view. Cleanup disconnects the observer, clears pending values and timers and removes delegated listeners. Product anchors support selection via native activation and middle-click `auxclick`. The delegation leaves navigation alone and excludes the Wishlist heart and other controls. Legacy card-area navigation outside a product anchor keeps its existing behavior and produces no link-selection event.

## F. Listing coverage

| Surface | Provider list identity | Combined Chromium |
| --- | --- | --- |
| Shop All | `shop` | Connected and verified |
| Nested category | `category:<category UUID>` | Connected and verified |
| Search | `search` | Connected and verified |
| Published collection | `collection:<collection UUID>` | Connected and verified |
| New Arrivals | `new-arrivals` | Connected and verified |
| Sale | `sale` | Connected and verified |
| Published homepage | `home:<section UUID>` | Connected and verified across two sections |
| Legacy homepage fallback | `home:fallback-new-arrivals` | Connected. Fallback rendering verified via HTTP |

The `/categories` and `/collections` directories contain discovery links. The measurement rows cover the corresponding product grids. Historical collection aliases resolve before the shared grid renders.

## G. Search measurement

Search Tracker mounts after a successful Search result with an applied term. It receives an opaque identifier derived from the normalized applied term and the actual total, including zero. It observes the current result when Google is ready and analytics is allowed, and tracks once for that term while the boundary remains mounted. Filter, pagination and sort changes preserve the occurrence. Root navigation emits pageviews only. Google receives `catalog_search` with count and zero-result status. The raw term stays out of the provider payload, list identity, page location and title. Empty input and failures have no Search tracker. No Meta Search mapping was added.

## H. Commerce event compatibility

- PDP keeps its mounted tracker and selected initial variant with valid current price. Chromium observed one Google `view_item` after listing navigation.
- A confirmed Wishlist addition requires variant identity. Guest card saves in the browser remained family-only and did not trigger product selection. Existing tests exercise confirmed variant additions and repeat/removal suppression.
- Cart measurement is based on a confirmed non-replayed receipt and actual positive quantity delta. Chromium observed one confirmed add and quantity one. Tests cover rejection and restored/replayed commands.
- Checkout emits after a fresh eligible draft. Chromium observed one `begin_checkout` after Buy Now against the isolated draft policy fixture. The test fixture blocked placement and collection. The controller tests cover fresh versus restored initiation.
- PDP recommendations retain the Phase 06 recommendation section as the owner. They use their existing impression and selection path.
- Browser Purchase remains disabled. The dispatcher and provider adapters expose no browser Purchase mapping. No Purchase was observed in the browser journey.

## I. Consent and provider safety

The actual privacy API returned `externalDispatchEnabled: false` after both purposes were granted. Chromium made zero SDK requests and emitted zero listing events in that run, even with valid-format synthetic build IDs. Mocked positive authority was confined to browser-intercepted privacy responses. Every prospective vendor script request was fulfilled locally or failed by the test harness. First-party observation authority remained a separate server-controlled path.

External dispatch requires valid configuration, effective purpose consent, server authority, an allowed route and supported event, and a ready provider. Meta also evaluates the page and referrer URL. Browser fixtures exercised unknown, denied, analytics only, advertising only, both, expired, failed SDK load and cross-tab withdrawal. The browser retains no unauthorized commerce event queue. Search readiness is attached to the current mounted result only.

## J. GA4, GTM and Meta integration

GTM takes precedence over direct GA4. Google defaults to denied Consent Mode signals and uses analytics consent, manual pageviews and sanitized page context. The GTM adapter preserves its ecommerce reset and event schema. Direct GA4 and GTM map positions and normalized item IDs and prices at the adapter boundary.

Meta uses advertising consent and its supported event subset with correlation event IDs. With unsafe query strings or referrer context it is gated off. The combined tests exercised direct GA4, GTM, Meta and deduplication code. Chromium observed direct GA4 and Meta initialization against stub scripts. GTM live container duplication, Meta feed match and provider-side deduplication remain unverified.

## K. Homepage publication and performance

Instrumentation runs inside the resolved homepage layout, with a separate DOM ID per section, the public label and a view identity that includes source and reconciled version. The existing three-request concurrency limit, bounded retry, current-revision result reuse, repeated-mismatch suppression and fallback/publication rules still own data fetching. Tests covered the existing reconciliation paths. HTTP verification covered a revised title, withdrawal, deliberately published empty and fallback. The published-empty state mounted zero product grids.

The grid still hydrates its existing Wishlist boundary and cards. The only new client mount is the headless tracker for a populated grid. The measurement integration adds no product requests or extra Wishlist queries. Homepage image loading still prioritizes only the first product image in the first visible section. The original responsive layout and image sizing remain in use.

## L. SEO and sitemaps

Published PDPs are indexable with canonical handles. No-store, unfiltered discovery uses the same active, published, coherent-active-variant predicate as the PDP read and reads the configured tenant. Explicit `NEWEST` and UUID tie-breaking avoid ranking by live stock or price. Each page is limited to 48 rows. The walker checks count, requested page/size, page count, repeated UUIDs and repeated canonical handles. It rejects discovery/collection errors and visible pagination drift. The existing category fetch retains its prior fallback on error.

The existing Shop, categories, collections, New Arrivals, Sale and policy entries remain. The sitemap uses canonical handles and includes out-of-stock or unpriced products when eligible for a public PDP. Local HTTP passed with 51 published PDP URLs, including the second discovery page. Draft PDPs, draft collections and collection aliases were excluded. Withdrawal removed the canonical entries from the next request.

The existing API can traverse at most 500 pages or 24,000 products at maximum page size. The code fails explicitly beyond that range or the 50,000-URL XML limit. Offset pagination has independent snapshots. Some same-count changes between pages are undetectable, and latency at high catalog sizes is unmeasured. A larger or frequently publishing catalog needs a separately authorized snapshot or cursor-based public enumeration and sitemap partitioning. The legacy product summary endpoint caps at 48 rows and cannot support that extension.

## M. Combined verification

Executed from the Phase 07 worktree with Node 24.14.1 and the pinned pnpm 11.19.0. The isolated PostgreSQL container used a new loopback port and dedicated databases.

### Passed

- `pnpm install --offline --frozen-lockfile`
- `pnpm --filter @maevelle/contracts build`
- `pnpm --filter '@maevelle/api...' run build`
- `pnpm exec tsc --build packages/core/tsconfig.build.json packages/config/tsconfig.build.json packages/media/tsconfig.build.json packages/security/tsconfig.build.json packages/observability/tsconfig.build.json packages/testkit/tsconfig.build.json --pretty false`
- `pnpm exec tsc --project apps/storefront/tsconfig.json --noEmit --pretty false`
- `pnpm exec tsc --project apps/admin/tsconfig.json --noEmit --pretty false`
- `pnpm --filter @maevelle/storefront build` with synthetic GA4 and Meta IDs and, separately, with all provider IDs unset. Both variants exited zero on retry and produced standalone output with a version security warning.
- `node node_modules/eslint/bin/eslint.js --no-warn-ignored @sourceFiles`, where `$sourceFiles` was the union of changed tracked and non-ignored untracked TypeScript/TSX paths under Storefront, Admin and contracts.
- `pnpm check:architecture`, `pnpm check:secrets` and `pnpm check:migrations`. The migration registry has 78 entries and 51 immutable baseline migrations. Fresh PostgreSQL enumeration and migration reached `3227_checkout_delivery_areas`, `3228_catalog_category_paths` and `3229_catalog_merchandising`.
- `git -c core.safecrlf=false diff --check` for tracked changes and `git -c core.safecrlf=false diff --no-index --check -- /dev/null <file>` for untracked additions.
- Focused combined Vitest run passed **393 tests in 45 files** with `TEST_DATABASE_URL` pointing to the local `maevelle_cart01a_phase07` database.

```powershell
pnpm exec vitest run apps/storefront/lib/analytics apps/storefront/features/merchandising apps/storefront/features/catalog apps/storefront/features/cart apps/storefront/features/wishlist apps/storefront/features/checkout apps/storefront/features/pdp apps/storefront/lib/seo apps/storefront/components/commerce/wishlist-button.test.tsx apps/admin/src/merchandising.test.ts apps/api/src/merchandising.test.ts apps/api/src/public-catalog.test.ts apps/api/src/privacy-preferences.test.ts
```

### Failed and resolved setup checks

- The first attempt at each production build compiled, then exited with the version security advisory. Each retry built successfully and retained the advisory. Dependency remediation remains open.
- The broader combined selection `pnpm exec vitest run apps/storefront apps/admin/src/merchandising.test.ts apps/api/src/merchandising.test.ts apps/api/src/public-catalog.test.ts apps/api/src/privacy-preferences.test.ts` had 434 passes, 2 failures and 15 skipped. Both failures were LF-only substring assertions in unchanged `bottom-sheet.test.tsx` reading the Windows CRLF checkout of `theme.css`. The privacy suite skipped its 15 tests because the initial database name failed the existing local-fixture allowlist. All 15 ran and passed from the correctly named disposable database in the focused run.
- `pnpm check:hardening` also reported an unreviewed React HTML sink in `apps/admin/app/layout.tsx`. The same finding reproduced in the main source worktree. The finding points to the inline theme initialization script. Neither the file nor the scanner changed from the common base.
- Early browser harness iterations encountered persisted fixture prerequisites and scroll timing on the streamed homepage. The final visibility check waited for a provider pageview and a measurable card rectangle before scrolling. The guest Wishlist probe exercised normal focus-triggered session revalidation before waiting for the actionable heart. The synthetic API used the repository's existing mail sender and Checkout policy fixture hooks to supply guest session resolution and draft review.

### Not run

Full monorepo suite, image publication, Linux deployment build, staging migration/upgrade, live vendor account acceptance, physical-device acceptance and production-like catalog-size performance.

## N. Browser and HTTP acceptance

Chrome 157.0.8103.52 over local CDP, 390 × 844 CSS px, emulated touch, standalone Next.js at loopback port 3470, Fastify at port 3002, disposable PostgreSQL 18 at port 35437. Catalog fixtures used 51 published products, one private draft, one published collection with an alias, one draft collection, and two published homepage sections. No real customer records or provider accounts were used.

| Group | Result |
| --- | --- |
| A. Browsing | Homepage, Shop, categories/nested category, Search, collection directory/detail, New Arrivals, Sale, PDP, Wishlist, Cart and Checkout returned 200. Collection alias returned 308 and its private peer returned 404. API tests covered curated ordering and explicit sort precedence. |
| B. Impressions | Observed Shop, Category, Search, Collection, New Arrivals, Sale and both homepage section contexts. Shop indicated a subset of its 24 cards initially. Scrolling produced additional positions and revisiting the initial viewport did not repeat seen positions. |
| C. Selection | Guest Wishlist heart saved without selection. Native keyboard and touch activation navigated and emitted listing selection. Trusted middle-click emitted once while the original tab stayed on Shop. |
| D. Listing changes | Search sorting, Next and a price filter changed the resolved view. The second page reported positions beginning at offset four. The price filter reduced 51 results to two. |
| E. Search | Initial Search emitted count 51, sort, pagination and the price filter added no Search occurrence, and the zero-result term emitted count zero. Raw test term absent from the Google queue. |
| F. Commerce | Browser confirmed PDP view, guest Wishlist save, Cart add and fresh Checkout entry. Rejected/replayed and variant-gated cases verified with focused tests. Browser Purchase remained absent. |
| G. Privacy | Real server authority disabled even after both grants. Purpose combinations and failed script tested with intercepted fixtures. Cross-tab safety and expired consent stopped new listing events. |
| H. Homepage | Two observed section IDs. Fresh HTTP showed a new publication label and, after section withdrawal, a deliberately empty layout. The no-publication fallback appeared when that fixture was restored. |
| I. SEO | 51 sitemap PDPs across two API pages, one canonical collection, alias and draft exclusions, fresh withdrawal, and missing PDP HTTP 404. Upstream failure returned HTTP 500 after the local API stopped and was also covered by focused sitemap tests. |
| J. Mobile | No horizontal document overflow on the seven measured listing routes at 390 px. Local browser group reported no uncaught exceptions. Device-level and authenticated UI acceptance remain open. |

The compact browser probes used the existing CDP helper. Synthetic fixture and harness commands, run in the integration worktree, were `node "$env:TEMP/maevelle-discovery-phase07/seed.mjs"`, `node "$env:TEMP/maevelle-discovery-phase07/api.mjs"`, `node apps/storefront/.next/standalone/apps/storefront/server.js` and `node "$env:TEMP/maevelle-discovery-phase07/smoke.mjs" measure` or `all`. The standalone runtime used the existing static asset copy layout, QA-built provider IDs, and runtime `PORT=3470`, `HOSTNAME=127.0.0.1`, `STOREFRONT_BASE_URL=http://127.0.0.1:3470` and `STOREFRONT_INTERNAL_API_URL=http://127.0.0.1:3002`.

## O. Mobile and performance

Listing telemetry adds one small client component per grid and one IntersectionObserver per eligible active grid. Event handlers are delegated rather than attached per card. When gate or provider readiness is absent, there is no active intersection observer. No UI wrapper or layout shift is introduced by the tracker. Browser tests exercised scroll, anchor activation and Wishlist on emulated mobile. Testing used placeholder media. Real image loading and slower device responsiveness still require release evidence.

A local HTML/script sample from the synthetic build found 15 unique initial script references per route. Shop scripts totaled 870,960 raw bytes and 258,064 bytes when gzipped individually. Homepage scripts totaled 861,609 raw bytes and 255,345 bytes when gzipped individually. These include shared app code and exclude the intercepted vendor scripts. No same-build Phase 05 baseline or Core Web Vitals comparison was taken.

## P. Security and source integrity

The existing scanner reported no high-confidence credential patterns. The API privacy tests passed with the shared response field, and migration byte checks passed. No API authorization, payment, database schema, Worker, reverse proxy or deployment files were changed by Phase 07. The privacy server authority remained false, the two source worktrees were left under their original ownership, and their captured bytes were reverified against the source manifest.

Next.js 16.4.2 is inside Vercel's affected range. The cited advisories name 16.4.5 as their patched 16.x version. Exploitability depends on deployment and application conditions. This phase did not change dependency versions. Use a supported, patched version in a separately reviewed dependency change before deployment. [Vercel cache-key advisory](https://github.com/vercel/next.js/security/advisories/GHSA-rhh4-g77r-r9qj) · [Vercel self-hosted response advisory](https://github.com/vercel/next.js/security/advisories/GHSA-pc58-hwjq-p385)

## Q. Provider activation requirements

The client reads `NEXT_PUBLIC_GA4_MEASUREMENT_ID`, `NEXT_PUBLIC_GTM_CONTAINER_ID` and `NEXT_PUBLIC_META_PIXEL_ID` at build time. Unset or invalid values disable the respective provider. The Storefront Dockerfile does not expose provider build arguments. Changing runtime variables on a promoted image will not change browser IDs. A later activation decision can use a dedicated image build with environment-specific public IDs, or a separately designed runtime public configuration contract if promotion of a single immutable image is required.

Activation also requires explicit server authority and valid effective grants. Validate actual `script-src`, `connect-src` and `img-src` requirements at the deployed ingress based on approved SDK endpoints and live network evidence. Confirm safe initialization, disable auto- and enhanced-measurement paths that would leak query strings or duplicate manual events, audit the live GTM container and validate Meta Pixel event and feed identity. **External dispatch remains disabled.**

## R. Staging readiness

**Blocked.** Local code verification supports source review. Resolve the pinned framework advisory and run the authorized staging acceptance separately. Use the final reviewed commit and immutable image digests. For an environment behind Phase 03, apply migrations through 3229 once as the controlled migration job and record the compatible rollback point and recovery path before upgrading API, Admin and Storefront. Where the compatible API is already live, deploy affected components together as needed for UI and shared-contract coherence. Phase 07 introduces no migration or Worker change. Keep the database and media persistent, check API and service health after migration, verify public HTTPS routing, and record the deployed manifest and compatibility evidence.

## S. Remaining risks and acceptance

| Priority | Open item and disposition |
| --- | --- |
| P0 | No new P0 established in the isolated run. |
| P1 | Next.js security advisory and release build recheck. Resolve on an authorized patched version before staging deployment. |
| P1 | HTTPS ingress and callback/cookie trust, product and collection withdrawal freshness, price schedule freshness, canonical redirects, sitemap freshness and the Admin denied document HTTP status. Verify against the approved release. |
| P1 | Physical iOS Safari and Android Chrome, actual media, signed-in Wishlist and production-like commerce acceptance. Browser evidence here is emulated and synthetic. |
| P1 | Real consent network behavior, GTM container acceptance and Meta Pixel/feed matching. External dispatch stays off pending approval and evidence. |
| P2 | Large-catalog sitemap performance and snapshot consistency. Existing bounded enumeration works at fixture scale. Revisit the API and sitemap partitioning before approaching the limits. |
| P2 | Inherited Admin HTML sink flagged by the hardening scanner. Review the flagged snippet separately. |
| P2 | Windows CRLF-sensitive legacy Bottom Sheet assertions. The focused integration checks passed and the broader checkout exposed the two inherited failures. |
| P2 | Future server-side CAPI and trustworthy Best Sellers provenance remain separate program decisions. |

## T. Final source integration inventory

- Integration worktree `D:/Projects FINAL/Web Development/Nextjs/Maevelle-Bangladesh-phase07`.
- Branch `integration/storefront-discovery-phase07`; common base and current HEAD `a9b27c7adff37a6f975e09c159cdbba94366288c`.
- [Source inventory and candidate hashes](storefront-discovery-phase-07-source.json) lists path, owner, initial Git status, pre-transfer SHA-256 and final candidate SHA-256. The exact review candidate is the unchanged common base plus this manifest's candidate file bytes. Candidate source digest `0bc8543c2df934964972164b42c13224492c915d1ad4378117991f9035d34a4e`. The report and inventory are separate documentation.
- No unmerged index entries. Source and reports remain uncommitted. The input branches' concurrent commits already capture Phase 05 and Phase 06. Phase 04 and the resume note still need explicit source ownership during consolidation.
- After owner approval, use a clean review branch based on the latest approved main. Account for `02df7dfe` already in main and bring in the verified Phase 06 commit `62aec287` once. Snapshot and commit the approved Phase 04 Admin paths separately. Replay the reviewed Phase 07 changes from the Phase 07 candidate, reconcile the resume note, and compare working source bytes with the manifest before Git line-ending normalization. Then run the focused suite, patched production build and browser checks on the exact release commit. Review before any merge, push or deployment.

## U. Final verdict

**Phase 07 complete with staging acceptance pending.** A combined source candidate is available for review. The readiness block, environment acceptance gates and inherited checks are recorded above. No merge, push, deployment, permanent database change or external provider activation was executed by this phase.
