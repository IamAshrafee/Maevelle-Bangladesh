# Phase 04 Admin merchandising workspace

## A. Executive summary

The Admin workspace manages collection details and product order, Shop All Recommended rankings, category rankings, and homepage merchandising sections. Operators can preview saved drafts, resolve conflicts, and explicitly publish or withdraw. Collections also support terminal archive. All operations use the authenticated Phase 03 APIs.

## B. Repository safety review

Work began on `main` at `a9b27c7adff37a6f975e09c159cdbba94366288c` with concurrent Storefront changes present. The Admin working paths were clean at preflight. The review covered Product Completion V2, the Phase 01–03 handoffs, the actual merchandising contracts and Fastify routes, the Admin guard and navigation registry, the Catalog product and category pickers, and the existing Admin overlay and design primitives. The Storefront edits were preserved.

The implementation uses the installed Next.js 16.4.2, React 19.2.8, Tailwind CSS 4.1.18 and Base UI. No dependency changed.

## C. Admin architecture

Catalog navigation links to `/collections`, `/collections/:collectionId`, `/merchandising`, `/merchandising/categories` and `/merchandising/homepage` under the existing `/admin` base path. The merchandising subnavigation distinguishes Shop Featured Order, Category Featured Order and Homepage Sections. The old collection metadata tab in Product Organization was superseded by the collection workspace. Product-side collection assignment remains available in the existing Catalog flow.

Server route shells and the existing Admin guard surround interactive client editors. The typed adapter reuses the catalog request client and preserves structured errors. A shared draft hook owns versions, mutation locking and review state. Form, preview, product selection, ordering and release controls are reusable presentation components using the existing visual system.

## D. Collections workspace

The directory supports server-side name and handle search, draft status filters, pagination and retry. Desktop shows a catalog table, and narrow screens show compact rows. New collection is a directory action with a responsive sheet, and successful creation opens the saved private draft. The editor supports name, handle, description, directory position, draft status, product membership and order. Collection images have no editable field in the Phase 03 API.

Metadata and membership have separate save actions. Saving either leaves other unsaved local changes in place. Existing collection versions and ordered data are used in all subsequent operations. Archived records remain inspectable with their edit and publishing controls removed.

## E. Draft and publication UX

The UI derives public release indicators from `publication` and displays the released revision and timestamp. It shows local unsaved changes separately. Revision 1 without a release can be identified as never published. Later drafts with no current release show Unpublished. A confirmed withdrawal is identified within the current editing session. The API returns `publication: null` for both withdrawn resources and resources with no publication history, so the client cannot recover that distinction after a reload for later revisions.

An inactive draft retains its existing public release until withdrawal or archive. Save actions only update drafts, and Publish, Withdraw and Archive have explicit confirmation. Archive explains its permanent effect. Homepage withdrawal explains the New Arrivals fallback, and an empty published layout is described as a distinct state.

## F. Product picker and data safety

Search, status and pagination use `GET /admin/catalog/product-work-items`. Selection is a single ordered array of family IDs across search result pages. Selected products have a separate ordered worklist, with indexed movement and removal even when the current picker page changes.

Collection editing is gated on complete membership loading. The loader verifies identity, version, totals, expected pages and unique IDs before replacement controls render. Legacy drafts over 500 products retain every member and expose removal and ordering before an explicit replacement can be saved. Replacements use the complete selection and the latest reviewed version. The ordered list renders 12 rows at a time, and missing product details are loaded in groups of four for the visible rows.

## G. Preview, validation and conflicts

Previews are private, uncached API reads. They display saved revision, eligible public-card projections, availability, current price and referenced eligibility issues. The sheet explains when local edits are absent from the preview. A preview read failure can be retried locally without clearing the editor.

A stale `409 STALE_VERSION` preserves the proposed edits and blocks writes. The operator can fetch the latest server draft, review field and ordered-list differences, then use that draft or explicitly reapply local changes. Reapplying changes the local editor only. Structured duplicate handle and eligibility errors have separate feedback. An ambiguous mutation result requires review of the saved state. Creation checks the directory by exact handle before offering a new attempt. Neither path blindly repeats a mutation.

## H. Shop and category ranking

Shop All and category pages use the same editor, with a 50-product limit, explicit draft save, preview and release controls. The category picker uses canonical IDs and hierarchical labels from the existing active path selector. Choosing another category with pending changes requires confirmation. The work-item picker has no category scope filter, so preview and publication validate descendant eligibility using the backend. Recommended pins leave explicit Price and Newest sorts to their existing orders.

## I. Homepage merchandising

The layout editor supports up to 12 sections with title, description, enabled state, source, up to 24 returned cards, and an ordered selection for featured products. A new UUID is generated when a section is added, and it stays with that section through edits and reordering. A single draft save submits the entire layout. Each saved section can be previewed, and release actions apply to the whole layout.

The automatic selection comes from the API allowlist. Its current options are verified New Arrivals and Sale. The collection picker only selects records with a current public release and explains that a later collection withdrawal hides the section. Best Sellers is unavailable.

## J. Permissions and security

`catalog.view` gates protected routes, navigation and previews. `catalog.manage` controls draft edits and creation. `catalog.publish` controls public release, withdrawal and collection archive. The Admin shell and proxy use the existing session, 2FA and membership boundary. The browser sends authenticated requests with an explicit current organization header, and editor state is scoped by organization, actor and membership. No public preview route or client-side persistent draft cache was introduced.

## K. Mobile and accessibility

The workspace uses the shared page shell, table, inputs, alerts, sheets and confirmation controls. Product lists, section controls and the Merchandising navigation wrap at narrow widths. Sheets reuse the Base UI focus and scroll containment, an independently scrolling body, and safe-area-aware footers. Opening a sheet focuses the heading before the first input. Product and section order can be changed with labelled move buttons and spoken position feedback. Draft, public and error states use text as well as visual status indicators.

## L. Loading and performance

Page headings and shell navigation render while list, collection, ranking and homepage bodies load. Picker and preview fetching starts on open. Searches and read retries abort the superseded request. Pending operations are locked, and an uncertain result cannot be blindly repeated. The editors avoid full browser refreshes after saves and do not send a request per reorder gesture. Representative catalog throughput has not been measured.

## M. Files changed

| Paths | Purpose |
| --- | --- |
| `apps/admin/app/collections/**`, `apps/admin/app/merchandising/**` | Protected route entries and private page metadata. |
| `apps/admin/components/merchandising/**` | Shared workspace, collection directory and editor, product picker and order, ranking and homepage editors, previews, release controls, and local recovery. |
| `apps/admin/lib/merchandising/**` | Typed API adapter, full-membership verification, order and status derivation, validation and source helpers. |
| `apps/admin/components/catalog-classification/catalog-classification-console.tsx` | Route collection management through the dedicated workspace. |
| `apps/admin/lib/auth/access-policy.ts`, `apps/admin/lib/navigation/route-registry.ts` | Existing catalog permission, sidebar, module navigation and breadcrumb integration. |
| `apps/admin/src/merchandising.test.ts` | Focused correctness checks for drafts, ordering, routes and authenticated transport. |
| This report and `docs/product-completion/current-focus.md` | Verification, staging conditions and next resume point. |

## N. Verification

### Passed

- `pnpm exec vitest run apps/admin/src/merchandising.test.ts apps/admin/lib/navigation/route-registry.test.ts apps/admin/lib/auth/access.test.ts apps/admin/src/admin-proxy.test.ts` passed **24 tests across four files**.
- `pnpm --filter @maevelle/admin exec tsc --noEmit --pretty false` and `pnpm --filter @maevelle/admin build` passed. The production build included all five new routes and its own TypeScript check.
- Scoped ESLint passed for changed Admin TypeScript files. Prettier checked the new source, and `git diff --check` passed for the scoped tracked changes.
- The existing database migration runner applied all 78 migrations, including 3229, to a fresh disposable local PostgreSQL database used for the browser checks.
- `node smoke.mjs` from a temporary local Playwright harness passed nine scenario groups against the production Admin standalone server, real Fastify API and PostgreSQL. It covered the directory and create flow, cross-page picker selection and focus return, saved preview and publish, stale-version recovery, a committed write with its response dropped, Shop and category ranking releases, section UUIDs and homepage publication, a failed second membership page and explicit trim from 501 to 500, and the owner, viewer and denied access states.
- Chromium covered 320, 360, 375, 390, 430, 768 and 1440 px widths. The picker at 320 px and dark homepage editor at 390 px were reviewed visually. The run checked 16 px mobile create fields, initial sheet focus, visible active Homepage navigation, and the Admin Design System Lab typography, button, table and theme controls. No page runtime exception occurred.

### Failed

No workflow failure remained in the final scoped runs. The first browser pass expected a 403 HTML document for denied access. The final run verified the rendered denied state and the protected API status. See the remaining HTTP status caveat below.

### Not run

Physical iOS Safari and Android Chrome, native on-screen keyboards, staging HTTPS and ingress checks, representative media throughput, and the full repository test suite.

## O. Staging readiness

**Conditionally Ready.** Verify the target ledger and backup and apply `3229_catalog_merchandising` once through the established deployment job. Coordinate the old Catalog writer cutover. Use compatible API, Worker and Admin images tied to the verified revision. Verify permissions, release and withdrawal, HTTPS cache freshness, product withdrawal and scheduled pricing through the staging gateway. Follow the existing protection, health and recovery procedure. No staging or production deployment was performed.

## P. Remaining risks

- **P0** No unresolved data-loss or authorization issue has been identified in the scoped local checks.
- **P1** Staging HTTPS and real iOS and Android interaction acceptance remain open. Verify native keyboard resize, focus return and background scroll containment on physical devices.
- **P2** Category product candidates are searchable across the catalog because the existing work-item API has no category scope filter. Use authoritative preview and publication validation. Persistent withdrawn history needs backend history metadata if required across sessions. The existing Admin proxy served the Access denied document with HTTP 200 in the local standalone build. The protected workspace did not render and the API returned 403. Verify the document status at staging ingress if operational monitoring relies on it. Verify performance with representative catalog media.

## Q. Storefront phase handoff

Operators can produce released collections, ranked Shop and category browse, and homepage layouts. The Storefront phase can consume collection directories and aliases, ordered public product listings, New Arrivals, Sale, and homepage configuration and cards as documented in the [Phase 03 API handoff](storefront-discovery-phase-03.md#t-storefront-frontend-handoff). Use stable section and product IDs, and reconcile homepage configuration and card reads using the publication revision. Storefront rendering and physical-device release acceptance remain separate work.

## R. Final verdict

**Complete with documented follow-up.** The scope is implemented locally, with passing targeted checks and production-style browser evidence for the key mutation, permission, concurrency and data-loss paths. Staging, physical devices and representative media remain separate acceptance gates.
