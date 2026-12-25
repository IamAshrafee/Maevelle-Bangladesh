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
- **Route Navigation Progress:** Rely on the single global debounced `<NavigationProgress />` (`components/navigation/navigation-progress.tsx`, wrapping `ActivityBar` with a `135ms` debounce and `data-nav-pending="true"` dimming on the tapped link or clickable card). **Never embed per-link or per-card navigation spinners** (such as `useLinkStatus` / `LinkPending` inside product cards, category pills, pagination links, hub cards, or bottom-nav tabs) or duplicate local `ActivityBar` elements inside headers, cards, or sheets—they flash on cached routes and shift layout. Feature surfaces (cart, checkout, sheets) must report background refreshes/mutations via `<TopProgressActivity />` (`components/navigation/navigation-progress-store.tsx`).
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
- **Global Scroll Memory (History-Entry-Keyed, Never Pathname-Only):** `<ScrollMemoryObserver />` (`components/navigation/scroll-memory-observer.tsx`, mounted once in `app/layout.tsx`) owns soft Back/Forward scroll restoration across Next.js App Router navigations using `window.history.scrollRestoration = 'manual'`, keyed by unique per-history-entry IDs (`__maevelleNavKey` on `history.state`, bounded 40-entry LRU in `sessionStorage` with in-memory fallback). Duplicate visits to the same URL in one history stack must never overwrite each other. Never pollute URLs with internal scroll parameters (e.g., `?scrollY=`).
- **Instant Pre-Paint Restoration (Never `smooth` on `POP`):** `apps/storefront/styles/base.css` keeps `html { scroll-behavior: auto; }` so route transitions, `#hash` jumps, and Back/Forward restores never visibly smooth-scroll across long pages. Back/Forward restores run synchronously before paint via `useLayoutEffect` with `behavior: 'instant'`. Reserve `behavior: 'smooth'` strictly for explicit user-triggered buttons (e.g., "Back to top").
- **Dual-Anchor Precision & Keyboard Focus Continuity:** Snapshots record `scrollY`, `scrollX`, `viewportWidth`, `docHeight`, and the clicked item's `data-scroll-anchor` + viewport `offsetTop`. On Back, restore exact pixel coordinates when `viewportWidth` and `docHeight` match; reconcile via the clicked anchor offset if the viewport resized or layout shifted. Any clickable product, wishlist, order, or collection card that navigates to a detail route should carry a stable `data-scroll-anchor="<domain>:<id>"` attribute (e.g., `product:<id>`, `wishlist:<id>`, `order:<id>`). Restore focus via `focus({ preventScroll: true })` strictly when the departing click was keyboard-triggered.
- **Immediate User-Input Abort:** Any pending async height/anchor restoration (`ResizeObserver` + `MutationObserver`, capped at `2000ms`) must abort immediately on `wheel`, `touchstart`, `touchmove`, `pointerdown`, or non-input scroll `keydown`.
- **Register Horizontal Rails:** Horizontal pill strips, applied filter chip bars, or thumbnail rails that should remember scroll position on Back must set `data-scroll-rail="<stable-id>"` and consult `readRestoredRailOffset` / `wasRailRecentlyRestored` from `lib/navigation/scroll-memory.ts` before running any auto-centering effect.
- **Pagination, Filter & Cache Continuity:** Keep shareable filters, sort order, search queries, and page numbers in URL search params (use `scroll={false}` for in-page filter/sort updates). For non-URL browsing state (such as guest wishlist filters or cursor-based "Load More" page depth), persist via `saveCurrentViewState` / `readCurrentViewState` from `lib/navigation/scroll-memory.ts`, restore before paint (`useLayoutEffect`), and reload/merge loaded cursor pages without collapsing back to page 1. Keep public query `gcTime` (`10m`) and `accountReadCache` TTL (`5m`, wiped on auth transitions) warm enough for normal comparison sessions.
- **Respect `bfcache`, Same-Document `#hash` Popstate & Overlay Isolation:** Never add `unload` / `beforeunload` handlers, never override `pageshow` (`event.persisted === true`) native `bfcache` restores or iOS edge-swipe-back previews, and clear pending `popstate` flags on same-pathname+search `#hash` traversals so subsequent forward links are never misclassified. Close ephemeral drawers, search overlays, sort popovers, mega-menus, and lightboxes on `pathname` changes and `popstate`, locking background scroll solely via `acquireScrollLock` (never `body { position: fixed }`).
- **Keep Chrome Calm on Restoration:** Fixed/auto-hiding headers (e.g., `MobileNavbar`) must listen to `SCROLL_RESTORED_EVENT`, cancel pending scroll rAF frames, and reset scroll deltas without flickering hidden on synthetic Back/Forward scroll jumps.

## 6. Gestural Bottom Sheets, Modals & Responsive Overlays
- **Use the single canonical primitive:** Build mobile-facing filters, sort menus, size guides, confirmations, quick pickers, order/success modals, and drawers on `BottomSheet` (`components/ui/bottom-sheet.tsx`)—either directly or via `ModalDialog` (`components/ui/modal-dialog.tsx`) and `ConfirmDialog` (`components/ui/confirm-dialog.tsx`). Do not invent one-off raw `<dialog>` or `fixed inset-0` overlay components with custom backdrops, scroll locks, or focus traps.
- **Responsive desktop presentation without duplicated markup:**
  - `desktopVariant="side"` (`lg+` right-hand drawer): Cart bag, catalog filters, and multi-control responsive sheets.
  - `desktopVariant="center"` (`md+` centered modal): Confirmations, privacy preferences, sort pickers, size guides, wishlist-to-bag pickers, and order confirmation modals.
  - `desktopVariant="bottom"`: Sheets intentionally anchored to the bottom across breakpoints.
  - **Keep specialized overlays separate:** Header search overlays, desktop mega-menus, full-height support chat (`ChatPanel`), desktop-only popovers (`SortControl` on `md+`), and full-screen dark media lightboxes remain dedicated patterns.
- **Direct-manipulation physics & zero drag re-renders:**
  - Active drags must mutate GPU-composited `transform` and backdrop `opacity` directly via DOM refs (no per-pixel React state updates and zero CSS transitions during drag).
  - Reuse `sheet-physics.ts` (`applySheetRubberBand`, `computeDragVelocity`, `shouldDismissSheet`, `computeBackdropProgress`, `shouldHandoffScrollToDrag`) for 1:1 downward tracking, elastic upward rubber-banding (paired with the bottom overscroll skirt so no gap peeks beneath), velocity + distance dismissal, and calm critically damped snap-back.
  - Avoid nested `overflow-y-auto` wrappers inside `BottomSheet` content so touch scroll-to-drag handoff works directly at `scrollTop <= 0` without triggering pull-to-refresh. Mark horizontally scrollable regions (e.g., size tables) with `data-sheet-no-drag=""`.
  - Keep a generous ~44px invisible touch zone around the subtle pill grabber (`data-sheet-handle`) and allow dragging from the header bar (`data-sheet-header`) on mobile even when scrolled down.
- **ScrollMemory-safe scroll locking & keyboard ergonomics:**
  - Always acquire locks through `acquireScrollLock(ownerId)` (`components/ui/scroll-lock.ts`). **Never use `body { position: fixed; top: -scrollY }`**—pinning `<body>` breaks iOS Safari `visualViewport` keyboard positioning and interferes with `ScrollMemoryObserver`.
  - Never mutate `window.history` or `__maevelleNavKey` to close a sheet; rely on passive `popstate` closing (`closeOnPopState`, enabled by default).
  - Track `window.visualViewport` (`scale === 1`) and let focused inputs scroll gently into view above the sticky footer (`env(safe-area-inset-bottom)` clearance) without auto-focusing text inputs on open.
- **Accessibility, stacking & reduced motion:**
  - Preserve `role="dialog"`, `aria-modal="true"`, properly linked `aria-labelledby` / `aria-describedby`, Tab focus trap, Escape closing only the topmost sheet, backdrop tap dismissal (disabled while busy via `dismissDisabled`), and immediate focus restoration to the trigger without stealing focus from a newer open overlay.
  - Clear any active `[data-pressed="true"]` highlights when a drag commits so `TouchPressObserver` never sticks pressed states.
  - Under `prefers-reduced-motion: reduce`, suppress vertical transforms and settle with calm opacity transitions while keeping dismissal responsive.

## 7. Forgiving Undo, Draft Persistence & Smart Recovery
- **Right-Size Undo vs. `ConfirmDialog`:**
  - **Use instant action + Undo toast** (`showStorefrontToast` with `durationMs: ACTION_TOAST_DURATION_MS` = `5500ms`) for low-stakes, cleanly reversible actions: removing a single cart item (or decrementing quantity `1 → 0`), removing a saved wishlist item, removing an applied promo/coupon code, and clearing active catalog filters.
  - **Keep `ConfirmDialog` (`BottomSheet`)** for genuinely high-stakes, security-sensitive, or non-atomic actions: deleting a saved account address, revoking active sessions, clearing an entire multi-item bag + coupons, stopping pending cart recovery, or starting a fresh guest bag.
- **Accessible, Single-Fire Action Toasts:**
  - Always route action buttons through `triggerStorefrontToastAction(revision)` (`components/ui/storefront-toast.ts`) so rapid double-taps cannot execute the callback twice, async Undo actions hold the toast open in a pending state, hover/focus/touch pauses auto-dismiss (`onBlurCapture` checks `contains(relatedTarget)`), and replacement error/retry toasts are never overwritten by stale dismissals.
  - Provide descriptive `ariaLabel` values on Undo buttons (e.g., `Undo removing Silk scarf`), meet comfortable mobile touch targets (`pointer-coarse:min-h-9`), and keep `StorefrontToastViewport` at `z-[60]` above `BottomSheet` (`z-50`) using `--storefront-bottom-clearance`.
  - Style toasts in Maevelle's warm porcelain & Berry editorial system (`bg-surface-container-lowest/94 border-border/80 shadow-floating`, soft linen medallion icon in `text-primary`, Berry Undo pill `bg-primary-fixed/75 text-primary`, and a pausing hairline countdown bar echoing `ActivityBar`). Reuse `StorefrontMotionProvider` (`components/motion/storefront-motion.tsx`, `<LazyMotion features={domAnimation}>` + `<MotionConfig reducedMotion="user">`) for toast spring physics and `<AnimatedListRow>` collapse/re-expand choreography in Bag and Wishlist.
  - When an optimistic or Undo action fails, roll back cleanly and surface a calm danger toast with the human-readable reason (and a `Retry` action where transient).
- **Privacy-Safe Draft Persistence:**
  - Wrap Web Storage access in `safeReadStorage` / `safeWriteStorage` / `safeRemoveStorage` (`lib/browser/safe-storage.ts`) so private browsing, disabled storage, quota limits, and SSR never throw or cause hydration mismatches.
  - Persist non-sensitive checkout contact/delivery drafts via `features/checkout/delivery-draft.ts` (versioned envelope, strict field allow-list, clamped lengths, debounced writes flushed on `pagehide`/`visibilitychange`). **Never persist payment details, card numbers, CVVs, passwords, OTPs, or auth tokens.** Clear drafts automatically on order completion, checkout reset, and shopper sign-out.
  - On coupon/form rejection, preserve the shopper's typed input in place with a calm inline explanation so typos can be tweaked without retyping.
- **Zero-Dead-End Recovery States:**
  - Zero search results show the searched query, a one-tap **Clear search** action, broader keyword/category suggestions, and recovery picks.
  - Over-filtered catalog/wishlist views identify the active filter(s) and offer single-chip removal plus a one-tap reset (paired with Undo on catalog filters).
  - Empty bag views bridge shoppers back to `/shop`, `/categories`, and (when saved items exist) `/wishlist`.
  - Stock/availability conflicts in the bag pair inline explanation with direct recovery (reduce to suggested quantity, save for later / move to Wishlist, or remove with Undo).
  - Error boundaries detect offline moments calmly (`navigator.onLine === false`) and always present a working **Try again** action without raw technical dumps.

## 8. Spatial Transitions & Layout Continuity with Motion
- **Async `domMax` & Strict `m.*` Only:** `StorefrontMotionProvider` (`components/motion/storefront-motion.tsx`) loads `domMax` asynchronously via `components/motion/motion-features.ts` inside `<LazyMotion features={loadMotionFeatures} strict>` + `<MotionConfig reducedMotion="user">`. Always import `m`, `AnimatePresence`, and `LayoutGroup` from `@/components/motion/storefront-motion` (or `motion/react`). **Never import the unoptimized `motion` object** directly in `apps/storefront`.
- **Keep What Already Wins:** Never replace `TouchPressObserver` (`press-*` tactile utilities) or `BottomSheet`'s direct-DOM `sheet-physics.ts` drag engine with Motion drag/tap handlers. Reserve Motion strictly for shared-element `layoutId` glides, fluid height/collapse disclosures, dynamic row enter/exit, numeric swaps, and calm media crossfades.
- **Scope Every `layoutId`:** Every `<MotionIndicator layoutId="..." />` or `layoutId` element must live inside a unique `<LayoutGroup id={`${useId()}-...`}>` so independent controls on the same page never fly across the screen to each other.
- **Zero Text Distortion:** Render shared-element active pills/rings as separate `aria-hidden="true"` `pointer-events-none` background layers (`<MotionIndicator />`) with labels positioned above (`relative z-10`). Use `layout="position"` on content rows so typography never stretches.
- **Scroll-Container Safety (`layoutScroll`):** Whenever a `layoutId` or `layout` animation lives inside a horizontally scrollable rail (e.g., `CategoryPillRail`, PDP thumbnail rail, `WishlistCategoryFilters`, `CatalogFilterChips`) or scrollable `BottomSheet`, mark the scroll container with Motion's `layoutScroll` prop and preserve `data-scroll-rail` restoration.
- **SSR / LCP Discipline (`initial={false}`):** Never hide above-the-fold SSR content at `opacity: 0` on first paint. Always pass `initial={false}` to `AnimatePresence` on mounted lists, tabs, counters, media frames, and accordions.
- **No Clipped Focus Rings at Rest:** Use `<MotionCollapse>` (or `<AnimatedListRow>`) for height/opacity disclosures so `overflow: hidden` applies *only* during active transition and restores `overflow: visible` via `transitionEnd` at rest. Always pair disclosures with `<MotionChevron>` when using a chevron indicator.
- **Calm, Critically Damped Feel:** Reuse `MAEVELLE_EASE`, `MAEVELLE_EXIT_EASE`, `MAEVELLE_SPRING`, `MAEVELLE_INDICATOR_SPRING`, `MAEVELLE_COUNTER_ENTER`, `MAEVELLE_COUNTER_EXIT`, `MAEVELLE_BADGE_POP_SPRING`, and `MAEVELLE_REDUCED_TRANSITION` (no bouncy overshoot; strictly interruptible mid-flight). Under `prefers-reduced-motion: reduce`, `<MotionConfig reducedMotion="user">` collapses positional/rotational motion cleanly.
- **Tactile Micro-Motion Standard (State Changes Only):**
  - Use `<RollingNumber>` / `<MotionCount>` (and `<RollingCountValue>` inside `CountBadge`) for changing quantities, totals, discounts, and badge counts: direction-aware subtle vertical tick (`±0.38em`), `tabular-nums`, reserved `min-w-[...ch]`, single `sr-only` accessible readout, and zero-CLS clipped cell.
  - **Animate state *changes*, never first paint:** never roll from `0` on mount/SSR hydration, pass `fromSkeleton` (via `useResolvedFromSkeleton`) when resolving out of `<InlineTokenSkeleton>` so first values crossfade quietly, and suppress animations while `document.hidden` (preventing wake storms after cross-tab sync).
  - **GPU-only hot paths & zero VRAM bloat:** animate `transform`, `opacity`, and `clip-path` only; never scatter permanent `will-change: transform` across product grids or repeating cards.
  - **Native scroll harmony:** never hijack or double-bounce native iOS Safari `overflow-x: auto` rails; use `overscroll-x-contain` plus `<ScrollRailFades>` + `useScrollRailEdges` (`opacity`-only passive gradient fades) while preserving `data-scroll-rail` back-navigation restoration.
  - **No `!important` overrides on `MotionIndicator`:** use `positionClassName` (e.g., `positionClassName="inset-x-3 bottom-0.5"` for active nav underlines).
- **Next.js App Router View Transitions Guardrail:** Do not layer brittle `document.startViewTransition()` hacks over `force-dynamic`, `loading.tsx`, or `ScrollMemoryObserver`. Re-evaluate React `<ViewTransition>` only after upgrading past `react@19.2.x` (`19.3+` required) and verifying zero regressions against iOS Safari swipe-back and manual Back/Forward scroll restoration.

## 9. Mobile Forms, Virtual Keypads, Autofill & Keyboard-Aware Chrome
- **Zero iOS Auto-Zoom (WCAG-Safe):** Every `<input>`, `<textarea>`, and `<select>` must render at `>= 16px` computed font size on phones, landscape phones, tablets, and coarse-pointer devices (`text-base lg:text-body-sm pointer-coarse:text-base` via `formControlClassName`). Never disable pinch-to-zoom (`maximum-scale=1` / `user-scalable=no`).
- **Exact Keypads, Capitalization & `enterKeyHint`:**
  - Phone fields: `type="tel"`, `inputMode="tel"`, `autoComplete="tel"` (or `"tel-national"` when a `+880` prefix chip is rendered outside the input).
  - Email fields: `type="email"`, `inputMode="email"`, `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, `autoComplete="email"`.
  - Promo/coupon/order lookup codes: `autoCapitalize="characters"`, `autoCorrect="off"`, `spellCheck={false}`, `autoComplete="off"`, `enterKeyHint="go"` or `"next"`.
  - Numeric/OTP/price fields: `inputMode="numeric"` or `"decimal"` (`autoComplete="one-time-code"` for SMS OTPs).
  - Search fields: `type="search"`, `inputMode="search"`, `enterKeyHint="search"`, `autoCorrect="off"`, `spellCheck={false}`.
  - Multi-field flows: `autoCapitalize="words"` on names, `"sentences"` on addresses/notes, `enterKeyHint="next"` on intermediate fields with `advanceFocusOnEnter(...)` from `lib/forms/mobile-form-utils.ts` to prevent premature submission.
- **Forgiving Normalization & Autofill Styling:**
  - Use `normalizeDigitsToAscii`, `isValidBdMobile`, `canonicalizeBdMobileForDisplay`, `normalizeEmailInput`, and `normalizePromoCodeInput` from `lib/forms/mobile-form-utils.ts` so Bangla digits (`০-৯`), `+880` prefixes, spaces, and stray whitespace work cleanly without fighting cursor position mid-typing.
  - Rely on global `:-webkit-autofill` / `:autofill` rules in `styles/base.css` (porcelain `--color-surface-container-lowest` + espresso `--color-on-surface`) so browser autofill matches Maevelle instead of flashing yellow or blue.
- **Keyboard-Aware Sticky Chrome:**
  - `KeyboardViewportObserver` (`components/ui/keyboard-viewport-observer.tsx`, mounted once in `app/layout.tsx`) uses passive `window.visualViewport` listeners (ignoring pinch-zoom `scale !== 1`) to toggle `<html data-keyboard-open="true">` and `--storefront-keyboard-offset` without per-frame React churn or `ScrollMemoryObserver` interference.
  - Non-essential fixed bottom navigation (`StorefrontBottomControls` / `BottomNav`) yields smoothly below `lg` while the soft keyboard is open (zero pointer events, `aria-hidden`/`inert` scoped to mobile), while `StorefrontToastViewport` clears `max(--storefront-bottom-clearance, --storefront-keyboard-offset)` and sticky checkout CTAs restore immediately when the keyboard dismisses (including Android Back-button dismissal).
- **Calm Validation & Submit Recovery:**
  - Validate late, clear early: never scold on the first keystroke. Validate on blur once touched or on submit; clear errors immediately when input becomes valid.
  - On invalid submit, call `scrollToFirstInvalidField(...)` (respecting `scroll-margin-top`/`bottom` and `prefers-reduced-motion`, focusing with `preventScroll: true` to avoid double-scrolls).
  - Animate inline errors smoothly via `Field`'s `.field-error-collapse` rule and preserve typed input on server rejection.

## 10. Product Photography, Gallery Physics & Lightbox Zoom
- **Zero-CLS, Warm Placeholders & LCP Safety:**
  - Always reserve explicit aspect ratios (`aspect-[3/4]` for catalog/bag/wishlist cards, `aspect-square` for PDP galleries, `aspect-[4/3]` for directory hubs) before paint.
  - Render product and catalog imagery through `<StorefrontImage>` (`components/ui/storefront-image.tsx`), keeping warm porcelain placeholders (`bg-surface-container-low`) and a fast `200ms` opacity reveal for genuinely uncached lazy images.
  - **Never hide LCP or cached imagery at `opacity: 0`.** Mark above-the-fold hero/primary imagery with `priority` (`loading="eager"`, `decoding="sync"`, `fetchPriority="high"`, instant opacity). For lazy images, check `img.complete && img.naturalWidth > 0` synchronously before paint so Back navigation (`ScrollMemoryObserver`) and fast frame switches paint instantaneously with zero fade delay.
  - Always retry one unversioned `/api/media/public/` URL via `stripMediaVersion` / `stripMediaVersionFromSrcSet` before rendering a calm porcelain monogram/icon fallback instead of a broken browser icon.
- **Data-Aware Predictive Preloading:**
  - Use `preloadImageUrls(...)` and `getAdjacentIndices(...)` (`lib/media/preload.ts`) to warm adjacent gallery frames (`index - 1`, `index + 1`).
  - Strictly respect `navigator.connection?.saveData` and constrained network types (`slow-2g`, `2g`). Never speculatively download zoom renditions (`rendition=zoom`) before a shopper explicitly opens a viewer or lightbox.
- **Hover-Only Secondary Angles on Cards:**
  - Gate `ProductCard` alternate-angle loading on explicit mouse hover (`event.pointerType === 'mouse'`) and crossfade inside Tailwind's `@media (hover: hover)` `group-hover:opacity-100` so touch taps never get stuck on swapped images and initial grids stay light.
  - Keep `data-press-media=""` and `data-scroll-anchor` intact across card artwork updates.
- **Dual-Experience PDP Gallery (`features/pdp/pdp-gallery.tsx`):**
  - Mobile/touch (`< lg`): native CSS `scroll-snap-type: x mandatory` with `overscroll-x-contain` and passive `requestAnimationFrame`-throttled scroll sync—never fight vertical page scrolling.
  - Desktop (`lg+`): in-place click-to-zoom (`2.25x`) with direct-DOM `transform-origin` pointer pan, restrained Prev/Next porcelain medallions, keyboard arrows (`ArrowLeft` / `ArrowRight`, `Enter`/`Space` zoom, `Escape` exit zoom), thumbnail rail (`layoutScroll` + scoped `layoutId`), and dedicated fullscreen expand control.
- **Unified iOS Photos-Style Lightbox (`components/ui/media-lightbox.tsx` & `lightbox-physics.ts`):**
  - Build fullscreen photo/review/chat viewers on `<MediaLightbox>` rather than creating new raw `<dialog>` or `fixed inset-0` lightboxes with duplicated scroll locks or gesture code.
  - Keep all gesture math pure inside `components/ui/lightbox-physics.ts` and mutate GPU-composited `translate3d` + `scale` directly via DOM refs with zero per-pixel React state updates during pinch, pan, swipe, or vertical drag-to-dismiss.
  - Pair active direct-DOM tracking with Motion's imperative `animate()` + `MAEVELLE_LIGHTBOX_SPRING` (carrying finger release velocity and immediately cancellable on touch-down) for snap-back/zoom settles, `<AnimatePresence initial={false}>` for calm frame crossfades/slides, `<LayoutGroup>` + `layoutScroll` + `<MotionIndicator>` on thumbnail rails, and `<MotionCount>` for rolling counters.
  - Scope `touch-action: none` strictly *inside* the active fullscreen lightbox zoom stage; never disable native pinch-zoom on the main document viewport.
  - Reuse `acquireScrollLock(ownerId)` (`components/ui/scroll-lock.ts`, never `body { position: fixed }`), trap and restore focus, announce slide/zoom updates politely, close passively on `popstate` (never mutating `__maevelleNavKey`), clear active `[data-pressed="true"]` highlights on drag start, and honor `prefers-reduced-motion: reduce`.

## 11. Instant-Feel 3-Tier Wait Architecture & Zero-CLS Micro-Slots
- **3-Tier Wait Classification:**
  - **Tier 1 (Zero Wait — Static & Persistent):** Keep app shell chrome (`StorefrontHeader`, `StorefrontFooter`, `BottomNav`, `NavigationProgress`, `ScrollMemoryObserver`, toast viewport) mounted in persistent layouts. Static/editorial routes (`/policies/*`) must never mount `loading.tsx` skeletons or trigger unnecessary loading bars.
  - **Tier 2 (Instant Seed — Continuity):** Populate `lib/navigation/pdp-seed-store.ts` from product cards, search hits, wishlist items, and cart lines so `<PdpRouteLoading>` renders already-known display continuity (hero image, title, base price, rating pill, breadcrumbs) on Frame 1—never faking live transactional truth (exact stock, purchasable variant button state, promo validation, or checkout totals). Keep catalog/search grids mounted during filter, sort, chip removal, and pagination updates via `CatalogTransitionProvider` / `CatalogTransitionLink` (`useTransition`) instead of wiping visible results to a blank skeleton.
  - **Tier 3 (Scoped Dynamic — Live Delta Only):** Isolate slow secondary data (PDP reviews via `PdpReviewsSection`, recommendations via `PdpRecommendations`, cart/account live deltas) inside focused `<Suspense>` or async boundaries so they never block primary hero/CTA streaming.
- **Anti-Flash Loading Threshold (`180ms` Delay / `250ms` Min Display):**
  - Wrap cold-load skeletons (`loading.tsx`, delayed review/search fallbacks) in `<DelayedFallback>` and gate transient pending cues (top progress bar, catalog opacity soften, `"Updating…"` label) with `useDelayedLoading` (`components/ui/delayed-loading.tsx`).
  - Fast hits (`< 180ms`) must show zero skeleton or progress bar flash; once a loading state crosses the threshold, hold it for at least `250ms` so it never snaps in and out for a single frame.
- **Disciplined Intent Prefetching:**
  - Use `useIntentPrefetch` (`lib/navigation/intent-prefetch.ts`) or `<IntentPrefetchLink>` (`components/navigation/intent-prefetch-link.tsx`) on high-probability targets (product cards, search suggestions, wishlist/cart links, category pills, directory hubs, desktop nav, policy links).
  - Always debounce mouse hover (`80ms`), trigger immediately on keyboard `focus` / touch `pointerdown`, deduplicate per session, and opt out automatically on `navigator.connection?.saveData` or `2g` / `slow-2g` (via `shouldAllowSpeculativePreload`).
- **Fixed-Geometry Zero-CLS Micro-Slots:**
  - Reserve explicit fixed/minimum heights, widths, and aspect ratios on every dynamic micro-slot above primary CTAs (PDP rating + availability row `min-h-8` / `min-w-[5.25rem]`, price row `min-h-[2.25rem] lg:min-h-[2.5rem]`, SKU slot `min-h-[1.25rem]`, `aspect-[3/4]` cards, `aspect-square` PDP media) with `tabular-nums` for dynamic numbers so **Add to Bag**, **Buy Now**, variant selectors, and header controls never shift when live deltas resolve.

## 12. Chrome-First Rendering, Inline Token Skeletons & Zero-Shift Parity
- **Never skeletonize known static chrome:** Page headings, section headings, table column headers (`Bag items`, `Quantity`, `Total`), summary row labels (`Subtotal`, `Delivery`, `Discount`, `Total`, `Merchandise total`), static notices/disclaimers, policy links, static button shells (`Add to Bag`, `Buy now`, `Checkout`, `Filter`, `Sort`), and known breadcrumb roots (`Categories`, `Collections`) must render immediately on Frame 1.
- **Value-only `InlineTokenSkeleton`:** For changing inline values (counts, prices, dates, unknown titles, unknown breadcrumb segments, SKUs), always render `<InlineTokenSkeleton preset="..." />` (`components/ui/inline-token-skeleton.tsx`) **inside the exact real typography element** (`<h1>`, `<p>`, `<span>`, `<dd>`) using `h-[0.88em] align-[-0.1em]` and `ch`-unit widths—never standalone arbitrary-height `<div>` bars (`h-3`, `h-4`, `h-6`). Cover singular/plural nouns with `preset="count-phrase"` (`[██ pieces] in bag`) so grammar never flickers, and never display fake placeholders like `0` or `৳0` as live values.
- **Locked numeric columns:** Wrap right-aligned monetary totals and counters in `NumericValueSlot` (or `tabular-nums` + explicit `min-w-[...ch]`).
- **Strict single-line breadcrumbs:** `Breadcrumb` (`components/ui/breadcrumb.tsx`) stays `flex-nowrap whitespace-nowrap min-h-[1.25rem] overflow-hidden` with `shrink-0` ancestor links and `min-w-0 truncate` on the final/current segment so long product titles never wrap on 360px–390px viewports or push the PDP gallery downward.
- **1:1 structural skeleton parity:** Repeating cold skeletons (`CartLineSkeleton`, `ProductGridSkeleton`, `DirectoryHubGridSkeleton`, `WishlistCardSkeleton`, `OrderListSkeleton`, `AddressListSkeleton`) must match their real component's exact `aspect-ratio`, padding, border radius, grid tracks, and typography line boxes.

## 13. Optimistic UI & Mutation Safety Standard
- **Strict Tier Boundaries (Optimistic vs. Server-Authoritative):**
  - **Tier A — Instant Optimistic:** Wishlist heart toggles, Add-to-Bag count delta (with immediate rollback on rejection), and non-financial preference toggles (such as selecting a default saved shipping address).
  - **Tier B — Optimistic + Coalesced:** Bag and mini-cart quantity steppers (`+` / `-`). Update UI on Frame 1 via exact `BigInt` 4-decimal math (`features/cart/optimistic-money.ts`), debounce outbound `PATCH` per line (`~300ms` via `features/cart/optimistic-queue.ts`), and never send colliding requests.
  - **Tier C — Optimistic + Undo Window:** Single-line bag removal (and stepper `1 → 0`) and wishlist item removal. Collapse the row immediately on Frame 1, defer the destructive server `DELETE` until the `5.5s` Undo toast expires (or a flush barrier fires), and cancel the timer locally on Undo for zero-race restoration in the exact original list position.
  - **Tier D — Strictly Server-Authoritative (Never Faked):** Coupon/promo code validation (display `<InlineTokenSkeleton>` on discount/total while validating), dynamic shipping/tax quotes, checkout order placement, payments, and irreversible account/security actions. Never invent discounts, unit prices, or order truth on the client.
- **Single Authoritative Layer & Race Protection:**
  - Keep `state.confirmed` strictly authoritative for versions and transactional commands; render projected UI from the memoized `displayCart(snapshot)` overlay (`features/cart/types.ts`) and keep `confirmedCartCount(snapshot)` / `useWishlistSummary()` synchronized across navbar, bottom nav, drawer, bag page, PDP, and product cards.
  - Protect every optimistic entity with monotonic sequence IDs (`seq`) so stale in-flight responses never overwrite newer user intent, and fence non-forced background `refresh()` calls while local optimistic edits are dirty.
  - Fail fast when `navigator.onLine === false` instead of queuing stuck ghost optimistic state.
- **Smart Rollback, Stock-Cap Clamping & Retry:**
  - On transient network/5xx errors, roll back cleanly to the exact prior confirmed snapshot and emit a quiet Retry toast (`showStorefrontToast`) whose action replays idempotently.
  - On stock/limit rejections (`UNAVAILABLE`, `INSUFFICIENT_STOCK`, `LIMIT_EXCEEDED`), refresh the authoritative `CartView`, clamp cleanly to `commerceReview.issues[].suggestedQuantity` when provided, and surface a clear recovery message.
- **Checkout Flush Barrier:**
  - Never disable **Checkout** merely because a debounced quantity edit or deferred Undo removal is pending. When **Checkout** starts (`features/checkout/components/checkout-entry.tsx`), immediately invoke `cartStore.flushOptimistic()`, dismiss forced Undo toasts, read the freshly flushed `cart.intentRevision`, and halt Checkout navigation with a clear recovery notice if flushing fails.
  - Also flush pending optimistic cart mutations on `visibilitychange` (hidden) and `pagehide`.
- **No Spinners on Optimistic Controls:**
  - Never render loading spinners or disabled-flicker states on controls that resolve optimistically (wishlist hearts, cart quantity `+`/`-`, cart line removal, default address toggle). Keep background sync quiet unless an error or stock clamp occurs.

## 14. Cross-Tab State Sync & URL State Continuity Standard
- **Dual-Transport, Loop-Free Cross-Tab Sync:** Use `storefrontCrossTabSync` (`lib/browser/cross-tab-sync.ts`: `BroadcastChannel('maevelle:storefront-sync:v1')` primary + `localStorage` fallback `maevelle:storefront-sync:fallback:v1`) with ephemeral `tabId`, monotonic `seq`, `nonce` deduplication, schema `version`, and hard `inReceive` re-broadcast suppression. Receiving a peer event must **never** re-broadcast the event, **never** re-trigger a server mutation, and **never** spam duplicate Undo/Retry/Added toasts in background tabs. Keep `cartStore` on its single authoritative `maevelle:cart-coordination:v1` channel while recording revision stamps into `storefrontCrossTabSync`.
- **Conflict Safety:** When a peer tab broadcasts a newer cart or wishlist state while the current tab has active in-flight optimistic intent (`hasPendingOptimistic()` / `draining` / `mergeInFlight`), defer the remote reconciliation until the local mutation settles instead of clobbering newer shopper intent.
- **Strict Privacy & Cross-Tab Sign-Out Purge:** Never put emails, phones, shipping addresses, auth tokens, passwords, OTPs, or payment details into URLs, `BroadcastChannel` payloads, or shared sync storage. On `SESSION_SIGNED_OUT` / confirmed sign-out transition, every peer tab must immediately clear `accountReadCache`, non-public `QueryClient` entries, and `clearAllCheckoutDeliveryDrafts()`, and drop auth-only views off screen without requiring a manual refresh.
- **Suspended Mobile Tab Wake-Up Reconciliation:** Record domain revisions (`cart`, `wishlist`, `session`, `preferences`) in `maevelle:storefront-revisions:v1` and inspect `hasRemoteRevision(...)` inside `subscribeReturnRevalidation` (`visibilitychange`, `pageshow` when `event.persisted`, `online`) so backgrounded mobile tabs catch up immediately without hammering APIs on unchanged tab switches. Never attach legacy `unload` listeners (`bfcache` safe).
- **Validated, Normalized, Default-Omitted URL Schemas:** Keep shareable PDP variants (`?variant=<uuid>`), catalog/search filters, sort order, page numbers, and order history filters strictly typed, bounded, deduplicated, and deterministically sorted (`lib/navigation/url-state.ts`, `features/catalog/search-params.ts`, `features/pdp/variant-selection.ts`). Omit default/empty values (`RECOMMENDED` on `/shop`/`/sale`/`/collections`, `NEWEST` on `/categories`/`/new-arrivals`, `RELEVANCE` on search, `pageSize=24`, `page=1`), preserve SEO canonicals without query params, and quietly strip malformed/invalid params (while keeping valid `utm_*`/click-ID attribution params and `#hash`).
- **History & Scroll Restoration Discipline:** Use shallow in-place `replaceUrlInPlace(...)` (`replaceHistoryUrlPreservingNavKey` in `lib/navigation/scroll-memory.ts`) for PDP variant toggles and invalid-param normalization—never `router.push` and never raw `history.replaceState(null, ...)`—so Next.js internal `history.state` and `__maevelleNavKey` stay intact, scroll never snaps to `y = 0`, and pressing Back once returns straight to the collection page. Always use `{ scroll: false }` for in-page catalog filter/sort updates.
- **Checkout Multi-Tab Integrity:** On `CART` checkouts, compare `cart.intentRevision` against `draft.source.cartRevision` as peer-tab cart updates arrive; display a calm warning notice with a one-tap **Update from bag** reconciliation action and block stale order placement until reconciled.
