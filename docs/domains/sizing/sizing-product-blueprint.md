# Maevelle — Sizing & Fit Product & Operator Blueprint (V2)

**Status:** Approved & implemented (commit `fc30c2e3`)  
**Technical reference:** [`sizing-architecture.md`](sizing-architecture.md)

---

## 1. Outcome

Sizing V2 keeps women's fashion sizing simple for operators and trustworthy for shoppers using **one concept: `Size Guide`**.

Operators do **not** configure domains, size systems, canonical definitions, or mapping tables.

## 2. Admin Navigation (3 Focused Pages)

| Page | Route | Purpose |
| --- | --- | --- |
| **Guides** | `/sizing` | Search, filter, create (`/sizing/new`), edit (`/sizing/[guideId]`), preview, copy as chat text, duplicate, archive/restore |
| **Category Defaults** | `/sizing/category-defaults` | Assign one default guide per category, view parent inheritance, toggle `Expects guide` |
| **Needs Attention** | `/sizing/attention` | Actionable issues only: missing guides, unmatched sizes, ambiguous matches, unpublished changes, empty sections |

Legacy routes (`/sizing/guides`, `/sizing/assignments`, `/sizing/standards`, `/sizing/mappings`, `/sizing/settings`, `/sizing/sizes`, `/sizing/measurements`, `/sizing/domains`) redirect cleanly to the V2 routes.

Every Sizing V2 page also includes the **`How it works`** slide-over sheet (`sizing-help.tsx`) and contextual info tooltips (`SizingHelpTooltip`) with concrete examples.

## 3. Simple 3-Step Operator Workflow

1. **Create a Size Guide** from one of 16 women's fashion starter templates (or Blank). Templates only provide structure (sections, columns, row labels) — never fake measurements. Enter real values inline or paste from Excel/Google Sheets. Edits autosave as a draft; click **Review & Publish** when ready.
2. **Set Category Defaults** so new products inherit automatically (e.g., set **Tops** → Shirt Guide; child categories like **Cotton Tops** inherit it automatically). Turn off **Expects guide** for non-sized categories (hairpins, bags, earrings, nail glue).
3. **Fine-tune on Products (optional):** Override the guide, hide it, pick a specific **Matched option axis** for multi-axis products, and add an optional **Fit badge** (`Runs small` / `True to size` / `Runs large`) or **Model note** (e.g., `Model is 5'5", wearing size S`).

## 4. Real Maevelle Product Examples

| Product Type | Recommended Setup |
| --- | --- |
| Women's Shirt / Kurti | Single `Size Chart` (`PER_SIZE`: `XS–XXL`, `inch`), Bust/Waist/Shoulder/Length/Sleeve |
| 3-Piece Suit | Multi-section: `Kameez` (`PER_SIZE`), `Bottom` (`PER_SIZE`), `Dupatta` (`FIXED`: `2.5 m × 1.0 m`) |
| Abaya (50–60) | `PER_SIZE` rows `50–60`, matched against `Abaya Length` axis |
| Bottoms / Leggings | Range sizes (`S/M–XL/2XL`) or numeric waist |
| Footwear | `EU 35–42` with `Foot Length (cm)` |
| Headwear / Scarves | `PER_SIZE` (`M (56-58cm)`) or `FIXED` dimensions |
| Rings / Jewelry | `Product dimensions` in `mm` (keeps exact unit, no `in/cm` toggle) |
| Hairpins, Bags, Earrings, Nail Glue | Leave `Expects guide` **OFF** on category (or select `No size guide` on product) |

## 5. Approved Product Behaviors (D1–D6)

- **D1:** Out-of-stock sizes on Storefront PDP remain **strikethrough and clickable** so shoppers can still inspect measurements (CTA displays `Out of stock`).
- **D2:** Uncarried chart rows (guide lists `XS–XXL`, product sells `S, M, L`) stay visible, dimmed and labeled `Not offered`.
- **D3:** Sub-category inheritance walks up the parent category chain and displays the exact source (`Inherited from: Tops`).
- **D4:** Subtle `Only X left in stock` cue displays on PDP when live sellable stock is `1–3` units.
- **D5:** Optional product-level `Fit badge` and `Model note` appear on PDP and inside the Size & Fit Guide.
- **D6:** Legacy `Supplier sizing evidence` tab removed from Supply Purchases.

## 6. Cell Input & Auto-Matching Rules

- Exact: `38` → `38 in`
- Range: `36-38` → `36–38 in` (open-ended ranges display `≥38 in` / `≤40 in`)
- Approximate: `~38` → `≈38 in`
- Pasted trailing units (`38"`, `96 cm`) are stripped automatically
- Non-numeric equivalents (`UK 8`, height ranges): use a **Text / Label** column
- Automatic aliases: `2XL ↔ XXL`, `S ↔ SM ↔ Small`, `Free Size ↔ One Size ↔ OS`, `M（56-58cm） → M`
- Custom aliases can be added per row inside the row editor sheet

## 7. Verification & Remaining Gates

- Verified via package builds, TypeScript checks (`@maevelle/admin`, `@maevelle/storefront`), pure contract tests, live PostgreSQL integration tests (`sizing-v2.test.ts` on `maevelle_test`), and Admin layout/rendering tests.
- **Still pending before closing acceptance:**
  1. Live interactive browser QA on desktop + mobile viewports (Admin Sizing, Categories, Products, Storefront PDP).
  2. Production migration `3274` rollout on `maevelle.bd`, followed later by `3275` legacy table retirement.
