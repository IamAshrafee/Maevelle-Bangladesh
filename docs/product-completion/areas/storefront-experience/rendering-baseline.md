# Storefront rendering stability baseline

## Scope and release identity

Read-only production observations at `https://maevelle.bd`, combined with a
source inspection of local HEAD `2ea11d9619872d945b8ead10b2168a01f81460c6`
and its dirty working tree. This is not a production release identification.
The existing production audit says the recorded API, Worker and Admin release
does not identify a fresh Storefront image. No verified Storefront image digest
or deployed source SHA was found in the inspected records.

The live empty bag drawer showed “There are no items in your bag” and a View
bag action. That wording is present in the local HEAD drawer, while the current
working tree has substantial uncommitted changes to the drawer and bag page.
This is behavioral evidence of a difference from the working tree, not proof
that HEAD is deployed. Preserve the existing local changes.

## Observed production baseline

| Surface | Scenario | Observed sequence | Coverage |
| --- | --- | --- | --- |
| Wishlist | Guest, empty, reload | Loading placeholder, then empty wishlist and count; privacy notice appeared later. | Desktop and emulated 390 x 844 mobile. |
| Bag drawer | Guest, empty, open | Loading message, then empty drawer. | Desktop. |
| Bag page | Guest, empty, navigation/reload | Loading message, then empty page. | Desktop and emulated mobile. |
| Account | Guest, reload | Checking session, then sign-in form; counts and privacy notice appeared later. | Emulated mobile. |
| Product and categories | Guest navigation | Pages rendered; no timed layout-shift conclusion established. | Sampled navigation. |
| Wishlist | Signed-in, one saved product, account navigation | “Loading current product details” preceded the product card. A reload first showed “Loading your wishlist,” followed by the populated page. | Desktop-sized and mobile-sized views; transitions observed in separate checks. |
| Wishlist sheet | Signed-in, one saved product, first observed open | “Loading your Wishlist,” then the populated sheet. | Emulated 390 x 844 mobile. |
| Bag page | Signed-in, one item, reload | “Loading your bag,” then account bag heading, item and summary. In the mobile sample the account heading appeared before the item and summary. | Desktop and emulated mobile. |
| Bag drawer/sheet | Signed-in, one item, already loaded in session | Item appeared in the first observed drawer state. | Desktop and emulated mobile; cold-open loading not established. |
| Profile | Signed-in, reload | “Checking your session,” then profile and security content. | Responsive browser view; no precise timing. |
| Orders and addresses | Signed-in, account navigation | Both routes reached their empty states; this account contained no orders or saved addresses. | Desktop-sized view. |

The user signed into an explicitly designated disposable production test
account. No bag, wishlist, profile, order, address or checkout changes were
submitted. Populated wishlist, bag and signed-in profile transitions were
observed, but populated orders and addresses, long-idle behavior and quantitative
timings remain unmeasured. The available browser interface did not expose performance
timeline entries; sandbox command-line DNS could not resolve the production
host. No request durations, CLS, LCP, or completion times are claimed here.
Earlier HTTP TTFB numbers in the separate production audit describe that
earlier sampling, not the customer-data flows or this baseline.

## Source evidence and hypotheses to verify

- Account authority changes to `checking` on focus; the access wrapper removes
  the account layout until the check resolves. Remounted pages request their
  own account data. Verify focus/idle transitions with a synthetic signed-in
  shopper; preserve identity and cross-tab safety.
- Wishlist identity/account entries precede the product-details request;
  separate placeholder layouts replace each other. Product query freshness is
  30 seconds and unused-query garbage collection is 60 seconds, but scoped
  query-provider lifetime also affects reuse. Measure empty and populated flows.
- Cart starts without confirmed private data on a fresh load. Its controller
  retains a confirmed cart during ordinary refresh and deduplicates normal reads;
  preserve those behaviors, owner fencing and authoritative totals.
- Catalog/server rendering and product recommendations have different timing
  characteristics. Measure these independently rather than assuming that every
  route has the same client-side cause.

## Outstanding focused baseline

1. Obtain the live Storefront full commit SHA and immutable image digest from
   the actual deployment manifest or running service. Record source of evidence.
2. Measure populated orders and addresses with an authorized disposable fixture.
   Existing `scripts/cart-phase02b-runtime.ts`
   uses an isolated database and can create synthetic shoppers, but its test
   PostgreSQL service was not running and Docker API access was denied. The
   existing fixture does not itself establish all required account data.
3. Measure first load, reload, account-section navigation, returning focus after
   idle, and reopening drawers at desktop and mobile widths. Record timestamped
   visible states, request start/end and response status, and layout shifts.
   Do not record credentials, tokens, personal data, or raw private responses.
4. Compare before/after using the same fixture, browser, viewport and network
   settings. Verify sign-out, expired sessions and account changes so improved
   continuity never exposes another customer's data.

Step 1 remains partial until release identity, populated orders/addresses and
representative timing evidence are available. The source findings already justify
preparing the targeted account and wishlist fixes, but are not production
measurements.

## Account checking frame: initial local change

The protected account routes now retain their account navigation and a generic
page-shaped loading frame while session authority is being checked. On the
account overview, the same frame is used on subsequent checks after an account
has been confirmed. Guest-first sign-in remains on the sign-in frame. The frame
contains no private account information; expiry, failure, identity-transition,
and back/forward-cache authority checks remain in place.

Focused server-render tests passed for checking and failed authority, including
that private children are not rendered. Storefront TypeScript and focused ESLint
passed. The focus check still removes and remounts private content, and account
pages still refetch on remount; the new frame reduces visual movement but does
not eliminate that loading. A complete solution needs owner-isolated data reuse
and focused signed-in lifecycle verification in the account data continuity
work. This change has not been deployed or visually verified in a local browser.

## Local loading continuity changes

- Wishlist product-card queries use a dedicated browser-only query client shared
  between the full page and sheet, with server renders retaining separate
  clients. Unused card data can remain for five minutes; the existing 30-second
  stale time still triggers a current-data refresh. Shopper identity transition
  hints clear the client, and the existing owner-generation query key fences
  results. No private wishlist membership is stored in this query cache.
- Wishlist identity, product-data, and drawer-code loading use a consistent
  card-shaped frame. The bag page uses an item-and-summary-shaped loading frame.
  Account overview, order list, addresses and profile use consistent content
  placeholders. These do not replace authority checks or confirmed empty/error
  states.
- Focused tests cover server query-client isolation, loading semantics, cart
  empty/refresh states and private-content withholding during account checks.
  Storefront typechecking and focused ESLint also passed. Production and local
  browser before/after timings, populated account data, and full identity
  transition browser verification remain open.
- Account private content is still withheld while session authority is unknown.
  After the same owner is confirmed, overview, orders, addresses and profile
  can reuse an in-memory, owner-bound snapshot for up to 60 seconds while they
  request current data. Profile controls and address editing stay disabled
  during refresh; cached payment actions are suppressed until refreshed. Cache
  entries are cleared on identity transitions, session failure, owner change,
  and relevant account edits. Generation tickets reject late cache writes.
  Focused tests cover owner isolation, expiration, invalidation and late writes;
  signed-in browser lifecycle and production measurements remain open.
- Category resolution now starts alongside search parameter resolution. Product
  page categories start loading alongside product/context, and the gallery
  defers its zoom rendition until the dialog opens. Existing catalog
  server rendering, redirect/status behavior and uncached product/stock reads
  remain authoritative. No bulk route prefetch or catalog cache was enabled;
  catalog/product navigation timing has not been measured before and after.
- The shared bottom-controls observer now remains installed across route changes
  and recalculates clearance without removing the existing value. Bag drawer
  code starts loading on trigger intent (focus, hover or pointer down). Catalog
  categories, pagination and product links expose pending navigation feedback.
  Privacy choices are still loaded from their existing authority before the
  notice is displayed. No reservation for absent recommendations or guessed
  category count was added because it can itself produce empty space or shifts.
- Focused link-feedback, mobile bag-trigger and product-gallery tests, storefront
  typechecking and targeted lint passed. A local browser visit was blocked by
  the browser origin approval gate, so visual behavior and local before/after
  timings have not been verified. Changes remain local.
