# Maevelle Bangladesh Storefront Discovery Phase 08

17 November 2026 · Security remediation and local release-candidate qualification

## A. Executive summary

Admin and Storefront now resolve Next.js 16.4.6. Fresh production builds passed without the Phase 07 framework advisory warning. The Admin theme script received a narrowly checked security review, and the two Windows Bottom Sheet failures were fixed in the tests. The broader scoped run passed 462 tests across 56 files. The production-style Chromium probes passed against both patched apps and Fastify on disposable PostgreSQL 18.

The candidate is ready for source consolidation review. Staging and production acceptance are pending. The Phase 08 changes remain uncommitted.

## B. Git and worktree safety

The authorized worktree is `D:/Projects FINAL/Web Development/Nextjs/Maevelle-Bangladesh-phase07` on `integration/storefront-discovery-phase07`. Its HEAD was and remains `8434717af5f21c62ce47a256a6ce1fff4d6fdd91`. That commit records the full Phase 07 candidate and both reports, with 113 paths changed from `a9b27c7adff37a6f975e09c159cdbba94366288c`. The old report's “uncommitted” description records Phase 07 pre-commit verification.

At preflight, the integration index and worktree were clean. All 111 candidate hashes and their originating worktree hashes matched the existing manifest. Main was at `02df7dfebdfef5753b52cdd8ee3582aaca011406` with the existing 33 Phase 04/resume changes. Phase 06 was clean at `62aec287186604b6246f6d60a9c7a76e28063ecb`. Both original worktrees were read-only for this task. Their heads and source hashes also matched at final verification.

## C. Next.js security upgrade

Admin and Storefront were the only direct Next.js owners. Both pins and resolved packages changed from 16.4.2 to exactly 16.4.6. Next.js 16.4.6 was the latest stable release listed by Vercel during qualification. Its Node minimum is 20.9 and its React and React DOM peer ranges admit the pinned 19.2.8 versions. Qualification used Node 24.14.1 and pnpm 11.19.0.

The lockfile updates Next.js, `@next/env`, the optional platform SWC packages and the Better Auth Next.js peer reference. Better Auth remains at 1.7.12. Next also resolves its two browser-data dependencies to versions already used elsewhere in the existing lock. React, React DOM, Tailwind and workspace overrides stayed at their existing versions. Frozen installation passed with the standard policies and no 16.4.2 in the resulting lock.

Vercel lists 16.4.5 as patched for both cited issues. The first concerns identical cache keys for binary inputs to `use cache`. The second concerns response framing where self-hosted applications forward upstream responses under specific proxy conditions. Both reviewed advisories place 16.4.2 in the affected range. Builds and standalone startup reported 16.4.6, with no recurrence of the 16.4.2 warning. [Cache-key advisory](https://github.com/vercel/next.js/security/advisories/GHSA-rhh4-g77r-r9qj) · [Response-framing advisory](https://github.com/vercel/next.js/security/advisories/GHSA-pc58-hwjq-p385) · [16.4.6 release](https://github.com/vercel/next.js/releases/tag/v16.4.6) · [Upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16)

## D. Framework compatibility

Existing App Router, Server Component, streaming and standalone configuration remained in use. Both apps built from fresh output directories and booted against the same local API. The build-generated Admin type references were restored to their checked-in state after qualification. Chromium verified client sorting, pagination, filters and history traversal, and HTTP probes verified redirects, metadata, missing resources and sitemap generation. Authorization and discovery requests keep their existing no-store boundaries. The two Next.js configurations still use unoptimized images. The scoped source review found no binary-argument `use cache` use in either frontend. Production ingress proxy behavior remains an environment check.

## E. Admin hardening finding

The scanner previously flagged the raw HTML assignment in the Admin root layout. The deployed value is a checked-in theme bootstrap. Its only source interpolation is the checked-in storage key. The browser reads a preference from local storage, compares it to the three supported modes, checks the color-scheme media query and applies a fixed class and color-scheme value. No user input, serialized request data or account content is inserted into JavaScript source.

The script still runs inline in the document head to apply the theme before hydration. It has no nonce. The repository gateways do not declare an Admin CSP, and the loopback standalone response had no CSP header. A separately configured CSP must authorize the exact script through its normal policy. This phase changed no CSP.

The scanner review applies only to the exact sink in `apps/admin/app/layout.tsx`, verifies the import and SHA-256 of the two checked-in bootstrap declarations, and still scans for any additional sink. Changing those declarations causes the review check to fail closed. The script and rendering are unchanged. Chromium verified saved dark mode with framework scripts blocked, and saved light mode with hydration. The final hardening scan passed across 1,996 sources and 684 Admin handlers in 92 API route modules.

## F. Windows test portability

The assertions compared LF strings with raw CRLF stylesheet content on Windows. The Bottom Sheet test now converts CRLF to LF at read time. The production stylesheet and all assertions are unchanged. The two previously failing cases passed on Windows and the surrounding file passed all 12 cases. The full scoped selection passed with zero skips. Linux was outside this run.

## G. Admin authorization and denial behavior

An unauthenticated protected request returned 307 to login. A real signed-in standard member without `catalog.view` received the neutral Access denied document at `/admin/merchandising`. The protected merchandising API returned 403. The document returned 200 with `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow` and matching robots metadata. The protected workspace did not render.

Next.js 16.4.6's internal Proxy rewrite path transfers headers and the destination to rendering while the renderer owns the resulting document status. The rewrite's supplied status was not propagated in the verified standalone topology. Returning an independent response from Proxy would replace the existing App Router document and its client navigation behavior. The experimental auth-interrupt feature was left disabled. The status caveat remains for ingress monitoring. The focused mitigation is an explicit indexing policy on the neutral page and the rewritten response. The API remains the authoritative 403 signal.

## H. Storefront and merchandising regression

The patched runtime served homepage, Shop, categories and nested categories, Search, collections and detail, New Arrivals, Sale, PDP, Wishlist, Cart and Checkout. Collection aliases redirected, private collections stayed inaccessible, and the API suite passed curated ranking and explicit-sort tests. Browser checks covered filters, pagination and Back and Forward. The homepage retained two independent published sections. HTTP probes covered a new publication label, section withdrawal, a published-empty layout and fallback. The existing three-request limit and revision reconciliation were preserved and exercised by the merchandising tests.

## I. Analytics and privacy regression

Chromium observed all seven listing contexts, additional impressions on scroll, and no duplicate seen positions when returning to the initial viewport. Keyboard, touch and middle-click selected actual anchors and a Wishlist heart did not emit selection. Browser checks covered a single PDP view, confirmed Cart add, fresh Checkout initiation and zero browser Purchase. Focused tests covered recommendations, confirmed Wishlist variant identity, cart receipt replay, adapter gates and event deduplication.

Search returned 51 and zero result counts, redacted the raw term from Google data, and emitted no duplicate search or pageview through sort, pagination, price filter and history navigation. The real privacy API kept `externalDispatchEnabled: false` after both grants, with zero provider script requests and zero listing events. Positive gate tests used intercepted responses and local stub scripts. Unknown, denied, independent grants, expiry, failed scripts and cross-tab withdrawal were covered. No external delivery occurred.

## J. Sitemap and SEO regression

The patched standalone sitemap included 51 eligible canonical PDPs across two discovery pages and the published collection. It excluded aliases and private fixtures. Current collection and PDP canonicals rendered, and Search and a filtered Shop result declared noindex. Product and collection withdrawal removed their URLs on the next sitemap request. On the build with provider IDs unset, the withdrawn collection, historical alias and withdrawn PDP all returned 404. The test selection covered multi-page collections, upstream failures and bounded traversal. The published architecture still supports 500 discovery pages, up to 24,000 products and a maximum of 50,000 sitemap URLs. Separate offset snapshots remain the consistency limit.

## K. Files changed

| Path | Reason |
| --- | --- |
| `apps/admin/package.json`, `apps/storefront/package.json`, `pnpm-lock.yaml` | Exact framework patch and resolved dependency metadata |
| `scripts/check-hardening.mjs` | Restrict the Admin theme review to the verified script and sink |
| `apps/admin/proxy.ts`, `apps/admin/app/access-status/page.tsx` | Exclude neutral denial and unavailable documents from indexing |
| `apps/storefront/components/ui/bottom-sheet.test.tsx` | Normalize CRLF before CSS assertions |
| `docs/product-completion/current-focus.md` | Record the new resume point |
| `docs/architecture/storefront-discovery-phase-08.md`, `docs/architecture/storefront-discovery-phase-08-source.json` | Qualification report and Phase 08 source hashes |

## L. Verification

### Passed

- `pnpm --filter @maevelle/admin --filter @maevelle/storefront add --save-exact next@16.4.6` and `pnpm install --frozen-lockfile`.
- Both installed `next/package.json` files reported 16.4.6. Both freshly generated standalone processes reported 16.4.6.
- `pnpm --filter @maevelle/admin build` and `pnpm --filter @maevelle/storefront build`. Storefront was built separately with valid-format synthetic IDs and with provider IDs unset. Fresh output directories were used and both build variants exited zero.
- `pnpm --filter @maevelle/contracts build` and `pnpm --filter '@maevelle/api...' run build`.
- `node node_modules/typescript/bin/tsc --project apps/storefront/tsconfig.json --noEmit --pretty false` and the same command for `apps/admin/tsconfig.json`.
- `node node_modules/eslint/bin/eslint.js apps/admin/app/access-status/page.tsx apps/admin/proxy.ts apps/storefront/components/ui/bottom-sheet.test.tsx scripts/check-hardening.mjs`.
- `node scripts/check-hardening.mjs`, `node scripts/check-architecture.mjs`, `node scripts/check-secrets.mjs` and `node scripts/check-migration-history.mjs`.
- `pnpm audit --prod --json` exited zero and reported zero findings across all reported severities.
- `node node_modules/vitest/vitest.mjs run apps/storefront/components/ui/bottom-sheet.test.tsx -t 'starting-style|prefers-reduced-motion'` passed the two previously failing cases. Running the file without the filter passed all 12 cases.
- Broader scoped regression with the disposable `maevelle_cart01a_phase08` database passed **462 tests in 56 files** with zero failures or skips. This run includes the Bottom Sheet file. Counts from the direct runs are not added to 462.

```powershell
node node_modules/vitest/vitest.mjs run apps/storefront apps/admin/src/merchandising.test.ts apps/admin/lib/auth/access.test.ts apps/api/src/admin-access.test.ts apps/api/src/merchandising.test.ts apps/api/src/public-catalog.test.ts apps/api/src/privacy-preferences.test.ts
```

- Both disposable local databases migrated through 3229 with the existing runner `node packages/database/dist/src/migrate-cli.js`. The migration history check verified 78 registrations and 51 immutable baseline migrations.
- The standalone Chromium and HTTP probes both exited zero. Git whitespace and source hash checks passed.

### Failed or resolved during setup

A Vitest command using pnpm started dependency synchronization before the first package update had finished. It left the installation temporarily resolved at 16.4.2. The exact filtered update was repeated serially, then frozen installation and installed-version checks confirmed only 16.4.6 before the qualification builds and tests. There is no remaining installation or targeted test failure. The Admin denial document still returns 200 as explicitly recorded in G.

### Not run

Full monorepo acceptance, Linux release-image builds, deployed staging ingress and CSP tests, production or shared-environment programs and migrations, physical-device checks, and real vendor acceptance.

## M. Local browser acceptance

Chrome 157.0.8103.52 ran via the existing CDP helper against the actual freshly built Storefront on port 3470 and the Admin on port 3471. Fastify ran on port 3002 with the existing synthetic shopper-session and Checkout policy fixture, and disposable PostgreSQL 18 on port 35437. Storefront used 390 × 844 CSS pixels with touch emulation. The fixture had 51 published products, one draft product, a published collection with an alias, a draft collection, two published homepage sections and a real standard Admin session without catalog capability.

The Phase 07 `seed.mjs`, `api.mjs` and `smoke.mjs` harness were reused in `%TEMP%/maevelle-discovery-phase08`. The same directory contains the focused `admin-smoke.mjs` probe. After the local API and standalone servers started, the probe commands were `node "$env:TEMP/maevelle-discovery-phase08/admin-smoke.mjs"` and `node "$env:TEMP/maevelle-discovery-phase08/smoke.mjs" all`. Both passed and reported zero uncaught exceptions. The synthetic Checkout fixture allowed draft review only. Storefront provider calls were intercepted. The Admin theme smoke exercised first paint by blocking framework scripts on the dark-mode pass.

## N. Security and dependency assessment

Neither cited Next.js issue remains on the installed version. The production registry audit found zero vulnerabilities at execution time. Dependency installation still displays inherited deprecation notices, including the existing ESLint major. The Admin script review handles a static value and retains strict detection of other raw HTML sinks. Deployed CSP and response-framing behavior remain ingress checks. No live vendor scripts or endpoints were used.

## O. Release and deployment compatibility

The existing Admin and Storefront Dockerfiles use the workspace lock, Node 24, frozen installation and fresh standalone output. CircleCI runs the existing nonpublishing validation before its main-branch image publication workflow. The authorized future build must use the reviewed immutable source SHA and record platform image digests. Plan the existing migration ledger through 3229 when required and record the last compatible release and recovery path. Use persistent PostgreSQL and media, controlled migration sequencing and compatible service versions. This phase introduced no migration and no infrastructure edit.

Provider IDs are frozen in the Storefront client at image build time. The existing image build exposes no provider arguments, and server release authority remains false. Any future activation still requires its separate provider and privacy acceptance.

## P. Source integrity

[Phase 08 source inventory](storefront-discovery-phase-08-source.json) records the Phase 07 commit, the changed paths and SHA-256 for the final Phase 08 content. The original Phase 07 manifest is unchanged. The Phase 07 snapshot is recoverable from `8434717af5f21c62ce47a256a6ce1fff4d6fdd91`. The Phase 08 index is empty. The other worktrees did not move during this phase.

Recommended order for later owner-authorized consolidation:

1. Review the Phase 08 diff against `8434717a` and commit the approved patch on the integration branch.
2. Use a clean review branch from latest approved main. Review and preserve the remaining dirty Phase 04 paths in the original worktree against the imported Phase 04 inventory.
3. Reconcile the Phase 07 integration tree once. Main already includes Phase 05 at `02df7dfe`. Phase 06 at `62aec287` is represented in the integration tree. Reconcile the resume note and avoid duplicate reapplication of Phase 05 or Phase 06.
4. Apply the approved Phase 08 patch, verify the consolidated tree against both inventories, then repeat the focused checks and immutable image builds from the eventual release commit. The app manifests and lockfile may need reconciliation if main advances its dependencies.

## Q. Remaining risks

| Priority | Open item |
| --- | --- |
| P0 | None identified by the scoped verification. |
| P1 | Deploy-time gates remain open for HTTPS ingress, callbacks and cookie trust, API health, migration 3229 cutover compatibility, backups, rollback and matching service images. |
| P1 | Staging should confirm product and collection freshness, scheduled prices, canonical redirects, sitemap freshness and the actual Admin denial response at ingress. |
| P1 | Physical iOS Safari, physical Android Chrome, real media, signed-in Wishlist and production-like throughput remain external acceptance. |
| P1 | Provider network privacy, GA4/GTM container review and Meta Pixel/feed matching require separate approval and real-environment verification. External tracking authorization remains disabled. |
| P2 | Admin denial HTML stays HTTP 200 locally. Monitoring should account for the distinction between the rendered neutral state and protected API status. Deployed Admin CSP also needs review when configured. |
| P2 | Large-catalog sitemap consistency, Best Sellers provenance and future server-side CAPI remain separate work. |

## R. Staging readiness

**Ready for source consolidation review.** The reviewed framework is patched, builds and checks pass locally, the Admin finding has a narrow reviewed disposition and the source is reproducible. A controlled staging deployment still requires reviewed source consolidation, immutable images, migration and recovery evidence, a release manifest and authorization.

## S. Final verdict

**Phase 08 complete with environment acceptance pending.** The scoped security and qualification work is complete in the integration worktree. Phase 08 was left uncommitted. No merge, push, deployment, shared migration or provider activation occurred.
