# Maevelle — Sizing & Fit Architecture (V2)

**Status:** Authoritative implementation reference (commit `fc30c2e3`)  
**Supersedes:** Legacy Sizing V1 (`sizing_domains`, `size_systems`, `size_definitions`, `measurement_definitions`, `size_guides`, `size_guide_revisions`, `product_size_configurations`)  
**Companion guide:** [`sizing-product-blueprint.md`](sizing-product-blueprint.md)

---

## 1. Core Design Principle

Sizing V2 replaces the multi-layer Sizing V1 ontology with **one reusable concept: `Size Guide`**.

- **Catalog Variants own sellable truth** (what options exist, SKUs, pricing, live stock).
- **Size Guides explain measurements** (never invent inventory or size availability).
- **One clean inheritance chain:** `Product (CUSTOM | NONE | INHERIT)` → `Primary Category` → walk parent category chain → first active published `default_guide_id`.
- **Fail closed on Storefront:** Archived products, draft products, `NONE` mode, archived guides, and unpublished guides never render on the Storefront.

## 2. Package & Module Map

| Layer | File(s) | Responsibility |
| --- | --- | --- |
| Pure contracts & logic | `packages/contracts/src/sizing/{types,units,matcher,validate,templates,format-share,index}.ts` | Types, Unicode/alias matching, BigInt exact unit conversion, cell parsing/validation, 16 starter templates, `QUICK_SIZE_PRESETS`, plain-text chat formatter |
| DB migration | `packages/database/src/migrations/3274_sizing_v2_redesign.ts` | Creates `sizing.guides`, `sizing.guide_versions`, immutability trigger, and additive columns on `catalog.categories` & `catalog.products` |
| DB repository | `packages/database/src/sizing-v2.ts` | All Sizing V2 reads/writes, publish/discard/restore-draft, archive impact, category inheritance, product summary, attention worklist, public Storefront resolver |
| DB integration tests | `packages/database/src/sizing-v2.test.ts` | End-to-end PostgreSQL tests covering immutability, locking, inheritance, matching, tenant isolation, `availableAxes`, and `expectsSizeGuide` |
| Starter seed (draft-only) | `packages/database/src/seed/modules/sizing-v2.seed.ts` | Draft-only templates with zero invented measurements (not yet registered in `seed/index.ts`) |
| Admin API | `apps/api/src/routes/sizing-v2.ts` | `/admin/sizing/v2/*` and `/admin/catalog/products/:productId/size-guide` |
| Public Storefront API | `apps/api/src/routes/public-catalog.ts` | `/storefront/v1/products/:handle/size-guide` (with `308` handle redirects) |
| Admin UI | `apps/admin/components/sizing/v2/*` & `apps/admin/app/sizing/*` | Guides Library, Creator, Editor, Matrix Editor, Customer Preview, Category Defaults, Needs Attention, Help Sheet & Tooltips |
| Admin API client | `apps/admin/lib/sizing/v2-api.ts` | Typed client wrappers for Sizing V2 endpoints |
| Storefront UI | `apps/storefront/components/size-guide-dialog.tsx`, `apps/storefront/features/pdp/{pdp-view,pdp-variant-selector,load-variant-stock,pdp-sticky-bar}.tsx` | Customer dialog, axis-aware trigger, live stock hydration, `SIZE_GUIDE_OPENED` analytics |

## 3. Database Schema (Migration `3274_sizing_v2_redesign`)

### `sizing.guides`
Head record per reusable guide (organization-scoped):
- `id`, `organization_id`, `name`, `description`
- `status`: `'ACTIVE' | 'ARCHIVED'`
- `measurement_basis`: `'GARMENT' | 'BODY' | 'PRODUCT'`
- `default_unit`: `'inch' | 'cm' | 'mm' | 'm'`
- `diagram_media_id` (nullable composite FK to `media.media_assets`, `ON DELETE SET NULL (diagram_media_id)` — must be `IMAGE`, `PUBLIC`, not `DELETED`)
- `current_published_version_id`, `draft_version_id` (nullable composite FKs to `sizing.guide_versions`)
- `version` (optimistic concurrency integer), `created_by`, `created_at`, `updated_at`

### `sizing.guide_versions`
Version snapshots (`DRAFT` editable in place; `PUBLISHED` immutable via trigger `guide_versions_immutable_trigger`):
- `id`, `organization_id`, `guide_id`, `version_number`, `status` (`DRAFT` | `PUBLISHED`), `lock_version`
- Partial unique index guarantees at most **one `DRAFT`** per guide.
- `fit_notes`, `instructions`, `content_json` (`SizeGuideContent`: up to 10 sections, 25 columns/section, 60 rows/section)
- `published_at`, `published_by`, `created_by`, `created_at`

### Additive columns on existing tables
- `catalog.categories`:
  - `expects_size_guide boolean not null default false`
  - `default_guide_id uuid` (composite FK to `sizing.guides`, `ON DELETE SET NULL (default_guide_id)`)
- `catalog.products`:
  - `size_guide_mode` (`'INHERIT' | 'CUSTOM' | 'NONE'`, default `'INHERIT'`)
  - `size_guide_id` (composite FK + consistency check: non-null only when `CUSTOM`)
  - `size_option_axis_id` (optional override for multi-axis products)
  - `fit_feedback` (`'RUNS_SMALL' | 'TRUE_TO_SIZE' | 'RUNS_LARGE' | null`)
  - `model_note` (`text | null`)

> **Legacy cleanup implemented:** Migration [`3275_retire_legacy_sizing.ts`](../../../packages/database/src/migrations/3275_retire_legacy_sizing.ts) automatically wipes and drops all 11 legacy Sizing V1 tables plus `catalog.categories.default_size_guide_id` and `catalog.product_option_values.size_definition_id`, leaving all Sizing V2 tables and columns intact. Deploy `3274` + `3275` together with the updated API image (which removes legacy `registerSizingRoutes` and decouples `catalog.ts`).

## 4. Matching & Unit Conversion (`@maevelle/contracts/sizing`)

- **Normalization (`normalizeSizeLabel`):** Applies NFKC normalization, converts full-width brackets/slashes/dashes (`M（56-58cm）` → `m`), trims and lowercases.
- **Unambiguous resolution order (`matchProductOptionsToGuide`):**
  1. Exact normalized match against row label or explicit `aliases`.
  2. Built-in fashion alias groups (`XXL ↔ 2XL`, `S ↔ SM ↔ Small`, `Free Size ↔ One Size ↔ OS ↔ OSFA`, etc.).
  3. Parenthetical stripping (`M (56-58cm)` → `M`) and regional prefix stripping (`EU 38` → `38`).
  4. Reverse fallback (option `M` matching row `M (56-58cm)`).
  - Multiple matches are reported as `AMBIGUOUS` (never guessed silently).
- **Axis detection (`detectSizeOptionAxis`):** Honors explicit `size_option_axis_id` override; otherwise checks priority list (`size`, `shoe size`, `footwear size`, `waist`, `waist size`, `abaya length`, `ring size`, `hat size`, `length`), then substring `'size'`.
- **Unit conversion (`convertLengthValue`):** Uses `BigInt` scaled millimeter multipliers (`1_000_000n`) so `inch ↔ cm ↔ mm ↔ m` never suffers floating-point drift. `canToggleInchCm` enables the `in ↔ cm` toggle **per section** only when at least one `MEASURE` column in that section uses `inch` or `cm`.

## 5. API Surface

### Admin API (`apps/api/src/routes/sizing-v2.ts`)
| Method & Path | Capability | Notes |
| --- | --- | --- |
| `GET /admin/sizing/v2/guides` | `sizing.view` | Paginated library with status/pubState/sort/search |
| `POST /admin/sizing/v2/guides` | `sizing.guides.manage` | Idempotent via `idempotencyKey` |
| `GET /admin/sizing/v2/guides/:guideId` | `sizing.view` | Head + published + draft + version history + usage counts |
| `PATCH /admin/sizing/v2/guides/:guideId` | `sizing.guides.manage` | Optimistic locking (`expectedHeadVersion`, `expectedDraftLockVersion`), auto-forks draft from live |
| `POST /admin/sizing/v2/guides/:guideId/publish-preview` | `sizing.guides.publish` | Validation errors, diff counts, affected product/size conflicts |
| `POST /admin/sizing/v2/guides/:guideId/publish` | `sizing.guides.publish` | Atomic immutable publish (`expectedDraftLockVersion`) |
| `POST /admin/sizing/v2/guides/:guideId/discard-draft` | `sizing.guides.manage` | Deletes working draft, logs `SIZING_GUIDE_DRAFT_DISCARDED` |
| `POST /admin/sizing/v2/guides/:guideId/duplicate` | `sizing.guides.manage` | Creates a draft copy |
| `GET /admin/sizing/v2/guides/:guideId/archive-impact` | `sizing.view` | Affected categories, direct & inherited products |
| `POST /admin/sizing/v2/guides/:guideId/{archive,restore}` | `sizing.guides.manage` | Status toggle with audit event |
| `GET /admin/sizing/v2/guides/:guideId/versions/:versionId` | `sizing.view` | Read-only historical snapshot |
| `POST /admin/sizing/v2/guides/:guideId/versions/:versionId/restore-draft` | `sizing.guides.manage` | Copies historical version into draft, logs `SIZING_GUIDE_VERSION_RESTORED` |
| `GET /admin/sizing/v2/guides/:guideId/usage` | `sizing.view` | Categories + paginated direct/inherited products |
| `GET /admin/sizing/v2/category-defaults` | `sizing.view` | Category tree with effective & inherited guide |
| `PUT /admin/sizing/v2/categories/:categoryId/default` | `sizing.assignments.manage` | Updates `expectsSizeGuide` and/or `defaultSizeGuideId` |
| `GET /admin/sizing/v2/attention` | `sizing.view` | Actionable issues: `MISSING_GUIDE`, `UNMATCHED_SIZE`, `AMBIGUOUS_MATCH`, `UNPUBLISHED_CHANGES`, `EMPTY_SECTION` |
| `GET /admin/catalog/products/:productId/size-guide` | `sizing.view` | Effective guide, live match stats, `availableAxes` |
| `PUT /admin/catalog/products/:productId/size-guide` | `sizing.assignments.manage` | Updates mode, guide, `sizeOptionAxisId` (validated against org+product), `fitFeedback`, `modelNote` |

All non-`view` endpoints also accept the umbrella `sizing.manage` capability.

### Public Storefront API (`apps/api/src/routes/public-catalog.ts`)
- `GET /storefront/v1/products/:handle/size-guide?organizationId=...`
  - Returns `PublicSizeGuideV2Dto | null`.
  - Follows product handle redirects with `308`.
  - Matches `storefront:catalog` cache tag; `apps/api/src/storefront-revalidation.ts` invalidates `storefront:catalog` and `storefront:merchandising` on `/admin/sizing`, `/admin/catalog`, and `/admin/catalog/categories` mutations.

## 6. Cross-Module Integrations

- **Categories (`/categories`):** `expectsSizeGuide` and `defaultSizeGuideId` are exposed in `CatalogCategoryDto`, `catalog-classification.ts` DB/API, `classification-dialog.tsx`, and the Categories console table. Archived guides are rejected when saving defaults.
- **Product Creator & Editor:** Atomic `sizing` payload supported in `POST`/`PUT /admin/catalog/products/*/workspace` (gated by `sizing.assignments.manage`). `CreatorSizeGuideCard` computes live pre-save match checks and warns when changing Primary Category shifts the inherited guide. `VariantsCard` provides `QUICK_SIZE_PRESETS` batch chips.
- **Product Details:** `ProductSizeGuideCard` in the Organization tab displays live match stats, fit badge, model note, inline preview (with diagram), and an edit sheet including the **Matched option axis** override for multi-axis products.
- **Media Library:** `GuideEditorV2` reuses `AssetPickerDialog` (`visibility="PUBLIC"`, `assetType="IMAGE"`, `multiple={false}`). Diagram URLs resolve to `/api/media/public/${id}?rendition=pdp`.
- **Inventory:** `StockTable` displays `optionSummary` (color/size) on desktop and mobile cards (`listInventoryBalances` + `InventoryBalanceDto`). `InventoryItemDetail` gates `Tracking Mode` behind `inventory.units.manage`.
- **Supply Purchases:** Legacy `Fit evidence` tab removed.

## 7. Storefront Integration

- **PDP trigger (`PdpVariantSelector`):** Receives `guideAxisId={sizeAxis?.id ?? null}` so `Size & Fit Guide` attaches beside non-`"Size"` axes (e.g., `Abaya Length`, `Waist`, `Ring Size`). Single-SKU / `FIXED` guides display a contextual link under the options area.
- **Live stock (`loadPdpVariantStock`):** Quietly fetches `includeCartQuantity=1` after mount so SSR `force-cache` stays intact while `QuantityStepper` caps, `Only X left in stock` (1–3 units), and `SizeGuideDialog` stock labels stay live.
- **Customer dialog (`SizeGuideDialog`):** Multi-section WAI-ARIA tabs with keyboard navigation, section-scoped `in ↔ cm` toggle, open-ended range formatting (`≥38 in` / `≤40 in`), exact selection highlight via `selectedOptionValueId` + `CheckIcon`, `Out of stock` (`text-danger`), `Not in this option`, `Not offered`, fit badge, model note, diagram with `onError` fallback, and sticky-column scroll shadow.
- **Analytics:** Fires consent-gated first-party `SIZE_GUIDE_OPENED` (`{ productId }`) when opening the guide from any PDP trigger.

## 8. Security & Reliability Checklist

- Tenant isolation (`organization_id`) enforced on every query and composite FK.
- Diagrams require `asset_type = 'IMAGE'`, `visibility_class = 'PUBLIC'`, `status <> 'DELETED'`.
- `sizeOptionAxisId` validated to belong to the same organization and product.
- Autosave halts cleanly on `error`/`conflict` with explicit **Retry save** / **Reload latest** actions.
- Audit events emitted for create, publish, discard draft, restore version as draft, archive, restore, category default update, and product assignment update.

## 9. Deployment & Deferred Cleanup

1. Deploy database migration `3274_sizing_v2_redesign` first.
2. Deploy API before Admin and Storefront.
3. Run live desktop + mobile browser QA on Admin Sizing, Categories, Products, and Storefront PDP.
4. After production verification and a read-only row-count preflight on legacy `sizing.*` tables, schedule migration `3275` to drop legacy tables and remove legacy fallback routes/components.
