# Maevelle Storefront Native-App Interaction Rule

This rule applies to every task building, refactoring, or auditing interactive UI in `apps/storefront`.

## 1. Zero Browser-Default Tap Artifacts
- **Never re-enable `-webkit-tap-highlight-color`.** `apps/storefront/styles/base.css` sets `-webkit-tap-highlight-color: transparent` on `html` so it inherits across buttons, links, inputs, and delegated React click containers (e.g., clickable cards). Do not override it or scatter local `[-webkit-tap-highlight-color:transparent]` hacks.
- **Match `border-radius` on the interactive element itself.** Never put `rounded-*` only on an outer wrapper or inner icon while leaving `<button>` or `<a>` square; focus rings and hit areas must match the visible control shape.
- **Prevent clipped focus rings.** Inside `overflow-hidden` containers (such as `QuantityStepper`), apply `focus-visible:-outline-offset-2` instead of allowing the default outer `outline-offset` to clip.

## 2. Two-Layer Native Feedback System

### Layer A — Immediate Press Feedback (0–50 ms, Quick-Tap & Scroll-Safe)
`TouchPressObserver` (`components/ui/touch-press-observer.tsx`, mounted once in `app/layout.tsx`) uses a single delegated pointer/scroll listener to toggle `data-pressed="true"`:
- Cancels immediately if a touch pointer moves > `8px` or the page scrolls (passive listener) so swiping over cards or carousels never flashes press states.
- Arms after `24ms` on touch and holds valid brisk quick-taps for a minimum visible beat of `95ms` so the eye registers them cleanly.
- Do not attach heavy per-element pointer listeners to replicate this. Mark custom non-button/non-link clickable wrappers with `data-pressable=""` when needed.

Use the asymmetric `@utility` classes in `styles/theme.css` (press-in `45ms` ease-out, release `170–200ms` `cubic-bezier(0.22, 1, 0.36, 1)`) and the `@custom-variant pressed` variant:

| Utility | Pressed Effect | Use For |
| --- | --- | --- |
| `press-cta` | `scale: 0.975` + `brightness(0.94)` | Primary/secondary buttons, modal/drawer CTAs, interactive surfaces |
| `press-icon` | `scale: 0.92` + `brightness(0.93)` (+ `pressed:bg-*` wash on `IconButton`) | Compact circular/square icon buttons (search, bag, wishlist, close, arrows) |
| `press-chip` | `scale: 0.96` + `brightness(0.95)` | Pills, chips, tabs, toggles, color swatches, stepper buttons, thumbnails |
| `press-link` | `opacity: 0.58` (no `transform`) | Standalone text links, footer links, breadcrumbs, announcement links |
| `press-row` | Surface tint shift (no `transform`) | Full-width menu/sort/search rows and containers that must not create a stacking context |
| `press-card` + `data-press-media=""` | Inner artwork `scale: 0.985` + `brightness(0.96)` (no `transform` on outer card) | Product cards, wishlist cards, and large clickable cards with overlays |

- **Never use bare `active:scale-*`** without reduced-motion protection, and **never use `transition-all`**.
- **Never swap reduced motion for "dead" feedback.** Under `prefers-reduced-motion: reduce`, press utilities hold `scale: 1` and shift `opacity` / surface tone so every tap remains visibly confirmed.
- **Avoid `transform` on large layout containers** that host sticky, fixed, or floating overlays; use `press-row` or `press-card` (`data-press-media`) instead.

### Layer B — Action, State & Navigation Feedback (Post-Tap)
- **Zero-CLS Async Buttons:** Mutation buttons (`Add to Cart`, `Apply Coupon`, `Save`, `Checkout`, form submits) must transition immediately to a pending state, disable repeat submission, set `aria-busy="true"`, and **lock rendered width/height** (use `<Button loading={...} loadingLabel="..." />`, which hides children with `invisible` and overlays a centered `Spinner`). Use `confirmed` / `confirmedLabel` (or an equivalent locked `Added ✓` overlay) for calm post-success reassurance.
- **Optimistic Toggles & Badge Pops:** Keep wishlist toggles, quantity adjustments, and variant selection snappy with graceful error rollback, using `fly-to-target.ts` (`flyDotToTarget`, `showButtonBubble`, `bounceControl`) where applicable.
- **Route Navigation Progress:** Rely on the global debounced `<NavigationProgress />` (`components/navigation/navigation-progress.tsx`, wrapping `ActivityBar` with a `135ms` debounce and `data-nav-pending="true"` link dimming) rather than adding per-page spinners that flash on cached routes.
- **Non-Intrusive Toasts:** Emit copy/status/error confirmations via `showStorefrontToast(...)` (`components/ui/storefront-toast.ts`). `StorefrontToastViewport` reads `--storefront-bottom-clearance` so it clears the bottom nav, privacy notice, and sticky mobile bars safely, with `aria-live` announcements.

## 3. Accessibility & Focus States (WCAG)
- **Never strip `:focus-visible` outlines** without an equivalent shape-matched visible indicator (`focus-visible:outline-2 focus-visible:outline-focus` or `focus-visible:ring-2 focus-visible:ring-focus`).
- **Keep form inputs unmistakable.** Text inputs, search bars, selects, and textareas must preserve a clear border + ring focus state (`focus:border-primary focus:ring-2 focus:ring-primary/15` or the shared `formControlClassName`).
- **Keyboard-focus wrapped native controls.** For custom `sr-only` checkbox/radio tiles (e.g., `RadioCard`), style `has-[:focus-visible]:outline-*` on the visible `<label>` or indicator so keyboard navigation is always obvious.

## 4. Natural Content Selection, Touch & Hover
- **Keep content selectable.** Apply `select-none` and `-webkit-touch-callout: none` strictly to UI controls and chrome. Never disable text selection globally or on product titles/descriptions, prices, SKUs, phone numbers, coupon codes, or order details.
- **Keep `<a>` links long-pressable.** Do not apply `-webkit-touch-callout: none` to anchor elements (`<a>`) so mobile shoppers can still preview, copy, or open links.
- **Preserve natural scrolling & zoom.** Rely on global `touch-action: manipulation` on controls to avoid double-tap zoom delays without blocking pinch-to-zoom or scroll momentum.
- **Guard hover styles.** Rely on Tailwind CSS v4's built-in `hover:` (compiled inside `@media (hover: hover)`). Do not write unguarded `:hover` rules in custom CSS.

## 5. Back-Navigation, Scroll Memory & Browsing Continuity
- **Global Scroll Memory:** `<ScrollMemoryObserver />` (`components/navigation/scroll-memory-observer.tsx`, mounted once in `app/layout.tsx`) owns soft Back/Forward scroll restoration across Next.js App Router navigations using `window.history.scrollRestoration = 'manual'`, keyed by unique per-history-entry IDs (`__maevelleNavKey` on `history.state`, bounded 40-entry LRU in `sessionStorage` with in-memory fallback). Never pollute URLs with internal scroll parameters (e.g., `?scrollY=`).
- **Keep default scroll behavior instant.** `apps/storefront/styles/base.css` keeps `html { scroll-behavior: auto; }` so route transitions, `#hash` jumps, and Back/Forward restores never visibly smooth-scroll across long pages. Reserve `behavior: 'smooth'` strictly for explicit user-triggered buttons (e.g., "Back to top").
- **Anchor navigable list cards:** Any clickable product, wishlist, order, or collection card that navigates to a detail route should carry a stable `data-scroll-anchor="<domain>:<id>"` attribute (e.g., `product:<id>`, `wishlist:<id>`, `order:<id>`) so Back restoration re-aligns to the tapped item even when banners, streaming content, or lazy media shift document height.
- **Register horizontal rails:** Horizontal pill strips or carousels that should remember scroll position on Back should set `data-scroll-rail="<stable-id>"` and consult `readRestoredRailOffset` / `wasRailRecentlyRestored` from `lib/navigation/scroll-memory.ts` before running any auto-centering effect.
- **Preserve URL and cursor-paginated browsing state:** Keep shareable filters, sort order, search queries, and page numbers in URL search params (use `scroll={false}` for in-page filter/sort updates). For non-URL browsing state (such as guest filters or cursor-based "Load More" page depth), use `saveCurrentViewState` / `readCurrentViewState` from `lib/navigation/scroll-memory.ts` and merge fresh page-1 revalidations in place instead of collapsing previously loaded pages.
- **Respect bfcache, `#hash` links, and user input:** Never override `pageshow` (`event.persisted === true`) native bfcache restores, explicit `#fragment` forward navigations, or skip-to-content links. Pending async scroll restorations must cancel immediately on any user wheel, touch, pointer, or scroll-key input.
- **Close ephemeral overlays on traversal:** Drawers, search overlays, mega-menus, and sheets mounted in persistent layouts must close on `pathname` changes and `popstate` so Back navigation never traps shoppers behind a stale backdrop or body scroll lock.
