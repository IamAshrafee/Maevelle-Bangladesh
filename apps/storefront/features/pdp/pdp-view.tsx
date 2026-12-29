'use client';

import {
  compareMoneyAmounts,
  type StorefrontProductDto,
} from '@maevelle/contracts';
import type { PublicSizeGuideV2Dto } from '@maevelle/contracts/sizing';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  beginAnchoredErrorScope,
  bounceControl,
  captureSourceRect,
  flyDotToTarget,
  notifyBagAdded,
  showButtonBubble,
} from '@/components/commerce/fly-to-target';
import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import { SizeGuideDialog } from '@/components/size-guide-dialog';
import { MotionCollapse } from '@/components/motion/storefront-motion';
import { Breadcrumb, type BreadcrumbItemDef } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { HeartIcon } from '@/components/ui/icons';
import { useKeyboardOpen } from '@/components/ui/keyboard-viewport-observer';
import { cartIssue, isTransientCartIssue } from '@/features/cart/errors';
import { ChatProductContext } from '@/features/chat/page-context';
import {
  CheckoutEntry,
  useCheckoutEntryController,
} from '@/features/checkout/components/checkout-entry';
import { currentCommerceConsent, permitsAnalytics } from '@/lib/analytics/consent';
import {
  createBrowserCommerceEvent,
  publishCommerceEvent,
  storefrontAnalyticsSessionId,
} from '@/lib/analytics/events';
import { publicMediaPath } from '@/lib/media/url';
import { replaceUrlInPlace } from '@/lib/navigation/url-state';
import {
  PdpCommercialHeader,
  type AvailabilityTone,
  type PriceDisplay,
} from './pdp-commercial-header';
import { loadPdpVariantStock, type PdpVariantStockSnapshot } from './load-variant-stock';
import { PdpGallery } from './pdp-gallery';
import { PdpProductDetails } from './pdp-product-details';
import { PdpPurchaseBadge } from './pdp-purchase-badge';
import { PdpStickyBar } from './pdp-sticky-bar';
import { PdpTrustGrid } from './pdp-trust-grid';
import { PdpVariantSelector, type OptionValueState } from './pdp-variant-selector';
import {
  buildPdpVariantUrl,
  initialVariantOptions,
  resolveInitialVariant,
} from './variant-selection';

export interface PdpViewProps {
  readonly initialVariantId?: string | undefined;
  readonly product: StorefrontProductDto;
  readonly guide: PublicSizeGuideV2Dto | null;
  readonly currency: string;
  readonly breadcrumbs?: readonly BreadcrumbItemDef[] | undefined;
  readonly wishlisted?: boolean | null;
  readonly wishlistPending?: boolean;
  readonly onWishlistToggle?: (preferredVariantId: string | null) => void;
  readonly onAddToCart: (variantId: string, quantity: number) => Promise<void>;
  readonly busy: boolean;
  readonly cartMessage: string;
  readonly cartEpoch?: number;
}

export function PdpView({
  initialVariantId,
  product,
  guide,
  currency,
  breadcrumbs,
  wishlisted = false,
  wishlistPending = false,
  onWishlistToggle,
  onAddToCart,
  busy: cartBusy,
  cartMessage,
  cartEpoch = 0,
}: PdpViewProps) {
  const keyboardOpen = useKeyboardOpen();
  const checkoutController = useCheckoutEntryController();

  const fallbackBreadcrumbs = useMemo((): readonly BreadcrumbItemDef[] => {
    const items: BreadcrumbItemDef[] = [
      product.primaryCategory
        ? { label: 'Categories', href: '/categories' }
        : { label: 'All Pieces', href: '/shop' },
    ];
    if (product.primaryCategory) {
      items.push({
        label: product.primaryCategory.name,
        href: `/categories/${product.primaryCategory.path}`,
      });
    }
    items.push({ label: product.title, current: true });
    return items;
  }, [product]);

  const effectiveBreadcrumbs = breadcrumbs ?? fallbackBreadcrumbs;

  const browseSimilarHref = product.primaryCategory
    ? `/categories/${product.primaryCategory.path}`
    : '/shop';

  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);

  const [selected, setSelected] = useState<Record<string, string>>(() =>
    initialVariantOptions(product, initialVariantId),
  );
  const [activeMedia, setActiveMedia] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    message: string;
    tone: 'danger' | 'info';
  } | null>(null);
  const [justAdded, setJustAdded] = useState(false);
  const [highlightedAxisId, setHighlightedAxisId] = useState<string | null>(null);
  const [highlightMessage, setHighlightMessage] = useState<string | null>(null);
  const [isSizeGuideOpen, setIsSizeGuideOpen] = useState(false);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [liveStock, setLiveStock] = useState<Readonly<Record<string, PdpVariantStockSnapshot>> | null>(
    null,
  );

  // Hydrate live per-variant sellable quantities quietly after mount so the SSR
  // product shell stays force-cached while low-stock cues and stepper caps stay accurate.
  useEffect(() => {
    let active = true;
    void loadPdpVariantStock(product.handle, currency).then((snapshot) => {
      if (active && snapshot) setLiveStock(snapshot);
    });
    return () => {
      active = false;
    };
  }, [product.handle, currency, cartEpoch]);

  const effectiveAvailable = useCallback(
    (variant: StorefrontProductDto['variants'][number]): boolean => {
      const snap = liveStock?.[variant.id];
      return snap ? snap.available : variant.available;
    },
    [liveStock],
  );

  const effectiveQuantityLimit = useCallback(
    (variant: StorefrontProductDto['variants'][number] | undefined): number | undefined => {
      if (!variant) return undefined;
      const snap = liveStock?.[variant.id];
      if (snap) return snap.cartQuantityLimit;
      return variant.cartQuantityLimit;
    },
    [liveStock],
  );

  const submitLockRef = useRef(false);
  const justAddedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const axisRefs = useRef<Map<string, HTMLFieldSetElement>>(new Map());
  const buyActionsRef = useRef<HTMLDivElement>(null);
  const sizeDialogRef = useRef<HTMLDialogElement>(null);

  const busy = submitting || checkoutBusy || (hydrated && cartBusy);

  const isProductSoldOut = useMemo(
    () => product.variants.length > 0 && !product.variants.some((v) => effectiveAvailable(v)),
    [product.variants, effectiveAvailable],
  );

  const selectedVariant = useMemo(() => {
    const allSelected = product.options.every((axis) => Boolean(selected[axis.id]));
    if (!allSelected) return undefined;
    return product.variants.find((variant) =>
      product.options.every((axis) => variant.optionValueIds.includes(selected[axis.id]!)),
    );
  }, [product, selected]);

  // Bidirectional shallow URL sync (`replace`, never `push`) so sharing/refreshing lands
  // on the exact selected variant without polluting Back history or jumping scroll.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const targetVariantId = product.options.length > 0 ? selectedVariant?.id : undefined;
    const nextUrl = buildPdpVariantUrl(
      window.location.pathname,
      window.location.search,
      targetVariantId,
      window.location.hash,
    );
    replaceUrlInPlace(nextUrl);
  }, [product.options.length, selectedVariant?.id]);

  // Keep variant selection synced if browser Back/Forward lands on a different `?variant=`.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const requested = new URLSearchParams(window.location.search).get('variant') ?? undefined;
      const matched = resolveInitialVariant(product, requested);
      setSelected(initialVariantOptions(product, matched?.id));
    };
    window.addEventListener('popstate', onPopState, { passive: true });
    return () => window.removeEventListener('popstate', onPopState);
  }, [product]);

  const matchingVariants = useMemo(() => {
    return product.variants.filter((variant) =>
      product.options.every(
        (axis) => !selected[axis.id] || variant.optionValueIds.includes(selected[axis.id]!),
      ),
    );
  }, [product, selected]);

  const selectedQuantityLimit = effectiveQuantityLimit(selectedVariant);

  const maxQuantity = useMemo(() => {
    if (
      typeof selectedQuantityLimit === 'number' &&
      Number.isFinite(selectedQuantityLimit) &&
      selectedQuantityLimit >= 1
    ) {
      return Math.trunc(selectedQuantityLimit);
    }
    return 99;
  }, [selectedQuantityLimit]);

  useEffect(() => {
    setQuantity((current) => Math.min(current, maxQuantity));
  }, [maxQuantity]);

  const priceDisplay = useMemo((): PriceDisplay | null => {
    if (selectedVariant?.price) {
      return {
        type: 'exact',
        amount: selectedVariant.price.amount,
        compareAtAmount: selectedVariant.price.compareAtAmount,
        currency: selectedVariant.price.currency,
      };
    }
    if (matchingVariants.length > 0) {
      const prices = matchingVariants
        .flatMap((v) => (v.price ? [v.price.amount] : []))
        .toSorted(compareMoneyAmounts);
      if (prices.length > 0) {
        const min = prices[0]!;
        const max = prices[prices.length - 1]!;
        const cur = matchingVariants.find((v) => v.price)?.price?.currency ?? currency;
        return {
          type: 'exact',
          amount: String(min),
          compareAtAmount: null,
          currency: cur,
          isStartingFrom: min !== max,
        };
      }
    }
    return null;
  }, [selectedVariant, matchingVariants, currency]);

  const unselectedAxes = useMemo(
    () => product.options.filter((axis) => !selected[axis.id]),
    [product, selected],
  );

  const availabilityState = useMemo((): AvailabilityTone => {
    if (isProductSoldOut) return 'sold-out';
    if (selectedVariant) return effectiveAvailable(selectedVariant) ? 'in-stock' : 'out-of-stock';
    if (unselectedAxes.length > 0) return 'pending';
    return 'out-of-stock';
  }, [isProductSoldOut, selectedVariant, effectiveAvailable, unselectedAxes.length]);

  const selectedSummary = useMemo(() => {
    const labels = product.options
      .map((axis) => axis.values.find((v) => v.id === selected[axis.id])?.label)
      .filter((label): label is string => Boolean(label));
    return labels.length > 0 ? labels.join(' · ') : null;
  }, [product.options, selected]);

  // Show the mobile sticky bar ONLY after the inline CTA zone scrolls above the viewport.
  useEffect(() => {
    const node = buyActionsRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const scrolledPast = !entry.isIntersecting && entry.boundingClientRect.top < 0;
        setShowStickyBar(scrolledPast);
      },
      { threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const [hasInteractedWithVisual, setHasInteractedWithVisual] = useState(Boolean(initialVariantId));
  const visualAxis = useMemo(() => product.options.find((opt) => opt.isVisual), [product.options]);

  const sharedCoverMedia = useMemo(
    () =>
      product.media.find(
        (m) =>
          m.variantId === null &&
          m.optionValueId === null &&
          m.isPrimary &&
          m.role !== 'SIZE_DIAGRAM',
      ),
    [product.media],
  );

  const shownMedia = useMemo(() => {
    const selectedVisualValueId = visualAxis ? selected[visualAxis.id] : null;

    const generalMedia = product.media
      .filter((a) => a.variantId === null && a.optionValueId === null && a.role !== 'SIZE_DIAGRAM')
      .toSorted((a, b) => Number(b.isPrimary) - Number(a.isPrimary));

    // Initial view with designated Product Cover before shopper picks an option
    if (sharedCoverMedia && !hasInteractedWithVisual) {
      const remainingMedia = product.media.filter(
        (a) => a.id !== sharedCoverMedia.id && a.role !== 'SIZE_DIAGRAM',
      );
      return [sharedCoverMedia, ...remainingMedia];
    }

    // Variant-exact override
    if (selectedVariant) {
      const exact = product.media.filter(
        (a) => a.variantId === selectedVariant.id && a.role !== 'SIZE_DIAGRAM',
      );
      if (exact.length > 0) {
        return [
          ...exact.toSorted((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
          ...generalMedia,
        ];
      }
    }

    // Visual option gallery (Color, Pattern, Edition, etc.)
    if (selectedVisualValueId) {
      const optionMedia = product.media.filter(
        (a) =>
          a.optionValueId === selectedVisualValueId &&
          a.variantId === null &&
          a.role !== 'SIZE_DIAGRAM',
      );
      if (optionMedia.length > 0) {
        return [
          ...optionMedia.toSorted((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
          ...generalMedia,
        ];
      }
    }

    if (generalMedia.length > 0) return generalMedia;
    return product.media
      .filter((a) => a.role !== 'SIZE_DIAGRAM')
      .toSorted((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  }, [
    product.media,
    visualAxis,
    selected,
    selectedVariant,
    sharedCoverMedia,
    hasInteractedWithVisual,
  ]);

  const visualSelectionKey = useMemo(
    () => (visualAxis ? (selected[visualAxis.id] ?? '') : ''),
    [visualAxis, selected],
  );

  useEffect(() => {
    setActiveMedia(0);
  }, [visualSelectionKey, selectedVariant?.id, hasInteractedWithVisual]);

  const valuePossible = useCallback(
    (axisId: string, valueId: string) =>
      product.variants.some(
        (variant) =>
          variant.optionValueIds.includes(valueId) &&
          product.options.every(
            (axis) =>
              axis.id === axisId ||
              !selected[axis.id] ||
              variant.optionValueIds.includes(selected[axis.id]!),
          ),
      ),
    [product, selected],
  );

  const valueState = useCallback(
    (axisId: string, valueId: string): OptionValueState => {
      const compatible = product.variants.filter(
        (variant) =>
          variant.optionValueIds.includes(valueId) &&
          product.options.every(
            (axis) =>
              axis.id === axisId ||
              !selected[axis.id] ||
              variant.optionValueIds.includes(selected[axis.id]!),
          ),
      );
      if (compatible.length === 0) return 'unavailable';
      return compatible.some((variant) => effectiveAvailable(variant))
        ? 'available'
        : 'out-of-stock';
    },
    [product, selected, effectiveAvailable],
  );

  const registerAxisRef = useCallback((axisId: string, node: HTMLFieldSetElement | null) => {
    if (node) {
      axisRefs.current.set(axisId, node);
    } else {
      axisRefs.current.delete(axisId);
    }
  }, []);

  function choose(axisId: string, valueId: string) {
    if (visualAxis && axisId === visualAxis.id) {
      setHasInteractedWithVisual(true);
    }
    if (highlightedAxisId === axisId) {
      setHighlightedAxisId(null);
      setHighlightMessage(null);
    }
    const next = { ...selected, [axisId]: valueId };
    const compatible = product.variants.some((variant) =>
      product.options.every(
        (axis) => !next[axis.id] || variant.optionValueIds.includes(next[axis.id]!),
      ),
    );
    if (compatible) {
      setSelected(next);
      return;
    }
    const fallback: Record<string, string> = { [axisId]: valueId };
    if (visualAxis && axisId !== visualAxis.id && selected[visualAxis.id]) {
      const matchesVisual = product.variants.some(
        (v) =>
          v.optionValueIds.includes(valueId) && v.optionValueIds.includes(selected[visualAxis.id]!),
      );
      if (matchesVisual) fallback[visualAxis.id] = selected[visualAxis.id]!;
    }
    setSelected(fallback);
  }

  function handleMediaSelect(index: number) {
    setActiveMedia(index);
    const mediaItem = shownMedia[index];
    if (
      mediaItem?.optionValueId &&
      visualAxis &&
      selected[visualAxis.id] !== mediaItem.optionValueId
    ) {
      choose(visualAxis.id, mediaItem.optionValueId);
    }
  }

  function guideToMissingOption(missingAxis: StorefrontProductDto['options'][number]) {
    const prompt = `Select a ${missingAxis.name.toLowerCase()} to continue.`;
    setHighlightedAxisId(missingAxis.id);
    setHighlightMessage(prompt);

    const fieldset = axisRefs.current.get(missingAxis.id);
    if (fieldset) {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      fieldset.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      const firstFocusable = fieldset.querySelector<HTMLButtonElement>(
        'button[data-option-axis]:not(:disabled)',
      );
      firstFocusable?.focus({ preventScroll: true });
    }
  }

  const openSizeGuide = useCallback(() => {
    setIsSizeGuideOpen(true);
    try {
      const consent = currentCommerceConsent();
      if (!permitsAnalytics(consent)) return;
      publishCommerceEvent(
        createBrowserCommerceEvent({
          name: 'SIZE_GUIDE_OPENED',
          eventId: crypto.randomUUID(),
          consent,
          sessionId: storefrontAnalyticsSessionId(),
          data: { productId: product.id },
        }),
        { firstParty: true, external: false },
      );
    } catch {
      // Optional measurement never blocks opening the size guide.
    }
  }, [product.id]);

  const sizeAxis =
    (guide?.matchedOptionAxisId
      ? product.options.find((a) => a.id === guide.matchedOptionAxisId)
      : undefined) ??
    product.options.find(
      (a) => a.code.toLowerCase().includes('size') || a.name.toLowerCase().includes('size'),
    );

  useEffect(() => {
    setActionFeedback(null);
  }, [cartEpoch]);

  useEffect(() => {
    return () => {
      if (justAddedTimerRef.current) clearTimeout(justAddedTimerRef.current);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const showTransientFeedback = (message: string, tone: 'danger' | 'info') => {
    setActionFeedback({ message, tone });
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setActionFeedback(null);
      feedbackTimerRef.current = null;
    }, 3600);
  };

  const handleAddToCartClick = async (sourceEl?: HTMLElement | null) => {
    if (unselectedAxes.length > 0) {
      const firstMissing = unselectedAxes[0];
      if (firstMissing) {
        guideToMissingOption(firstMissing);
      }
      return;
    }
    if (submitLockRef.current || busy) return;
    if (!selectedVariant || !effectiveAvailable(selectedVariant) || !selectedVariant.price) return;

    submitLockRef.current = true;
    setSubmitting(true);
    setActionFeedback(null);
    const sourceRect = captureSourceRect(sourceEl);
    bounceControl(sourceEl);
    const activeAsset = shownMedia[activeMedia] ?? shownMedia[0];
    const flew = flyDotToTarget('bag', sourceRect, {
      delta: quantity,
      imageUrl: activeAsset
        ? publicMediaPath(activeAsset.id, 'thumbnail', activeAsset.renditionVersions?.thumbnail)
        : undefined,
    });
    const endAnchoredScope = beginAnchoredErrorScope();

    try {
      await onAddToCart(selectedVariant.id, quantity);
      if (!flew) notifyBagAdded(quantity);
      if (justAddedTimerRef.current) clearTimeout(justAddedTimerRef.current);
      setJustAdded(true);
      justAddedTimerRef.current = setTimeout(() => {
        setJustAdded(false);
        justAddedTimerRef.current = null;
      }, 1500);
    } catch (error) {
      const issue = cartIssue(error, Date.now(), true);
      if (isTransientCartIssue(issue)) {
        if (!showButtonBubble(sourceEl, issue.message, { tone: 'danger' })) {
          showTransientFeedback(issue.message, 'danger');
        }
      }
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
      endAnchoredScope();
    }
  };

  const canPurchaseSelected = Boolean(
    selectedVariant && effectiveAvailable(selectedVariant) && selectedVariant.price,
  );
  const needsOption = unselectedAxes.length > 0;
  const primaryButtonLabel = isProductSoldOut
    ? 'Sold out'
    : needsOption
      ? `Select ${unselectedAxes[0]?.name ?? 'Option'}`
      : !selectedVariant || !effectiveAvailable(selectedVariant)
        ? 'Out of stock'
        : !selectedVariant.price
          ? 'Price unavailable'
          : 'Add to Bag';

  const statusBanner = actionFeedback ?? (cartMessage ? { message: cartMessage, tone: 'info' as const } : null);
  const lastStatusBannerRef = useRef(statusBanner);
  if (statusBanner) {
    lastStatusBannerRef.current = statusBanner;
  }
  const displayStatusBanner = statusBanner ?? lastStatusBannerRef.current;
  const stickyVisible = showStickyBar && !keyboardOpen && !isSizeGuideOpen;
  const wishlistVariantId = product.options.length ? (selectedVariant?.id ?? null) : null;

  return (
    <>
      <ChatProductContext
        productId={product.id}
        productTitle={product.title}
        variantId={selectedVariant?.id ?? null}
      />

      <div className="w-full bg-background pb-10 lg:pb-14">
        <div className="mx-auto max-w-[1240px] lg:px-6 lg:pt-6 xl:px-8">
          {/* Breadcrumb — single semantic landmark across breakpoints */}
          <div className="px-4 pt-3 pb-2.5 lg:mb-6 lg:px-0 lg:pt-0 lg:pb-0">
            <Breadcrumb items={effectiveBreadcrumbs} />
          </div>

          {/*
           * Single unified responsive layout:
           * - Mobile (`< lg`): stacked Gallery -> Buying Column -> Details
           * - Desktop (`lg+`): 12-col editorial grid with sticky right buying column
           *   running beside both the gallery and open product details.
           */}
          <div className="flex flex-col lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-10 xl:gap-x-14">
            {/* ─── Gallery (Mobile order 1 · Desktop col 1–7, row 1) ─── */}
            <div className="order-1 lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-border-subtle lg:bg-surface-container-low lg:shadow-xs">
              <PdpGallery
                media={shownMedia}
                productTitle={product.title}
                activeIndex={activeMedia}
                onSelect={handleMediaSelect}
                wishlisted={wishlisted}
                wishlistPending={wishlistPending}
                {...(onWishlistToggle
                  ? { onWishlistToggle: () => onWishlistToggle(wishlistVariantId) }
                  : {})}
              />
            </div>

            {/* ─── Buying Column (Mobile order 2 · Desktop col 8–12, sticky across rows 1–2) ─── */}
            <div className="order-2 flex flex-col gap-5 px-4 pt-5 lg:sticky lg:top-24 lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:gap-6 lg:px-0 lg:pt-0">
              <PdpCommercialHeader
                title={product.title}
                price={priceDisplay}
                ratingSummary={product.ratingSummary ?? null}
                availabilityState={availabilityState}
                selectedSku={selectedVariant?.sku ?? null}
              />

              <PdpPurchaseBadge productId={product.id} />

              <PdpVariantSelector
                disabled={busy}
                options={product.options}
                selected={selected}
                onChoose={choose}
                valuePossible={valuePossible}
                valueState={valueState}
                highlightedAxisId={highlightedAxisId}
                highlightMessage={highlightMessage}
                registerAxisRef={registerAxisRef}
                guideAxisId={sizeAxis?.id ?? null}
                {...(guide ? { onFittingGuide: openSizeGuide } : {})}
              />

              {/* Contextual fit info & non-size guide link (for bracelets, waist chains, scarves, etc.) */}
              {guide && (!sizeAxis || guide.productFitFeedback || guide.productModelNote) ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-on-surface-variant">
                  <div className="flex flex-wrap items-center gap-2">
                    {guide.productFitFeedback ? (
                      <span className="rounded-full bg-surface-container px-2.5 py-0.5 font-semibold text-on-surface">
                        {guide.productFitFeedback === 'RUNS_SMALL'
                          ? 'Runs small'
                          : guide.productFitFeedback === 'RUNS_LARGE'
                            ? 'Runs large'
                            : 'True to size'}
                      </span>
                    ) : null}
                    {guide.productModelNote ? <span>{guide.productModelNote}</span> : null}
                  </div>
                  {!sizeAxis ? (
                    <button
                      type="button"
                      onClick={openSizeGuide}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-semibold text-primary-container underline underline-offset-2 hover:text-primary"
                    >
                      Size &amp; Fit Guide
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* Authentic low-stock cue when selected variant has 1–3 units left */}
              {selectedVariant &&
              effectiveAvailable(selectedVariant) &&
              selectedQuantityLimit !== undefined &&
              selectedQuantityLimit > 0 &&
              selectedQuantityLimit <= 3 ? (
                <p
                  role="status"
                  className="m-0 text-caption font-medium text-primary tabular-nums"
                >
                  Only {selectedQuantityLimit} left in stock
                </p>
              ) : null}

              {/* Primary Buying Actions (observed for mobile sticky bar trigger) */}
              <div ref={buyActionsRef} className="flex flex-col gap-2.5">
                {isProductSoldOut ? (
                  <div className="flex flex-col gap-2.5 rounded-2xl border border-border-subtle bg-surface-container-low p-4">
                    <p className="m-0 text-body-sm text-on-surface-variant">
                      This piece is currently out of stock. Save it to your wishlist to revisit it
                      later, or explore similar pieces in the collection.
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {onWishlistToggle ? (
                        <Button
                          className="min-w-0 flex-1 rounded-full"
                          disabled={wishlisted === null}
                          aria-pressed={wishlisted === null ? undefined : wishlisted}
                          onClick={() => onWishlistToggle(wishlistVariantId)}
                          variant={wishlisted ? 'tonal' : 'primary'}
                        >
                          <HeartIcon aria-hidden="true" filled={wishlisted === true} size={17} />
                          <span>{wishlisted ? 'Saved to Wishlist' : 'Save to Wishlist'}</span>
                        </Button>
                      ) : null}
                      <Link
                        href={browseSimilarHref}
                        className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface-container-lowest px-5 text-label-md font-semibold text-on-surface no-underline press-cta hover:border-primary hover:bg-primary-subtle hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      >
                        Browse similar
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex w-full items-center gap-2.5 xl:gap-3">
                      <QuantityStepper
                        disabled={
                          busy ||
                          (Boolean(selectedVariant) && !effectiveAvailable(selectedVariant!))
                        }
                        editable={maxQuantity > 1}
                        max={maxQuantity}
                        maxMessage={
                          maxQuantity < 99
                            ? `Only ${maxQuantity} available right now`
                            : 'Maximum 99 per order'
                        }
                        onChange={setQuantity}
                        showLimitFeedback
                        size="touch"
                        value={quantity}
                        variant="pill"
                      />

                      <Button
                        type="button"
                        id="pdp-primary-add-to-cart"
                        variant="primary-cta"
                        loading={busy}
                        loadingLabel="Adding to bag…"
                        confirmed={justAdded}
                        confirmedLabel="Added"
                        disabled={!needsOption && !canPurchaseSelected}
                        onClick={(e) => void handleAddToCartClick(e.currentTarget)}
                        className="min-h-13 min-w-0 flex-1 rounded-full px-5 text-label lg:text-headline-sm"
                      >
                        {primaryButtonLabel}
                      </Button>
                    </div>

                    <CheckoutEntry
                      controller={checkoutController}
                      label="Buy now"
                      disabled={busy}
                      onPendingChange={setCheckoutBusy}
                      source={
                        canPurchaseSelected && selectedVariant
                          ? {
                              kind: 'BUY_NOW',
                              variantId: selectedVariant.id,
                              quantity: String(quantity),
                            }
                          : null
                      }
                      handles={selectedVariant ? { [selectedVariant.id]: product.handle } : {}}
                    />

                    {/* Single-combination out-of-stock recovery */}
                    <MotionCollapse
                      open={
                        !needsOption &&
                        Boolean(selectedVariant && !effectiveAvailable(selectedVariant))
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-container-low px-3.5 py-2.5 text-caption text-on-surface-variant">
                        <span>This option is out of stock. Try another option or save it.</span>
                        {onWishlistToggle ? (
                          <button
                            type="button"
                            disabled={wishlisted === null}
                            aria-pressed={wishlisted === null ? undefined : wishlisted}
                            onClick={() => onWishlistToggle(wishlistVariantId)}
                            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full bg-surface-container-lowest px-3 font-semibold text-primary ring-1 ring-border-subtle press-chip hover:ring-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                          >
                            <HeartIcon aria-hidden="true" filled={wishlisted === true} size={13} />
                            <span>{wishlisted ? 'Saved' : 'Save'}</span>
                          </button>
                        ) : null}
                      </div>
                    </MotionCollapse>
                  </>
                )}

                <MotionCollapse open={Boolean(statusBanner)}>
                  {displayStatusBanner ? (
                    <p
                      role="status"
                      aria-live="polite"
                      className={cx(
                        'm-0 rounded-xl px-3 py-2 text-caption font-medium',
                        displayStatusBanner.tone === 'danger'
                          ? 'bg-danger-subtle text-danger-foreground'
                          : 'bg-surface-container-low text-on-surface-variant',
                      )}
                    >
                      {displayStatusBanner.message}
                    </p>
                  ) : null}
                </MotionCollapse>
              </div>

              <PdpTrustGrid />
            </div>

            {/* ─── Product Details, Specs & FAQs (Mobile order 3 · Desktop col 1–7, row 2) ─── */}
            <PdpProductDetails
              description={product.description}
              productDetails={product.details}
              productFaqs={product.faqs}
              {...(guide ? { onFittingGuide: openSizeGuide } : {})}
              className="order-3 px-4 pt-8 lg:col-span-7 lg:col-start-1 lg:row-start-2 lg:px-0 lg:pt-10"
            />
          </div>
        </div>
      </div>

      {/* Smart mobile sticky buy bar — only appears after inline CTA scrolls out of view */}
      <PdpStickyBar
        visible={stickyVisible}
        price={priceDisplay}
        selectedSummary={selectedSummary}
        onAddToCart={handleAddToCartClick}
        busy={busy}
        justAdded={justAdded}
        isSoldOut={isProductSoldOut}
        available={canPurchaseSelected}
        unselectedAxisName={needsOption ? (unselectedAxes[0]?.name ?? 'option') : null}
        wishlisted={wishlisted}
        wishlistPending={wishlistPending}
        {...(onWishlistToggle
          ? { onWishlistToggle: () => onWishlistToggle(wishlistVariantId) }
          : {})}
      />

      {/* Size guide drawer / modal */}
      <SizeGuideDialog
        isOpen={isSizeGuideOpen}
        onClose={() => setIsSizeGuideOpen(false)}
        guide={guide}
        dialogRef={sizeDialogRef}
        productTitle={product.title}
        selectedOptionValueId={sizeAxis ? selected[sizeAxis.id] : undefined}
        selectedSizeLabel={
          sizeAxis?.values.find((v) => v.id === selected[sizeAxis?.id ?? ''])?.label
        }
        optionValueState={(optionValueId) =>
          sizeAxis ? valueState(sizeAxis.id, optionValueId) : 'available'
        }
        onSelectSize={(_label, productOptionValueId) => {
          if (!sizeAxis) return;
          const match = sizeAxis.values.find((value) => value.id === productOptionValueId);
          if (match) choose(sizeAxis.id, match.id);
        }}
      />
    </>
  );
}
