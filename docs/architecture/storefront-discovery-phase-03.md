# Phase 03 merchandising backend implementation report

## A. Executive summary

Phase 03 adds authoritative collection management, Shop and category rankings, homepage sections, private previews, and public collection and automatic-source APIs. The existing catalog remains authoritative for product identity, publication, variants, prices, stock, and purchase eligibility. Best Sellers is gated on trustworthy order provenance. Frontend integration remains a separate phase.

## B. Initial repository safety review

The initial worktree was clean on `main` at `7f0e3012d084a6600863964074055199477a31da`, nine commits ahead of `origin/main`. The last registered migration was `3228_catalog_category_paths`. There were no pending migration files at preflight. Storefront edits appeared concurrently during implementation and were preserved.

The review covered the Phase 01 and 02 handoffs, Product Completion V2 records, Catalog and Recommendations reads and writes, current pricing and sellable-stock SQL, IAM and Admin guards, Worker search refresh and audit, Commerce fulfillment/returns models, and staging and test commands. Installed project versions include Node 24, pnpm 11.19.0, TypeScript 5.9.3, Fastify 5.12.7, Kysely 0.29.5, and PostgreSQL 18 in local Compose. The package export is additive and uses existing dependencies.

## C. Merchandising architecture

Existing `catalog.collections` and `catalog.product_collections` remain the collection identity and editable product relationships. A release copies display metadata and ordered product-family IDs into relational snapshot tables. Shared contracts describe draft, release, preview, and public records.

Rankings belong to Shop All or one canonical category ID. Homepage layout is a separately versioned configuration per organization. Each section has a stable UUID and a bounded source of a published collection, an allowlisted automatic source, or its own ordered selection. Display metadata is plain text. Collection imagery was left outside the contract so that a future image field can use the existing Media authority and a defined placement workflow.

## D. Collections management

The Admin API creates and lists collections, reads details, edits name, handle, description, position and draft status, saves a complete ordered member list, previews it, and explicitly publishes, withdraws or archives it. Removing a member means omitting its ID from the replacement list. Product-side edits use a differential update, retain existing positions and append new assignments. When positions already tie in legacy data, product UUID breaks the tie. Explicit reorder writes distinct zero-based positions.

Drafts accept tenant-owned products for planning. Publication requires every selected family to meet the live catalog visibility and active-variant integrity rules. A released empty collection resolves successfully and its listing is empty. Archive is terminal and preserves collection identity, historical handle claims, working membership records, and audit evidence.

## E. Draft and publication consistency

Saving metadata or membership changes only the working collection. A published read combines one committed collection snapshot with current eligible product families and current price and stock in a repeatable-read transaction. The same design applies to a homepage layout and its selected section. A collection referenced from the homepage resolves its current release. Withdrawing the collection immediately suppresses that section until there is a new collection release.

A draft status of `INACTIVE` prevents publication. A previously released snapshot remains visible until an explicit withdrawal or archive. Draft rename preserves the released handle. Upon publication, earlier public handles resolve to the latest canonical handle via `redirectedFrom`. All released handles remain reserved to the same collection and return 404 while withdrawn or archived.

## F. Concurrency and transactions

Draft and release commands use the current aggregate `version`. New collections start at 1. Unconfigured rankings and homepage start at 0. Writes lock the affected aggregate and verify the version before saving. Product-side assignment and collection membership commands use product locks before collection locks, in UUID order for multi-row locks. Membership changes advance the collection and affected product versions. Pure reorder advances the collection version.

Publish validates the selection, claims the public handle where applicable, replaces the release, advances the version and writes audit and outbox in one transaction. Retrying the same publish while that release is still current returns the existing result with no extra event. A stale request after a further edit or withdrawal returns 409. Errors roll back without exposing a partial release.

## G. Admin API

All paths below are relative to `/admin/catalog/merchandising`. Responses use `{ data }`. Writes except create require `version` in their JSON body. The session and organization context come from the established Admin boundary, with the standard optional `X-Organization-Id` validated against membership.

| Method and path | Capability | Behavior |
| --- | --- | --- |
| `GET /collections` | `catalog.view` | Paginated summaries with optional `q` and `status`. |
| `POST /collections` | `catalog.manage` | Create a draft and return its detail with HTTP 201. |
| `GET /collections/:collectionId` | `catalog.view` | Draft metadata, release metadata, and 500-member pages via `memberPage`. |
| `PATCH /collections/:collectionId` | `catalog.manage` | Save supplied draft metadata fields. |
| `PUT /collections/:collectionId/products` | `catalog.manage` | Replace the ordered draft membership with `productIds`. |
| `GET /collections/:collectionId/preview` | `catalog.view` | Draft version, eligibility issues, and a paginated public-card projection. |
| `POST /collections/:collectionId/{publish,unpublish,archive}` | `catalog.publish` | Change the public lifecycle and return the collection detail. |
| `GET /ranking`, `GET /ranking/preview` | `catalog.view` | Inspect the draft or preview its curated cards. |
| `PUT /ranking` | `catalog.manage` | Replace the ordered featured `productIds`. |
| `POST /ranking/{publish,unpublish}` | `catalog.publish` | Release or withdraw the ranking. |
| `GET /homepage`, `GET /homepage/sections/:sectionId/preview` | `catalog.view` | Inspect the configuration and supported automatic sources or preview one section. |
| `PUT /homepage` | `catalog.manage` | Save the complete draft `sections` array in display order. |
| `POST /homepage/{publish,unpublish}` | `catalog.publish` | Publish or withdraw the entire layout. |

For ranking routes, omit `categoryId` for Shop All or supply it as a query parameter for the exact category. Admin collection lists default to 24 entries, with a 48-entry maximum. Preview product lists accept the existing `page` and `pageSize`. Errors use the catalog envelope with HTTP 400 for invalid syntax, 401 for missing sessions, 403 for failed authorization, 404 for missing or inaccessible records, 409 for a duplicate handle, invalid lifecycle transition or stale version, and 422 for invalid selections or fields. A stale-version error includes the current version. A publication validation error includes `details.issues` with field paths and identifiers.

## H. Public API

All paths are relative to `/storefront/v1`. The configured active Storefront determines the tenant and pricing currency. Optional legacy `organizationId` may only match that Shop.

| Path | Response |
| --- | --- |
| `GET /collections` | Paginated released metadata and release version, ordered by position, name and ID. |
| `GET /collections/:handle` | Canonical released metadata and optional `redirectedFrom`. |
| `GET /collections/:handle/products` | Standard discovery with a collection resolution and eligible member cards. |
| `GET /merchandising/featured` | Eligible featured cards for Shop All or the requested category. |
| `GET /merchandising/sources/new-arrivals` | Eligible families ordered by verified first publication through the discovery contract. |
| `GET /merchandising/sources/sale` | Eligible discounted variant contexts and cards through the discovery contract. |
| `GET /merchandising/homepage` | One release version and ordered enabled sections with their source types and product limits. |
| `GET /merchandising/homepage/sections/:sectionId/products` | Bounded section cards and the layout release used for that result. |

Collection products, featured and automatic listings share the Phase 01 query, filter, facet, sort, and pagination shape. Existing `/search` clients keep the Phase 01 envelope and legacy default sort. No collection-name matching was added to text search. Public collections and sections return 404 when inaccessible, and valid sources with zero eligible products return an empty list.

## I. Curated ranking

In Shop All and category browsing without text, `RECOMMENDED` applies released rank before pagination. Remaining products preserve the availability-first Phase 01 fallback and its deterministic tie breakers. Each category draws from its own ranking and the existing visible descendant scope. A category move or alias keeps the same category identity. The priority does not inherit into another category page and cannot draw products from outside that page's current taxonomy.

Collections, featured-only listings and manual homepage selections default to their saved order. Explicit price, newest and relevance sorts use the ordinary discovery order and ignore editorial rank. Candidate variant matching occurs before product-family selection, and the SQL applies order before pagination.

## J. Automatic merchandising

- **New Arrivals.** Migration 3229 records the first known transition into genuine public state for products created after the migration. A withdrawal and republish preserve this timestamp. Pre-migration rows lack verified first-publication history and are excluded from this source, including when republished. The separate backward-compatible homepage fallback uses the current legacy Newest list, with up to eight items, when no layout release exists.
- **Sale.** An active store-currency price whose effective window contains the query time must have a strictly greater comparison price. The same structurally coherent variant must have positive Cart-equivalent sellable stock and provide the card price and option context. Checkout coupons, basket discounts, inactive or expired definitions, and stock on a different variant cannot qualify a product.
- **Best Sellers.** The source is absent from the allowlist and the public source slug returns 404. Orders expose cancellation and completion states, delivery lines have delivered units and timestamps, and return lines/receipts have received quantities and links to order lines. The inspected schema has channel and creation source but no authoritative marker or exclusion ledger for test and fixture traffic. The rolling window would also need a verified policy for historical completeness and attribution of partial deliveries and returns to the original units. Refund amounts alone cannot establish returned units. No popularity score was synthesized.

## K. Security and audit

The API uses the established Better Auth session, Admin 2FA/membership guard, and existing Catalog capabilities. Public release can be managed only through `catalog.publish`. Editors do not acquire release authority through legacy collection metadata. Preview is authorized by `catalog.view`, carries private no-store and noindex headers, and uses the single public card projection. New foreign references are rejected and foreign collection or category IDs do not reveal private record contents. Composite database foreign keys reinforce tenant ownership.

Audit entries record actor, organization, target, action, timestamp and version. Entries cover collection creation, edits, membership and reorder, publication and withdrawal, ranking draft changes, and homepage release changes. Summaries use counts and identities rather than product payloads.

## L. Worker and freshness

Public merchandised order and metadata read committed release rows directly. New public routes share discovery no-store and rate-limiting behavior. Route templates share rate buckets across distinct handles, section IDs and source slugs. Discovery reads live pricing, stock, and product publication from the database. Text relevance can still lag the existing Worker search-document refresh as documented in Phase 01.

Release, withdrawal and archive write the established transactional outbox with the resulting aggregate version. The existing Worker continues handling Catalog product and category search events. Merchandising release events require no projection rebuild or consumer to become visible. PDP recommendation matching uses released collection membership and a migration baseline of previously active collection relationships. Draft changes cannot feed PDP matching through the new backend.

## M. Database and migrations

`3229_catalog_merchandising` is additive to the registered PostgreSQL history. It adds first-publication capture to `catalog.products`, release snapshots and alias reservations for collections, draft/release rankings, and bounded draft/release homepage sections. Existing collection metadata and draft membership positions are preserved. The upgrade copies pre-existing active memberships solely to preserve PDP ranking signals. It does not create publicly discoverable collections.

Apply the migration once before starting the new API and retain the existing data. The preceding Phase 02 release can read the additive schema during cutover. Pause old Catalog collection writes while the migration copies the recommendation baseline and the API is replaced. The old writer can replace draft memberships without maintaining the new order and version contract, and the old PDP matcher still reads working memberships. Image rollback leaves the schema in place. Restore the pre-migration backup with the prior release if a database reversal is required, or apply a reviewed forward repair while retaining the new state. The migration ran only on isolated local test databases.

## N. Material files changed

| Files | Purpose |
| --- | --- |
| `packages/contracts/src/merchandising.ts`, contracts `index.ts` | Shared inputs, limits, version metadata and public/Admin projections. |
| `packages/database/src/migrations/3229_catalog_merchandising.ts`, migrations `index.ts` | Registered additive schema and first-publication capture. |
| `packages/database/src/merchandising/{collections,collection-membership,rankings,homepage}.ts` | Draft and release workflows, concurrency, membership and order. |
| `packages/database/src/merchandising/{public,preview,shared,index}.ts`, database `package.json` | Shared publication policy, live reads, preview and package entry point. |
| `packages/database/src/catalog.ts`, `catalog-classification.ts` | Route existing product-side writes and legacy collection metadata through the merchandising authority. |
| `packages/database/src/storefront-discovery.ts`, `recommendations/evaluate.ts` | Scope/rank the shared discovery query and use released recommendation memberships. |
| `apps/api/src/routes/{merchandising-admin,merchandising-public,merchandising-schemas,storefront-discovery-transport}.ts` | Authenticated management and preview, public routes, validation and reused transport. |
| `apps/api/src/{app.ts,routes/catalog.ts,routes/public-catalog.ts,routes/recommendations.ts}` | Registration, discovery protection and freshness. |
| `apps/api/src/merchandising.test.ts`, `packages/database/src/{merchandising/upgrade-case.ts,upgrade-cases.ts}` | Authenticated integration scenarios and populated upgrade fixture. |
| This report and `docs/product-completion/current-focus.md` | API handoff, verification and next resume point. |

## O. Verification results

### Passed

- `pnpm exec vitest run` across `apps/api/src/{merchandising,public-catalog}.test.ts` and `packages/database/src/{storefront,catalog-classification,catalog-workspace,recommendations,catalog-variant-integrity}.test.ts` passed **28 tests across seven files** on the isolated migrated PostgreSQL database. The targeted scenarios covered publication replay, draft privacy, tenant and role boundaries, legacy product edits, stale conflicts, alias and withdrawal, category priority, homepage source validation, and same-variant sale evidence.
- `pnpm exec vitest run packages/database/src/cart-foundation.test.ts packages/database/src/wishlist/account.test.ts apps/api/src/checkout-foundation.test.ts -t 'retains an invalidated configuration|checks ownership and publication|rejects unpublished variants'` passed **three selected cases**. The runner skipped 52 cases by the name filter.
- `pnpm --filter @maevelle/contracts build`, `pnpm --filter @maevelle/database build`, `pnpm --filter @maevelle/api build`, and `pnpm exec tsc --build apps/worker/tsconfig.build.json --pretty false` passed compilation and scoped type checking. Node also loaded the compiled API and merchandising entry points.
- `pnpm exec eslint` passed for the changed TypeScript files in API, Contracts, and Database. Scoped `git diff --check` passed.
- `pnpm check:migrations` verified **78 registered migrations and the 51-migration immutable baseline**. `pnpm test:migration-policy` passed all five cases. `pnpm check:architecture` passed for 13 workspace packages.
- The compiled `migrate-cli.js` applied all 78 migrations to a newly created PostgreSQL database. `pnpm test:migration-upgrade` passed all **27 populated post-baseline upgrades**, including preservation of existing collection positions, the recommendation baseline, and unknown publication evidence.

### Failed

No failure remained in the final scoped runs. During implementation, integration tests caught Recommended ordering missing the editorial key. The discovery query was corrected and the final rerun passed.

### Not run

Full repository tests and builds, a staging or production migration or deployment, staged HTTPS and physical device acceptance, and representative catalog-volume measurements.

## P. Performance and reliability

Curated order is applied in SQL before pagination. Member and alias reads use tenant-keyed indexes. Collections can publish at most 500 ordered members, featured lists hold up to 50 families, homepage contains up to 12 sections, and a section returns up to 24 cards. Existing oversized drafts can be read by member page and trimmed before preview or publish. Directory queries and API responses use bounded pages. Updates use set operations within a transaction, with the product and aggregate locks limited to the affected records. Public discovery retains its four-second per-statement timeout and slow query logging. Real catalog throughput was not measured in this phase.

## Q. Staging readiness

**Conditionally Ready.** Use the established CircleCI/GHCR and VPS staging release process with a full commit SHA and immutable image digests. Verify the target migration ledger and compatible prior release, preserve a recoverable backup, apply 3229 once in the migration job, and deploy the matching API before accepting merchandising writes. Verify API health, the configured tenant, authorization and preview cache headers, a publish/withdraw cycle and the next HTTPS discovery request. Retain the release manifest and verification outcome. No staging deployment was performed.

## R. Remaining risks

- **P0** No unresolved P0 issue was found in the scoped local verification.
- **P1** Actual staging ledger, service rollout and HTTPS freshness remain unverified. Phase 02 still requires physical iOS Safari and Android Chrome checks and production ingress acceptance.
- **P2** Best Seller eligibility and historical New Arrivals data depend on evidence outside the new schema. Real-catalog media throughput and merchandising query capacity still require representative validation.

## S. Admin frontend handoff

- Use the paginated collection summaries for the workspace and the detail endpoint for the editor. `version` represents the current draft state, and `publication` identifies the release or is null. Show pending changes when those versions differ.
- Reuse `GET /admin/catalog/product-work-items` for the paginated picker with `q`, `status`, `page`, and `pageSize`. Use canonical family IDs. Published-only candidates are useful for a release-ready selection. Draft planning may include unpublished families, which preview identifies.
- Submit one full `productIds` array per Save on the membership or ranking endpoint. Use an empty array for an intentionally empty selection. Apply the returned version after a successful save.
- Read preview with `catalog.view` and the same public cards as the shopper listing. Place publication issues beside their matching product or source. For 409, reload the latest version and give the operator a choice of what to reapply. A successful publish returns its timestamp and version immediately.
- Generate and retain homepage section UUIDs client-side. Reorder the sections in the draft array. The source is a typed union, with a collection ID, automatic-source enum or ordered featured IDs. Publish the layout once. Separate loading, empty, unpublished, published with draft changes, validation, permission and stale-version states.

## T. Storefront frontend handoff

- Keep the Phase 02 Product Card and discovery listing. Use `/collections/:handle/products` for collection pages, retain applied query parameters and use canonical handle information for redirects. Use `/collections` for the directory.
- Use `/merchandising/sources/new-arrivals` and `/merchandising/sources/sale` for those listings. Keep explicit sort and facet handling through the existing listing contract. Carry the returned representative variant ID to the canonical family PDP.
- Read the homepage configuration and its bounded section cards on the server with `no-store`. Use the section IDs as presentation keys. If a layout release changes between the configuration and card reads, reread the configuration. A valid published layout can be empty, and a removed section can return 404 during a concurrent withdrawal. Use the fallback configuration when `fallback` is true.
- Continue to send `sort=RECOMMENDED` for Shop All and category default browse. The backend applies current editorial order. Best Sellers has no public destination in this phase.

## U. Final verdict

**Complete with documented follow-up.** Local checks passed for the authoritative backend, product-side ordering, release boundaries, and the fresh and populated upgrade paths. Best Seller provenance, staging deployment, and device acceptance remain open.
