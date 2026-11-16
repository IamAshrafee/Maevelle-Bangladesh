# Phase 05 Customer-Facing Storefront Merchandising Implementation Report

## A. Executive Summary

Phase 05 connects the approved, published merchandising and automated product discovery systems (Phases 01–04) to the customer-facing Storefront application (`apps/storefront`).

Implemented capabilities include:
1. Public collections directory at `/collections` with responsive grid, canonical metadata, pagination, and empty/error states.
2. Canonical collection detail page at `/collections/[handle]` with published curated product ordering, alias resolution, canonical redirects, and shared filtering/sorting/pagination.
3. New Arrivals destination at `/new-arrivals` consuming verified first-publication timestamp evidence from the Phase 03 backend.
4. Sale destination at `/sale` consuming verified discount qualification rules with active promotional pricing and comparison prices.
5. Dynamic homepage merchandising (`HomepageMerchandising`) supporting published configurations, ordered sections, stable section UUIDs, bounded concurrency, and revision reconciliation.
6. Homepage fallback semantics explicitly distinguished from published empty layouts (`fallback: false` with zero sections renders nothing; `fallback: true` renders the compatible fallback New Arrivals section).
7. Best Sellers exclusion maintained (no fake route, no navigation entry, and no fabricated popularity scores).
8. Shared product listing architecture reused across all routes (Product Card, Product Grid, Wishlist button, price presentation, filter drawer, sort dropdown, and URL state).
9. Updated desktop and mobile navigation, footers, breadcrumbs, and sitemap generation.
10. Strict `no-store` freshness maintained for all mutable merchandising reads.

## B. Repository Safety Review

- Branch: `main`, 10 commits ahead of `origin/main`.
- Initial worktree: Contained uncommitted working modifications from prior sessions (Admin classification, Storefront categories, search metadata, product card styling, breadcrumbs, PDP view, and Phase 04 Admin merchandising files).
- Safety handling: All concurrent changes in `apps/admin`, `apps/storefront`, and `docs/` were inspected, preserved, and verified.
- No resets, stashes, clean operations, backend business logic modifications, schema migrations, or unauthorized workspace changes were performed.

## C. Frontend Architecture

The architecture maintains strict separation between transport, domain adaptation, and presentation:
1. **Server API Adapter (`apps/storefront/lib/api/server/merchandising.ts`):** Typed access to Fastify `/storefront/v1/collections`, `/storefront/v1/collections/:handle`, `/storefront/v1/collections/:handle/products`, `/storefront/v1/merchandising/sources/:source`, `/storefront/v1/merchandising/homepage`, and `/storefront/v1/merchandising/homepage/sections/:id/products`. All endpoints use `{ cache: 'no-store' }` to guarantee publication freshness.
2. **Reconciliation Engine (`loadReconciledHomepage`):** Handles concurrent publication revisions between layout configuration and section product queries with bounded single-retry reconciliation.
3. **Shared Listing Core (`apps/storefront/features/catalog/components/catalog-browser.tsx`):** Extended to support `collectionHandle` and `automaticSource` alongside existing `categoryPath` and generic shop browsing without duplicating grid, toolbar, filter drawer, or pagination logic.
4. **Design Customization Boundaries:** Future visual adjustments (tile styles, section spacing, typographic scale) can be made in component markup or Tailwind CSS without touching data-fetching adapters or backend contracts.

## D. Collections Directory (`/collections`)

- Route: `apps/storefront/app/collections/page.tsx`.
- Calls `listPublicCollections(page, 24)` returning published collections ordered by position and name.
- Responsive grid: 1 column on narrow mobile, 2 columns on small screens, 3 columns on tablet/desktop.
- Polish: Text-based collection tiles displaying canonical name, public description, and an explore link with comfortable touch targets.
- Limitation adherence: Phase 03 contract omitted collection imagery; tiles use polished typographic and surface tokens without fabricated cover imagery.
- Empty state: Clean notification when zero collections are published, with a direct CTA to Shop All (`/shop`).
- Skeletons: Reserved layout dimensions matching tile geometry.

## E. Collection Detail (`/collections/[handle]`)

- Route: `apps/storefront/app/collections/[handle]/page.tsx`.
- Resolution & Aliases: Resolves `handle` using `resolvePublicCollection`. If the handle resolves via alias (`redirectedFrom`) or differs from canonical, issues a `permanentRedirect` preserving active query parameters.
- Not-Found Behavior: Returns standard Next.js `notFound()` if the collection is unpublished, withdrawn, archived, or invalid. Resolution occurs before Suspense boundaries to preserve HTTP status codes.
- Default Ordering: Default view preserves the published curated sequence. Customer-selected sorts (Price Low/High, Newest) take precedence via backend discovery.
- Integration: Reuses `CatalogBrowser` with `collectionHandle={canonicalHandle}`, enabling full variant representation, pricing, sold-out indicators, and PDP handoff.

## F. Automatic Discovery (`/new-arrivals` & `/sale`)

- **New Arrivals (`/new-arrivals`):**
  - Consumes `/storefront/v1/merchandising/sources/new-arrivals`.
  - Backed by Phase 03 verified first-publication timestamp evidence. Legacy pre-migration products lacking evidence are excluded.
  - Clean empty state with path to Shop All when no items qualify. No silent substitution of unverified products.
- **Sale (`/sale`):**
  - Consumes `/storefront/v1/merchandising/sources/sale`.
  - Requires genuine current discount qualification on the same sellable variant.
  - Displays original price, compare-at price, and "Sale" badge when `pricing.onSale` is true.
  - No countdown timers, fake scarcity tags, or unverified promotional claims.
- **Best Sellers:**
  - Remains strictly unavailable. No route, no navigation link, no homepage section, and no simulated popularity ranking.

## G. Homepage Merchandising

- Component: `apps/storefront/features/merchandising/components/homepage-merchandising.tsx`.
- Consumes `GET /storefront/v1/merchandising/homepage` and individual section product endpoints.
- Replaces static new-arrivals showcase in `apps/storefront/app/page.tsx` while preserving Hero, Trust strip, Editorial split, Journey grid, and Footer.
- **Publication States:**
  - Explicit Fallback (`fallback: true`): Renders the compatible New Arrivals section linking to `/shop?sort=NEWEST`.
  - Published Empty (`fallback: false` and `sections: []`): Renders nothing in the merchandising showcase. Does not fall back.
  - Published Sections (`fallback: false` and `sections.length > 0`): Renders sections in exact saved order with resolved "View all" links:
    - Collection source -> `/collections/[handle]` (or `/collections`).
    - New Arrivals automatic source -> `/new-arrivals`.
    - Sale automatic source -> `/sale`.
    - Featured manual selection -> `/shop`.

## H. Publication Consistency & Concurrency

- Layout and section revision reconciliation is handled by `loadReconciledHomepage`.
- A missing section or a revision mismatch triggers one fresh layout read. The retry reuses section results already matching that version, omits sections still missing, and suppresses the merchandising region if revisions diverge again.
- A maximum of three section product requests run concurrently, in configured order. The shell streams independently. The merchandising region waits for revision reconciliation, and the collection-link lookup can stream independently of the cards.

## I. Product Card & Commerce Integration

- Reuses `CommerceProductCard` (`apps/storefront/components/commerce/product-card.tsx`) through `ProductCard` adapter.
- Single card per product family with variant preselection parameter (`?variant=UUID`).
- Accurate price formatting, currency symbol, compare-at strikethrough, and sold-out states.
- Wishlist button and guest/authenticated wishlist sync remain authoritative.
- Purchase authority remains in PDP, Cart, and Checkout.

## J. Navigation, URL State & Discoverability

- Desktop Navigation: Includes Collections (`/collections`), New Arrivals (`/new-arrivals`), Sale (`/sale`), Category Directory (`/categories`), and Shop All (`/shop`).
- Mobile & Desktop Footers: Direct crawlable links to `/collections`, `/new-arrivals`, `/sale`, and `/shop`.
- URL State: Filter parameters, pricing bounds, sort selections, and pagination survive browser navigation and preserve deep-linkability. Changing filters or sort resets pagination to page 1.
- Canonical Redirects: Historical collection aliases permanently redirect with active query parameters preserved.

## K. Mobile-First UX & Performance

- Responsive grid: 2 columns on typical mobile viewports (320px–430px), 3 columns on tablet (768px), 4 columns on desktop (1024px+).
- Touch targets: Minimum 44px–48px interactive touch zones on collection cards, filters, and pagination buttons.
- Image optimization: Only the first product of the first visible section/page receives `eagerImage=true`; all below-the-fold images use `loading="lazy"`.
- Layout stability: Skeleton placeholders match final card and grid geometry to prevent Cumulative Layout Shift (CLS).

## L. SEO Fundamentals

- Route policies added to `apps/storefront/lib/seo/route-policy.ts`:
  - `COLLECTION_INDEX`: index=true, follow=true, includeInSitemap=true, canonical=SELF.
  - `COLLECTION`: index=true, follow=true, includeInSitemap=true, canonical=SELF.
  - `NEW_ARRIVALS`: index=true, follow=true, includeInSitemap=true, canonical=SELF.
  - `SALE`: index=true, follow=true, includeInSitemap=true, canonical=SELF.
- Metadata: `listingMetadata` generates clean title, description, and canonical URL. Active filter combinations set `robots: { index: false, follow: true }` to prevent crawl index bloat.
- Sitemap (`apps/storefront/app/sitemap.ts`): Each request reads public collection pages at the API limit of 48, bounded by the reported total and the API's 500-page ceiling. Only canonical released handles are emitted. An upstream collection error or detectable pagination shift fails the request so crawlers can retry.

## M. Initial Verification Results

1. `pnpm --filter @maevelle/storefront exec tsc --noEmit`: Passed with 0 errors.
2. `pnpm --filter @maevelle/storefront build`: Passed with Turbopack in 1.1s (all 27 routes generated cleanly).
3. `pnpm vitest run apps/storefront`: 41 test files passed, 344 tests passed (0 failures).
4. `pnpm eslint ...`: Passed with 0 errors and 0 warnings on all touched and created files.

## N. Targeted closure

- 26 focused tests across four files, Storefront typecheck and production build, and scoped lint passed.
- Ten grouped checks passed using a 390 px touch browser, standalone Next.js, Fastify, and disposable PostgreSQL 18. The fixture covered 101 published collections across three API pages, alias redirects and private-handle 404s, curated products, verified New Arrivals and in-stock Sale eligibility, homepage order and limits, missing versus published-empty homepage, collection withdrawal and fresh sitemap publication, Shop and category sort precedence, indexing, Product Card navigation, and guest Wishlist save/remove. An injected API outage produced sitemap HTTP 500.
- The sitemap response was dynamic with `max-age=0, must-revalidate`. API page 501 is outside the supported range. Separate offset pages can detect count changes and repeats, with no shared snapshot across requests. The baseline XML contained no individual PDP entries.
- Staging HTTPS and ingress, representative catalog/media timings, physical devices, and signed-in Wishlist were outside this smoke. Future Phase 06 integration can use the canonical listing path, collection UUID and handle, homepage section UUID and source, and product family UUID.
