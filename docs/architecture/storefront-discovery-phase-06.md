
# Phase 06 Storefront measurement closure and integration handoff

## Repository and disposition

Branch `feat/storefront-discovery-phase06-analytics` is at
`a9b27c7adff37a6f975e09c159cdbba94366288c` in `Maevelle-Bangladesh-phase06`.
The analytics implementation and closure remain uncommitted. The `main` worktree
contains the separate Phase 05 implementation. This review used its source to
check the handoff without editing it.

Standalone closure prepares provider activation and the combined integration.
The existing consent endpoint returns `externalDispatchEnabled: false`.
A provider ID and a shopper grant alone cannot activate external delivery.
The shared DTO now represents the boolean that the server supplies. The server,
database, deployment configuration, and provider accounts received no changes.

## Actual event wiring

| Event | Owning action and first-party behavior | External route and identity |
| --- | --- | --- |
| PDP view | `app/products/[handle]/page.tsx` mounts `PdpViewTracker` with the resolved view variant and current price. `PRODUCT_VIEWED` uses the existing generic first-party path. | GA4/GTM `view_item`, Meta `ViewContent`. One UUID per mounted view/variant, reused for the current view when consent or SDK readiness resolves. |
| Recommendation impression | `RecommendationSection` observes section visibility at 25%. Existing `PRODUCT_LIST_VIEWED` is grouped by the request UUID in the first-party allowlist. | GA4/GTM `view_item_list` keyed by placement and stable impression UUID. |
| Recommendation selection | `RecommendationSection` captures actual product anchors. Wishlist and other buttons bypass selection. Existing `PRODUCT_SELECTED` keeps its first-party path. | GA4/GTM `select_item` uses a UUID per activation. One-based backend position is converted to zero-based. |
| Wishlist addition | `wishlistStore.save` confirms a new guest save. Account `drain` requires a live intent, known prior absence, a successful response, and an advanced list version. Existing guest observations and server account outcomes remain authoritative for first-party reporting. | Google `add_to_wishlist` and Meta `AddToWishlist` use a UUID per confirmed addition with an actual preferred variant. Family-only saves and unknown prior account membership lack enough evidence for an external item event. |
| Cart addition | Cart controller calls its browser observer after applying an accepted add or Wishlist transfer. Existing browser intent/rejection observations and server committed outcomes remain in place. | Google `add_to_cart` and Meta `AddToCart` use the receipt ID, matched line and positive committed quantity delta. Restored/replayed commands and a newer projection are excluded. |
| Checkout initiation | Checkout entry checks available methods. `foundation-controller.initiate` observes once after the fresh draft is accepted under current shopper authority. Requires an active, populated draft without source review. | Google `begin_checkout` and Meta `InitiateCheckout` use the draft UUID and accepted variant lines. Restore, retry, page render and order submission never initiate this event. No authoritative draft price or total is present. |
| Search | Root navigation observes a changed nonempty `q` on `/search`. The query only distinguishes browser navigations. `SearchTracker` can take over in the resolved search result boundary to attach the count and zero-result state. | Google `catalog_search` carries occurrence and optional count/zero flag. Phase 05 owns the result boundary. Meta Search is omitted because the Pixel can read the document URL. |
| Pageview | Root layout mounts `AnalyticsConsent` once. Its unconditional child `StorefrontMeasurement` mounts `NavigationTracker` regardless of banner visibility. | Google `page_view`, Meta `PageView` on safe paths, one UUID per committed pathname visit. A current page can be measured on initial grant/readiness. Same-path filter/query changes avoid extra pageviews. Back/Forward across paths counts as a new visit. No document-title timer. |
| General catalog impressions and selections | The Phase 05 adapters are pending. `ListingTracker` works with a real DOM grid. | Deferred on Shop, Categories, Search, Collections, New Arrivals, Sale and Homepage pending the shared grid integration below. |
| Purchase | Server qualification is outside this assignment. | There is no browser Purchase mapping or producer. |

The generic first-party observation allowlists accept a request UUID in `listId`.
The legacy recommendation report still expects separate `recommendationRequestId`
and placement payload fields that the current privacy allowlists strip. The
browser delivery repair alone does not establish that report's attribution.

## Phase 05 integration

Bring the Phase 06 worktree changes from `components/analytics/`,
`components/layout/analytics-consent.tsx`, `lib/analytics/`, and the focused
Cart, Checkout, PDP tracker, recommendations, Wishlist, privacy-form and
privacy-contract changes into an approved combined branch. Keep the existing
`AnalyticsConsent` mount in Root Layout. Preserve Phase 05 ownership of
`CatalogBrowser`, `ProductGrid`, homepage merchandising, canonical Product Card,
search/results routes and all discovery routes.

The following exports have compiled types.

- `ListingTracker` from `@/components/analytics/listing-tracker` or
  `@/components/analytics`. It renders no elements.
- `useListingObserver(props: ListingTrackingProps): void` from
  `@/lib/analytics/listing-observer` or `@/lib/analytics`.
- `ListingTrackingProps` from `@/lib/analytics/listing-contract` contains
  `gridId: string`, `listId: string`, `listName: string`, `viewKey: string`,
  and `items: readonly ListingItemSummary[]`. `discoveryCardToListingItem(card, index)`
  projects the actual discovery DTO to family UUID, variant UUID, public name,
  optional BDT selling price, and zero-based position.
- `SearchTracker({searchKey, resultCount})` from
  `@/components/analytics/search-tracker` expects a browser-local nonempty
  `searchKey: string` and the actual `resultCount: number`.

1. Extend the shared Phase 05 `ProductGrid` with an optional
   `tracking?: Omit<ListingTrackingProps, 'items'> & { indexOffset?: number }`.
   Put `tracking.gridId` on its existing products `<ul aria-label="Products">`.
   Render `ListingTracker` as a sibling of that list, passing only projected
   items and the four context props. Map each displayed item with
   `discoveryCardToListingItem(item, (tracking.indexOffset ?? 0) + index)`.
   The existing canonical Commerce Product Card provides
   `article[data-product-id]` with the family UUID and real
   same-origin `/products/…` anchors for image and title.
2. Extend `CatalogBrowser`, which owns the resolved product result and invokes
   `ProductGrid` in the listing routes. Supply stable logical IDs
   `shop`, `category:<category UUID>`, `search`,
   `collection:<collection UUID>`, `new-arrivals`, and `sale`.
   The category result supplies `result.category?.category.id`. In the
   collection branch, `searchPublicCollection` returns
   `result.collection.collection.id` and `.name`. Use sale/new-arrivals from
   `automaticSource` and search/shop from the canonical pathname. Use the
   validated `CatalogQuery` or its serialized parameters as a view key, and
   `(result.page - 1) * result.pageSize` as the offset.
   The browser-local view key distinguishes filters, read revisions, sort,
   query and pagination. It is never a vendor parameter. Do not put raw query
   text into list names, IDs, titles or transport payloads.
3. At the homepage's actual `ProductGrid` call sites, give each populated
   section a unique grid ID, list ID `home:<section UUID>` and name
   `section.title`. Use its reconciled publication version in the view key,
   zero index offset, and a separate stable ID for the legacy fallback grid.
   Keep publication order, streaming and product limits.
4. Delegated capture on the grid observes mouse, middle-click and keyboard
   anchor activation without preventing navigation. Buttons are filtered
   before link detection. If Phase 05 wants to count blank-card
   `router.push` as selection, route that interaction through a real product
   anchor or a separately explicit semantic selection signal. Avoid subscribing
   to every click in the card.
5. In `CatalogBrowser` after a successful Search result, mount
   `SearchTracker` with the applied query as its local key and `result.total`.
   Remove the search effect in `NavigationTracker` in the same change.
   Keep one search owner and verify initial result, successive terms, empty
   results, same-term filter/pagination, and Back/Forward.
6. Retain the existing Wishlist and Cart success hooks and the Checkout
   initiation callback. There is no Checkout tracker to mount.
   Review potential overlap in shared privacy mounts and PDP recommendation
   components if another worktree changes them.

Combined smoke should cover all seven grid entry surfaces, real card links and
Wishlist buttons, scroll and sparse batch indices, grid identity changes,
collection redirects, no-consent/withdrawal, first-party acceptance, normal and
rejected Cart/Wishlist commands, Checkout initiation/restoration and no browser
Purchase.

## Provider, privacy and rollout

- The privacy API is the release authority, evaluated independently from purpose
  grants and build configuration. Each purpose expires independently. The
  existing consent store pauses locally before saving and invalidates on the
  cross-tab privacy signal. Dispatch checks current authority and consent.
  Application commerce events are dropped until their provider script loads.
  The current mounted view is observed after readiness. A withdrawal during
  Google initialization replaces the queued grant before startup reads it.
  After withdrawal, application dispatch stops and loaded Google/Meta
  tags receive supported revocation commands. Google Direct additionally sets
  its `ga-disable-<ID>` flag. SDK-originated requests and container tags require
  provider-side network verification.
- Google is analytics-only here. Default Consent Mode signals are denied before
  loading. Explicit updates precede initial scripts. Direct GA4 sets
  `send_page_view: false`. GTM takes precedence if configured and clears only
  the ecommerce object immediately before pushing commerce events. Google
  location/referrer/title are explicit and safe for search. GA4 ecommerce
  positions are zero-based. Use Ecommerce event triggers and trusted dataLayer
  values. Before activation audit GA4 Enhanced Measurement and GTM tags for
  automatic/history pageviews, site search, raw URL/title variables,
  duplicate Google/Meta tags, consent checks and Purchase triggers.
- GA4 `item_id` and Meta `content_ids` are the real sellable variant UUID.
  A discovery card describes its representative variant; PDP can display a
  different explicitly selected variant. Family UUIDs identify the family in
  first-party observation and DOM lookup. SKU text is a catalog field distinct
  from both UUIDs. GA4 `item_variant` can carry real option labels where
  supplied; the variant UUID carries identity across every participating event.
  Feed IDs must be checked against a real Merchant Center offer or Meta Catalog
  item before claiming compatibility. Known BDT sell prices are retained.
  Wishlist and draft checkout omit unconfirmed money.
- Meta events use the fourth Pixel argument `{eventID}`, disable automatic
  configuration, and use explicit consent grants/revokes. The app excludes
  unsafe locations and referral context for Pixel dispatch. A sole, valid
  public PDP `variant` UUID is allowed in the query string.
  CAPI requires an authorized server pipeline, the same dataset, persisted
  matching logical IDs and standard event names, consent eligibility, and
  verification of provider-side deduplication. Browser IDs and mappings alone
  establish a correlation contract.
- Provider IDs `NEXT_PUBLIC_GA4_MEASUREMENT_ID`,
  `NEXT_PUBLIC_GTM_CONTAINER_ID`, and `NEXT_PUBLIC_META_PIXEL_ID` are
  statically referenced and frozen at Storefront build time. The current
  Storefront Dockerfile passes no provider build args. Promoting an immutable
  image retains its original IDs; runtime exports cannot replace them. Keep
  them unset to disable providers. Activation requires an approved build with
  environment-specific public IDs or a separately approved runtime public-config
  mechanism, plus an explicit server release decision.
- CSP when authorized: restrict script hosts to required
  `www.googletagmanager.com` and/or `connect.facebook.net`. Permit only the
  configured tag's required Google Analytics collection and Meta
  `www.facebook.com/tr` request hosts in `connect-src` and/or `img-src`
  according to observed transport. Follow the current vendor directive lists,
  verify policies on ingress, and avoid broad wildcard, unsafe-inline,
  preview/debug or frame allowances without a demonstrated need. Provider
  IDs are public identifiers. Meta access tokens and GA4 API secrets remain
  server credentials.

## Closure verification

- `pnpm exec vitest run apps/storefront/lib/analytics apps/storefront/features/cart/controller.test.ts apps/storefront/features/checkout/foundation-controller.test.ts apps/storefront/features/wishlist/wishlist-store.test.ts` passed 163 tests in 15 files.
- `pnpm --filter @maevelle/storefront build` and
  `pnpm --filter @maevelle/storefront exec tsc --noEmit` passed after the temporary
  fixture route and synthetic build IDs were removed.
- Scoped `pnpm exec eslint`, `node scripts/check-architecture.mjs`,
  `node scripts/check-secrets.mjs`, and Git whitespace checks passed.
- Six grouped standalone Chrome checks used synthetic privacy responses and
  intercepted GA4/Meta scripts. They covered unknown, analytics-only,
  advertising-only, both granted, both denied, returning preferences,
  cross-tab withdrawal, server disablement, blocked scripts, DOM listing and
  recommendation events, PDP delivery, query privacy, and Back/Forward.
  The delayed Google initialization/withdrawal branch was then verified by
  a focused queue test.
- Real GTM-container execution, vendor dashboards and network behavior,
  live first-party backend ingestion, a full browser Cart/Wishlist/Checkout
  journey, Phase 05 alias/listing integration, catalog feeds, and CAPI were
  not run. The success hooks and payloads were exercised by focused tests.

## Closure file inventory

Paths below are relative to `apps/storefront` unless indicated.

- Created `components/analytics/listing-tracker.tsx` and
  `lib/analytics/{confirmed-commerce,listing-permission,measurement-location,provider-runtime,provider-script,session}.ts`.
- Updated `components/analytics/{index.ts,navigation-tracker.tsx,search-tracker.tsx,storefront-measurement.tsx}`
  and `components/layout/analytics-consent.tsx`.
- Updated `lib/analytics/adapters/{ga4-adapter,gtm-adapter,meta-pixel-adapter}.ts`,
  `lib/analytics/{commerce-item,consent,consent-bridge,deduplication,dispatcher,events,listing-contract,listing-observer,types}.ts`,
  and `lib/analytics/{analytics,consent-bridge,deduplication,dispatcher,ga4-adapter,gtm-adapter,listing-observer,meta-pixel-adapter,privacy-client,types}.test.ts`.
- Updated `features/cart/{browser-runtime,controller,controller.test}.ts`,
  `features/checkout/{foundation-controller,foundation-controller.test,foundation-runtime}.ts`,
  `features/pdp/{pdp-view-tracker,recommendation-section}.tsx`,
  `features/privacy/privacy-preferences-form.tsx`,
  and `features/wishlist/{wishlist-store,wishlist-store.test}.ts`.
- Updated root `packages/contracts/src/privacy-preferences.ts` and this handoff.
- Removed the unused, previously untracked `components/analytics/checkout-tracker.tsx`.
  The temporary browser fixture route was removed after testing.

## References

- [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables)
- [Google consent mode](https://developers.google.com/tag-platform/security/guides/consent)
- [GA4 ecommerce events](https://developers.google.com/analytics/devguides/collection/ga4/ecommerce)
- [Google CSP requirements](https://developers.google.com/tag-platform/security/guides/csp)
- [Meta Pixel consent](https://developers.facebook.com/documentation/meta-pixel/implementation/gdpr)
- [Meta browser and server deduplication](https://developers.facebook.com/documentation/ads-commerce/conversions-api/deduplicate-pixel-and-server-events)
