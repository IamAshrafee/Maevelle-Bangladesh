# Core Storefront browsing

`/shop`, nested categories, and `/search` share the server-rendered catalog results, toolbar, Product Card, grid, paging, and recovery states. The homepage reuses the grid for its existing New Arrivals section. Plain `/categories` is the directory. Recognized listing parameters on the legacy directory URL redirect to Shop All, retaining the former default sort when necessary. The live desktop navigation uses eligible roots, the directory, and Shop All. The design lab still has its navigation specimen.

Route pages own headings and category context. The catalog feature owns query normalization, repeated facet encoding, filter drafts, and listing composition. The shared Product Card receives a small projection of each product. API facets supply labels and counts, while the URL is the applied state. Filter and sort changes reset the page, and links retain filter and sort state during pagination. The PDP accepts a `variant` UUID, verifies its current option combination against the product, and keeps the family canonical. Wishlist continues to use product-family identity.

## Freshness

The old listing loader used `force-cache` with a 60-second revalidation interval. Category and storefront context reads used 300 seconds. Mutable listing, context, category directory, and exact path resolution now use explicit `no-store` with no positive revalidation interval. React request memoization can share a category resolution between metadata and rendering. It does not retain it across requests. New server requests read from the configured Fastify storefront. Listing links disable speculative prefetch. Normal browser history can restore a previously viewed snapshot. A reload or a new navigation that requests server data reads the current catalog.

The category page resolves current paths and aliases before its results Suspense boundary. This preserves HTTP status for unknown or hidden categories and aliases. Listings stream a reserved grid while data is pending. The API controls publication, effective pricing, and stock, and purchase validation stays in PDP, Cart, and Checkout.

## Local verification

The production standalone Storefront was exercised through a loopback gateway against Fastify and a disposable PostgreSQL catalog. The same warmed URL showed a new price after its scheduled boundary and excluded a withdrawn product on the following HTTP request. New client navigation also excluded it. The fixture verified an alias redirect, hidden and unknown category 404s, a streamed shell during a delayed request, and localized API failure and retry.

Chromium checks at 320, 390, 768, and 1280 pixels verified horizontal fit. The emulated mobile session covered filter Apply, 16 px price inputs, initial dialog focus and trigger focus restoration, Back and Forward, price sort, guest Wishlist save and remove, and PDP preselection. Storefront build, type checking, scoped lint, and 26 focused tests passed.

## Staging handoff

Use a release containing Checkout migration `3227` and catalog path history migration `3228`, with a compatible Fastify deployment. Verify the target ledger and public HTTPS ingress. Recheck category status and aliases, warm listing withdrawal, scheduled prices, and client navigation through the staging gateway. Verify real iOS Safari and Android keyboard, safe-area, focus, and scroll behavior. Local browser checks use Chromium emulation.
