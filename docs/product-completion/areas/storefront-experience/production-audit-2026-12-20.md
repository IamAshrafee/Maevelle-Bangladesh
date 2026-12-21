# Maevelle storefront production audit

20 December 2026 UTC. Live origin `https://maevelle.bd`. Source inspected at
`2ea11d96`. The API, Worker, and Admin release recorded separately in the
deployment runbook does not identify a fresh Storefront image for that release.
Findings below say when they came from production, source, or both.

The current store works as a public catalog with one published product. The
live checkout API offers zero payment methods, and public tracking shows an
unavailable page. Customer orders, transactional email, and other stateful
journeys require a controlled acceptance run.

## Fix before promoting the store

| Priority | Finding and evidence | Acceptance check |
| --- | --- | --- |
| P0 for sales | **Customers can browse but have no purchase path.** The public [checkout availability endpoint](https://maevelle.bd/api/storefront/v1/checkout/availability) returns `methods: []`. The product shows ৳450 and an Add to Bag button. The empty checkout page encourages adding items or choosing Buy Now. | Make shopping and bag copy reflect the current order status. After delivery rules and COD are configured, place a controlled order with one real sellable item and verify the total, Admin order, secure receipt and support route before enabling public orders. |
| P1 | **The store promises capabilities that the live configuration does not confirm.** The desktop footer advertises cards, bKash, Nagad, COD, 24-hour Dhaka shipping, seven-day returns and doorstep inspection in all 64 districts. Mobile also shows payment methods. The phone product page says it dispatches within 24 hours across Bangladesh and says delivery has yet to be checked farther down the same page. The shipping policy says timing and charges depend on the order. [Desktop footer](../../../../apps/storefront/components/layout/desktop-footer.tsx#L180) · [Mobile footer](../../../../apps/storefront/components/layout/mobile-footer.tsx#L156) · [Product dispatch banner](../../../../apps/storefront/features/pdp/pdp-commercial-header.tsx#L102) · [Live shipping policy](https://maevelle.bd/policies/shipping) | Use the same approved statements on desktop and phone, on the PDP, and in bag and checkout. Confirm the displayed support phone, company name, return window, courier coverage, payment methods and product claims with the owner. |
| P1 | **The newsletter reports success without recording a signup.** The live desktop form is present. Source prevents submission and switches to a success state after a timer, with no request or storage. No live form was submitted. [Newsletter handler](../../../../apps/storefront/components/layout/desktop-footer.tsx#L25) | Hide the form until a real consent-based subscription is connected, or implement it and show success only after the subscription is recorded. |
| P1 | **Track Order and Write a Review lead to unavailable states.** Multiple public links lead to the unavailable tracking page. The desktop footer links directly to a review page that needs an invitation. The PDP has a “Be the first reviewer” link, but its reviews are invitation-based after delivery. [Tracking page](https://maevelle.bd/orders/track) · [Review link entry](https://maevelle.bd/reviews/submit) | Give existing customers a clear route to signed-in orders, a secure receipt or support. Keep review submission tied to purchase verification and label the storefront actions accordingly. |
| P1 | **Crawler discovery points to localhost.** Live `robots.txt` advertises `http://localhost:8080/sitemap.xml`. The separately generated sitemap contains the correct HTTPS domain. Source uses the shared base URL, which has a localhost fallback. The different responses are consistent with robots being built using the fallback. [Live robots](https://maevelle.bd/robots.txt) · [Robots source](../../../../apps/storefront/app/robots.ts#L5) · [Environment source](../../../../apps/storefront/lib/env/storefront.ts#L13) | Assert the canonical HTTPS sitemap in a deployment smoke check. Verify both metadata routes with the same release configuration. [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) |
| P1 | **The primary product images are missing accessible descriptions.** The live gallery and zoom rendered working images with empty alt text. The listing exposed a supplier-style image filename as its alt text. The PDP has no main landmark, and at desktop its details headings precede the product title in DOM order. [Gallery](../../../../apps/storefront/features/pdp/pdp-gallery.tsx#L83) · [Desktop product layout](../../../../apps/storefront/features/pdp/pdp-view.tsx#L436) | Supply a useful description for the meaningful product photo, keep duplicate thumbnails decorative, give the product content a main landmark and arrange headings in the intended reading order. |
| P1 | **Hidden desktop header actions are exposed to keyboard and assistive technology.** The live accessibility tree included a second set of Account, Wishlist, and Bag controls with opacity zero. Source hides the controls visually and disables pointer events while leaving their native links and buttons in the DOM. [Desktop navigation](../../../../apps/storefront/components/layout/desktop-navbar.tsx#L605) | Make only the visible header controls focusable and verify a complete Tab sequence before and after scrolling. |

## Next fixes

| Priority | Finding and evidence | Acceptance check |
| --- | --- | --- |
| P2 | **Browse exposes a much larger taxonomy than the live assortment.** All 50 category detail sitemap URLs returned 200 with a matching canonical. Only four had product links and 46 had no product links while remaining indexable. Collections has no collection detail in the sitemap. Jewelry and Bags are top-level links despite the sampled catalog having only the bandana. | Keep meaningful shopping destinations easy to reach. Decide when empty categories and collections should be navigable and indexable, then verify sitemap and navigation with a populated assortment. |
| P2 | **The storefront design lab is public.** `/design-system` returned 200 and streamed about 306 KB of decoded HTML. Its metadata requests no indexing. [Design lab layout](../../../../apps/storefront/app/design-system/layout.tsx#L6) | Limit the lab to the intended development environment and check that its production URL gives the chosen unavailable response. |
| P2 | **Product media is loaded early in multiple forms.** Initial product HTML contains both the PDP and zoom URLs and both layout branches. In the browser, four image elements across the two branches had already loaded before I opened the lightbox. Actual rendition bodies were about 127 KiB and 139 KiB. The browser may reuse requests for the repeated URL. [Gallery lightbox](../../../../apps/storefront/features/pdp/pdp-gallery.tsx#L217) | Keep the lead image fast, wait to load zoom until needed, and check the resulting waterfall on a phone. At a 768 px content width and 1024 px viewport height, the product title started about 946 px down, leaving price and buying controls below the initial screen. Verify the tablet purchase layout after resizing the gallery. |
| P2 | **The fixed chat launcher covers product content.** At the desktop width sampled, its tab covered the right edge of the product purchase area. On the phone it overlaid the main photo. [Chat launcher](../../../../apps/storefront/features/chat/chat-root.tsx#L82) | Check the launcher at narrow and wide sizes and reserve space or move it so the purchase controls and photo stay clear. |
| P2 | **One storefront test is failing.** Checkout empty-state test expects the breadcrumb to say Home. The rendered route says Shop All and links to `/shop`. [Test](../../../../apps/storefront/features/checkout/components/checkout-empty-state.test.tsx#L28) | Confirm that Shop All is the intended entry label, align the test with the customer-facing contract, and rerun the full storefront suite. |
| P2 | **Public HTML response hardening is incomplete.** Sampled Shop, Account and Checkout pages use private/no-store cache rules. They omit HSTS, a content security policy or frame policy, and an explicit referrer policy. | After checking the app's actual resource requirements, validate the chosen policies on Maevelle’s own host configuration. Keep the scope to this domain and check shop, account and checkout afterward. [OWASP HTTP header guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) |

## Journey coverage

| Journey | Verified in production | Acceptance still needed |
| --- | --- | --- |
| Entry and brand | Root redirects to Shop All with campaign parameters, matching the existing smoke contract. Desktop and mobile navigation render. | Decide when the intentional redirect should give way to the brand homepage. Validate top navigation after the initial assortment is published. |
| Search, categories, filtering and merchandising | Bandana search returned the live product. An unrelated term returned no products. Shop sorted URLs use a clean canonical. Invalid and out-of-range Shop pages return 404. Category directory, Collections, New Arrivals and Sale load. The mobile filter dialog opened and returned focus on Escape. | Validate options, sorting, search terms and pagination with multiple products and variants. Review the empty category and collection experience. |
| PDP, price, images, sizing and reviews | The product page, price, previous price, stock schema, main image and zoom load. Escape closes zoom and returns focus to the opener. PDP metadata includes its canonical URL, a share image, Product, FAQ and Breadcrumb structured data. | Exercise multiple variants, out-of-stock recovery, size guides, recommendations, and a product with published reviews. Confirm all product and delivery copy. |
| Bag, wishlist and checkout | Empty/entry pages and share/merge landing routes render. Checkout availability returns an empty list. The local suite covers bag authority, wishlist persistence and checkout workflow states. | Use an approved disposable shopper and approved item to verify save, add, reload, quantities, sign-in merge, delivery quote and COD placement. No cart, wishlist or checkout mutation was submitted in production during this audit. |
| Account and security | Sign-in, register, recovery and verification controls are visible. Guest account entry and protected account routes render. Account, wishlist, checkout, and sensitive landing pages sampled request no indexing. | Verify account creation, signed email delivery, password recovery, saved addresses, order history, profile changes, session revocation, and return links with approved test identities. |
| Orders, returns, reviews and support | Public tracking is unavailable. Secure receipt, review entry and policy pages render their guest states. The support launcher is visible. | Exercise the full paid or COD order lifecycle with delivery, secure receipts, guest support, returns and review invitations. Verify that chat reaches the correct inbox and replies return to the shopper. |
| Privacy and measurement | The live privacy notice offers Essentials only, Allow analytics, and customization. Source tests cover consent, telemetry and provider adapters. | Inspect traffic before consent, after opting in, and after revocation in a disposable browser session. Confirm deployed Meta and other provider behavior only if enabled. |
| Accessibility and layout | Browser samples covered effective widths of 320, 375, 390, 768 and 1265 CSS px. Sampled narrow routes had no document-wide horizontal overflow. Keyboard Escape and focus return passed for filters and the image viewer. | Verify with a screen reader, 200% zoom, reduced motion, a full keyboard traversal, and Safari/iOS and Android devices. Review contrast and touch target spacing throughout populated states. [WCAG target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) |
| SEO and empty/error routes | The sitemap is reachable with 60 first-party URLs, including 50 category detail URLs and one product. Sampled invalid/discontinued-style paths return 404, and titles and canonical URLs worked on Shop, category and product pages. | Fix the robots sitemap URL, review thin listings, add a canonical-host crawl check to deployment, and verify Search Console once indexed status matters. |

## Performance baseline

Three sequential HTML requests per page over HTTPS from the workstation.
JavaScript totals are the compressed response sizes of unique JavaScript
assets referenced by the initial HTML. They exclude media, fonts, cache
effects from earlier page visits, and runtime requests.

| Page | HTML time to first byte | Compressed HTML | JavaScript referenced by initial HTML |
| --- | --- | --- | --- |
| Shop All | 137–225 ms | 14 KiB | 243 KiB across 14 assets |
| Product page | 121–160 ms | 18 KiB | 270 KiB across 18 assets |
| Empty checkout | 105–114 ms | 11 KiB | 285 KiB across 19 assets |

These timings describe a one-product catalog. Browser LCP, INP, CLS and
mobile-network performance remain unmeasured. Capture them with representative
images and a populated catalog before deciding whether to cache public catalog
data or split more JavaScript. Preserve privacy and stock freshness when
changing cache policy. [Core Web Vitals measurement](https://web.dev/articles/vitals)

## Verification and next pass

- The deployment smoke script passed with the published-product check
  enabled. Its HTTP checks are useful for availability, including protected
  Admin redirects. They do not exercise successful customer actions or
  notice when an HTTP 200 page explains that a feature is unavailable.
- The current source suite ran 444 storefront tests. 443 passed and one
  failed on the checkout breadcrumb expectation. No application code or
  production configuration was changed during the audit.
- Start with correct customer-facing promises and the broken sitemap
  declaration. Then fix the product and navigation accessibility issues and
  do one approved end-to-end COD acceptance run before promotion. Use that
  run to check orders, tracking, transactional messages, and support.
