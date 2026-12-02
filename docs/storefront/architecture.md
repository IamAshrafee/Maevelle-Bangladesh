# Storefront Architecture

## Ownership

- `apps/storefront/app`: routing, route metadata, loading/error/not-found boundaries, and composition only.
- `apps/storefront/components/ui`: future low-level reusable storefront primitives. Task 2 owns the visual system and representative primitives.
- `apps/storefront/components/layout`: global server-rendered shell compositions.
- `apps/storefront/components/navigation`: narrow interactive navigation islands.
- `apps/storefront/features/<domain>`: domain-specific components, state, and helpers. Feature code stays local until reuse is demonstrated.
- `apps/storefront/lib/api/server`: server-only reads of Fastify APIs, API-envelope validation, errors, and cache policy.
- `apps/storefront/lib/api/client`: browser request and error normalization for API reads and writes.
- `apps/storefront/lib/seo`: canonical URL, route policy, and safe structured-data construction.
- `apps/storefront/lib/analytics`: vendor-neutral commerce identity, consent, and browser event hand-off.
- `apps/storefront/lib/media`, `format`, `env`: focused cross-feature utilities.
- `apps/storefront/styles/legacy.css`: quarantined MVP page styling. New page-specific CSS must not be added here.
- `apps/storefront/styles/theme.css` and `base.css`: the canonical Tailwind v4 visual tokens and minimal document/accessibility foundation. See `docs/storefront/design-system.md`.
- `packages/contracts`: types shared across browser, server rendering, API, and future measurement workers.
- `packages/ui-storefront`: intentionally remains empty until components have genuine cross-application reuse. App-local brand UI does not move there merely for symmetry.

Avoid barrel files on hot client paths. Import implementation files directly so dependency and bundle boundaries remain visible.

## Server and client model

Server Components own store context, navigation categories, initial catalog/search results, product content, policy content, metadata, and structured data. React `cache()` deduplicates identical reads during one render. Server code calls Fastify directly through `STOREFRONT_INTERNAL_API_URL`; it does not loop through the public Next/Caddy route.

The root shell is request-rendered because Fastify is a separate runtime service and is not available during the Storefront image build. Most public API reads use `no-store`. Compare effective runtime behavior before relying on cross-request cache reuse. This avoids binding a container image to build-time database/API availability while preserving server-rendered HTML.

Client Components are limited to mobile navigation state, cart count, PDP option/gallery/cart interaction, reviews interaction, checkout, order tracking, and other browser workflows. The current PDP, Cart, Checkout, order confirmation/tracking, and review submission clients are retained because they contain real interaction behavior; they should be decomposed during their dedicated page tasks rather than mechanically converted.

The global `StorefrontContextProvider` was removed. It previously forced hydration and a serial browser chain of context, categories, then products. Shared public context is now server data; client mutations receive only the identifiers they need.

## Data access and errors

[TanStack Query and the Storefront API plan](api-data-management.md) define browser read ownership, publication freshness, shopper scope, and rollout verification.

`requestStorefrontApi` is the server boundary. It resolves the internal origin, requests JSON, verifies the `ApiEnvelope`, and throws `StorefrontApiError` with normalized status/code semantics. Catalog functions own endpoint construction and freshness. `requestStorefrontClient` provides the corresponding browser envelope/error boundary.

Public catalog contracts live in `@maevelle/contracts`. Backend price, stock, cart, checkout, and order operations remain authoritative. Rendering cached discovery data never bypasses mutation-time validation.

Failure classes are intentional:

- Product identity, price, and purchasability are critical and fail the route or mutation visibly.
- Reviews and recommendation-like enhancements are optional and must not take down the product core.
- Analytics is observational and never awaited by core commerce.

## Component layers

1. UI primitives: accessible Button, IconButton, Container, VisuallyHidden, form controls, skeletons. Task 2 owns their first visual contract.
2. Commerce primitives: Money/Price, rating, availability, quantity and option controls.
3. Patterns: ProductCard/Grid, Breadcrumbs, filters, empty/error states.
4. Compositions: Header, navigation, Footer, CartDrawer, ProductGallery.
5. Route features: page-specific orchestration under `features` or route-local `_components`.

Prefer composition and named variants to boolean prop growth. Keep feature components local until two credible consumers need the same behavior.

Task 2 established the first production primitive set under `components/ui`, `components/layout`, and `components/commerce`. These remain app-local because the Maevelle Storefront identity is not a brand-neutral monorepo UI package.

## Current keep/refactor/replace decisions

- KEEP: shared contracts, Fastify storefront endpoints, authoritative Cart/Checkout operations, Media renditions, product/review SEO builders and focused tests.
- REFACTOR: header/context and catalog reads are now server-first; API, SEO, analytics, media, and formatting responsibilities have explicit homes.
- REPLACE: the root-level client provider and client-only initial catalog waterfall were removed.
- REMOVE LATER: quarantined demo selectors in `styles/legacy.css` as each real design replaces its page.
- DEFER: full PDP, Cart, Checkout, Reviews visual/component decomposition; those are dedicated feature tasks with higher regression risk.

## Quality gate

For storefront architecture changes run focused Vitest files, `tsc` for the Storefront/contracts graph, focused ESLint, `git diff --check`, and `pnpm --filter @maevelle/storefront build`. Browser/mobile and owner visual review remain separate evidence.


## Account overview

The signed-in account overview uses a single private request to read the latest owned order, a
small saved-address summary and one eligible order for payment review. The payment prompt uses
the same authority as the order payment screen, and can point to an older order with an open
wallet payment window. Order, address and overview navigation share an account layout. Sign-in
returns use an allowlist, and leaving for the browser back-forward cache clears private data
until the current session is checked again. Profile & Security can add another section to the
shared layout.

## My Orders

The account order list and detail routes read orders through the immutable Checkout placement
and the committed account owner. List cursors preserve PostgreSQL timestamp precision and order
by placed time and ID. Each read checks the current shopper session and organization. Client
state is scoped to the shopper partition and removed when that account session changes.

Purchased items, prices, and delivery details come from the order record. Payment, delivery,
return, and refund updates come from their owning domains. The detail page uses the existing
Checkout payment workflow for wallet instructions and transaction references. Guest tracking
remains available through its existing access path. Guest-order ownership requires a separate
verified claim.

## Saved Addresses

Account and Checkout use the same Customer address book. The private account API remains available
when checkout purchasing is paused. The first shopper-saved address defaults automatically, and
removal leaves the preference unset when it removes the default. Staff manage the same rows from
the Customer Address Book, with address activity attributed to the shopper or staff member.

Checkout requires an explicit selection and checks current serviceability. It compares delivery
details against the draft snapshot when the selected address revision changes, so a label or
default change does not invalidate a confirmed destination. Changed or removed destinations require
explicit resolution. Completed orders retain their original delivery snapshots.

## Shopper account access

The Storefront uses Better Auth with separate shopper users, credentials, verification storage,
and session authority. Shopper identities remain linked to the canonical customer through the
existing customer-account relationship. Only a verified session for the configured organization
can create that connection. Registering with an email from an older guest order grants no access
to that order.

A hosted verification or password-reset link opens the public `/api/shopper-auth` route. That
route moves the token into a short-lived HttpOnly cookie and redirects to the account form.
Verification requires confirmation. Password reset replaces the credential, invalidates other
reset requests and prior shopper sessions, and leaves staff credentials separate. The
Storefront can sign in or sign out existing shoppers when account email is disabled.

Admin **Customers → Shopper accounts** shows verification and access status. Operators with
customer identity permissions can suspend or restore access, revoke shopper sessions, and request
an email to the address on file. Actions require a reason and produce an audit event. **Email
Operations** shows the two security email types and delivery outcomes. Previews and activity use
redacted content. The Worker resolves the encrypted link only when sending to the original
recipient and discards it after provider acceptance or expiry.

For hosted activation, align the canonical HTTPS Storefront origin and the API proxy, set
`EMAIL_ENABLED=true` and `EMAIL_PROVIDER=resend`, supply protected Resend sending and webhook
credentials, and verify the sending domain. Match the sender and reply-to settings used by Admin
with those set for API and Worker. Keep recipient redirection disabled for shopper security mail.
Use approved test recipients on non-production deployments and disable link click tracking on the
sending domain. Before public activation, verify both messages in a real test inbox, confirm the
links work on the public origin, and match signed webhook results to the Admin activity records.

The fresh development database creates the auth schema through the normal Kysely bootstrap
sequence. Existing development shopper credentials are disposable and have no legacy backfill.
A database reset remains a separately scoped operation.
