'use client';
import { compareMoneyAmounts } from '@maevelle/contracts';

import { CheckoutEntry } from '@/features/checkout/components/checkout-entry';

import { useEffect, useMemo, useRef, useState } from 'react';
import { initialVariantOptions } from './variant-selection';
import Link from 'next/link';
import {
  beginAnchoredErrorScope,
  bounceControl,
  captureSourceRect,
  flyDotToTarget,
  notifyBagAdded,
  showButtonBubble,
} from '@/components/commerce/fly-to-target';
import { cartIssue, isTransientCartIssue } from '@/features/cart/errors';
import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import type {
  PublicSizeGuideDto,
  StorefrontProductDto,
} from '@maevelle/contracts';
import { SizeGuideDialog } from '@/components/size-guide-dialog';
import { StarIcon } from '@/components/ui/icons';
import { Breadcrumb, type BreadcrumbItemDef } from '@/components/ui/breadcrumb';
import { cx } from '@/components/ui/classnames';
import { Spinner } from '@/components/ui/spinner';
import { ChatProductContext } from '@/features/chat/page-context';
import { publicMediaPath } from '@/lib/media/url';
import { PdpGallery } from './pdp-gallery';
import { PdpCommercialHeader } from './pdp-commercial-header';
import { PdpVariantSelector } from './pdp-variant-selector';
import { PdpTrustGrid } from './pdp-trust-grid';
import { PdpProductDetails } from './pdp-product-details';
import { PdpStickyBar } from './pdp-sticky-bar';
import type { PriceDisplay } from './pdp-commercial-header';
import { formatTaka } from './pdp-money';

export interface PdpViewProps {
  readonly initialVariantId?: string | undefined;
  readonly product: StorefrontProductDto;
  readonly guide: PublicSizeGuideDto | null;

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

  const [selected, setSelected] = useState<Record<string, string>>(() =>
    initialVariantOptions(product, initialVariantId),
  );

  const [activeMedia, setActiveMedia] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const busy = cartBusy || checkoutBusy;
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState(false);
  const justAddedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isSizeGuideOpen, setIsSizeGuideOpen] = useState(false);
  const sizeDialogRef = useRef<HTMLDialogElement>(null);

  const selectedVariant = useMemo(() => {
    const allSelected = product.options.every((axis) => Boolean(selected[axis.id]));
    if (!allSelected) return undefined;
    return product.variants.find((variant) =>
      product.options.every((axis) => variant.optionValueIds.includes(selected[axis.id]!)),
    );
  }, [product, selected]);

  const matchingVariants = useMemo(() => {
    return product.variants.filter((variant) =>
      product.options.every(
        (axis) => !selected[axis.id] || variant.optionValueIds.includes(selected[axis.id]!),
      ),
    );
  }, [product, selected]);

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
        .sort(compareMoneyAmounts);
      if (prices.length > 0) {
        const min = prices[0]!;
        const cur = matchingVariants.find((v) => v.price)?.price?.currency ?? currency;
        return { type: 'exact', amount: String(min), compareAtAmount: null, currency: cur };
      }
    }
    return null;
  }, [selectedVariant, matchingVariants, currency]);

  const unselectedAxes = useMemo(
    () => product.options.filter((axis) => !selected[axis.id]),
    [product, selected],
  );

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

    // Case 1: Initial view with designated Product Cover before shopper clicks an option
    if (sharedCoverMedia && !hasInteractedWithVisual) {
      const remainingMedia = product.media.filter(
        (a) => a.id !== sharedCoverMedia.id && a.role !== 'SIZE_DIAGRAM',
      );
      return [sharedCoverMedia, ...remainingMedia];
    }

    // Case 2: Variant-exact override
    if (selectedVariant) {
      const exact = product.media.filter((a) => a.variantId === selectedVariant.id);
      if (exact.length > 0) {
        return [
          ...exact.toSorted((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
          ...generalMedia,
        ];
      }
    }

    // Case 3: Visual option gallery (Pattern 1, Pattern 2, Color, etc.)
    if (selectedVisualValueId) {
      const optionMedia = product.media.filter(
        (a) => a.optionValueId === selectedVisualValueId && a.variantId === null,
      );
      if (optionMedia.length > 0) {
        return [
          ...optionMedia.toSorted((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
          ...generalMedia,
        ];
      }
    }

    // Case 4: General media or fallback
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

  const visualSelectionKey = useMemo(() => {
    return visualAxis ? (selected[visualAxis.id] ?? '') : '';
  }, [visualAxis, selected]);

  useEffect(() => {
    setActiveMedia(0);
  }, [visualSelectionKey, selectedVariant?.id, hasInteractedWithVisual]);

  function valuePossible(axisId: string, valueId: string) {
    return product.variants.some(
      (variant) =>
        variant.optionValueIds.includes(valueId) &&
        product.options.every(
          (axis) =>
            axis.id === axisId ||
            !selected[axis.id] ||
            variant.optionValueIds.includes(selected[axis.id]!),
        ),
    );
  }

  function choose(axisId: string, valueId: string) {
    if (visualAxis && axisId === visualAxis.id) {
      setHasInteractedWithVisual(true);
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

  const sizeAxis = product.options.find(
    (a) => a.code.toLowerCase().includes('size') || a.name.toLowerCase().includes('size'),
  );

  const avg = Number(
    product.ratingSummary?.formattedAverage ?? product.ratingSummary?.averageRating ?? 0,
  ).toFixed(1);
  const ratingCount = product.ratingSummary?.ratingCount ?? 0;

  useEffect(() => {
    setActionFeedback(null);
  }, [cartEpoch]);

  useEffect(() => {
    return () => {
      if (justAddedTimerRef.current) clearTimeout(justAddedTimerRef.current);
    };
  }, []);

  const handleAddToCartClick = async (sourceEl?: HTMLElement | null) => {
    if (unselectedAxes.length > 0) {
      const msg = `Please pick ${unselectedAxes[0]?.name?.toLowerCase() ?? 'an option'} first.`;
      if (!showButtonBubble(sourceEl, msg, { tone: 'info', durationMs: 3200 })) {
        setActionFeedback(msg);
        setTimeout(() => setActionFeedback(null), 3000);
      }
      return;
    }
    if (!selectedVariant || !selectedVariant.available || !selectedVariant.price) return;

    const sourceRect = captureSourceRect(sourceEl);
    bounceControl(sourceEl);
    const endAnchoredScope = beginAnchoredErrorScope();

    try {
      await onAddToCart(selectedVariant.id, quantity);
      const activeAsset = shownMedia[activeMedia] ?? shownMedia[0];
      const flew = flyDotToTarget('bag', sourceRect, {
        delta: quantity,
        imageUrl: activeAsset
          ? publicMediaPath(activeAsset.id, 'thumbnail', activeAsset.renditionVersions?.thumbnail)
          : undefined,
      });
      // Only show the floating toast when no visible Bag icon could receive the flight.
      if (!flew) notifyBagAdded(quantity);
      if (justAddedTimerRef.current) clearTimeout(justAddedTimerRef.current);
      setJustAdded(true);
      justAddedTimerRef.current = setTimeout(() => {
        setJustAdded(false);
        justAddedTimerRef.current = null;
      }, 1300);
    } catch (error) {
      const issue = cartIssue(error, Date.now(), true);
      if (isTransientCartIssue(issue)) {
        showButtonBubble(sourceEl, issue.message, { tone: 'danger' });
      }
      // Critical recovery issues are handled by CartFeedback.
    } finally {
      endAnchoredScope();
    }
  };

  return (
    <>
      <ChatProductContext
        productId={product.id}
        productTitle={product.title}
        variantId={selectedVariant?.id ?? null}
      />
      {/* ═══════════════ MOBILE LAYOUT (< lg) ═══════════════ */}
      <div className="lg:hidden flex flex-col w-full bg-[#fff8f5]">
        {/* Mobile breadcrumb */}
        <div className="px-4 pt-3 pb-2 bg-[#fff8f5]">
          <Breadcrumb items={effectiveBreadcrumbs} />
        </div>

        {/* Gallery */}
        <PdpGallery
          media={shownMedia}
          productTitle={product.title}
          activeIndex={activeMedia}
          onSelect={handleMediaSelect}
          wishlisted={wishlisted}
          wishlistPending={wishlistPending}
          {...(onWishlistToggle
            ? {
                onWishlistToggle: () =>
                  onWishlistToggle(product.options.length ? (selectedVariant?.id ?? null) : null),
              }
            : {})}
        />

        {/* Commercial header */}
        <PdpCommercialHeader
          title={product.title}
          price={priceDisplay}
          ratingSummary={product.ratingSummary ?? null}
          isAvailable={selectedVariant?.available ?? true}
          unselectedAxesCount={unselectedAxes.length}
        />

        {/* Variant selector */}
        <PdpVariantSelector
          disabled={busy}
          options={product.options}
          selected={selected}
          onChoose={choose}
          valuePossible={valuePossible}
          {...(guide ? { onFittingGuide: () => setIsSizeGuideOpen(true) } : {})}
          className="px-4 pt-4"
        />

        {/* Inline Mobile Action Buttons (Quantity and Add to Bag) */}
        <div className="px-4 pt-4 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 w-full">
            <QuantityStepper value={quantity} onChange={setQuantity} size="touch" disabled={busy} />

            {/* Add to Bag button */}
            <button
              type="button"
              id="pdp-mobile-inline-add-to-cart"
              aria-busy={busy || undefined}
              disabled={
                busy ||
                unselectedAxes.length > 0 ||
                !selectedVariant?.available ||
                !selectedVariant.price
              }
              onClick={(e) => void handleAddToCartClick(e.currentTarget)}
              className={cx(
                'relative flex-1 h-12 rounded-full flex select-none items-center justify-center px-4 font-semibold text-[13.5px] press-cta border-0 shadow-xs cursor-pointer',
                unselectedAxes.length === 0 &&
                  selectedVariant?.available &&
                  selectedVariant.price &&
                  !busy
                  ? 'bg-primary-container hover:bg-primary text-white'
                  : 'bg-primary-container/60 text-white/85 cursor-not-allowed',
              )}
            >
              <span className={cx(busy && 'invisible')}>
                {justAdded || cartMessage?.includes('Added') || actionFeedback?.includes('Added')
                  ? 'Added ✓'
                  : unselectedAxes.length > 0
                    ? `Select ${unselectedAxes[0]?.name ?? 'Option'}`
                    : !selectedVariant?.available
                      ? 'Selection unavailable'
                      : !selectedVariant.price
                        ? 'Price unavailable'
                        : 'Add to Bag'}
              </span>
              {busy ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <Spinner label="Adding to bag…" size="sm" variant="white" />
                </span>
              ) : null}
            </button>
          </div>

          <CheckoutEntry
            label="Buy now"
            disabled={checkoutBusy}
            onPendingChange={setCheckoutBusy}
            source={
              selectedVariant?.available && !unselectedAxes.length
                ? { kind: 'BUY_NOW', variantId: selectedVariant.id, quantity: String(quantity) }
                : null
            }
            handles={selectedVariant ? { [selectedVariant.id]: product.handle } : {}}
          />

          {(actionFeedback || cartMessage) && (
            <p
              role="status"
              className={cx(
                'text-[12px] font-medium py-1 px-2.5 rounded-lg transition-opacity animate-in fade-in',
                actionFeedback?.includes('Added') || cartMessage?.includes('Added')
                  ? 'bg-green-50 text-green-700'
                  : 'bg-red-50 text-red-700',
              )}
            >
              {actionFeedback ?? cartMessage}
              {(actionFeedback?.includes('Added') || cartMessage?.includes('Added')) && (
                <Link href="/cart" className="ml-2 underline font-semibold">
                  View Bag
                </Link>
              )}
            </p>
          )}
        </div>

        {/* Trust grid */}
        <PdpTrustGrid />

        {/* Product Details, Specs & FAQs */}
        <PdpProductDetails
          description={product.description}
          productDetails={product.details}
          productFaqs={product.faqs}
          {...(guide ? { onFittingGuide: () => setIsSizeGuideOpen(true) } : {})}
          className="px-4 pt-6"
        />

        {/* Sticky bottom bar */}
        <PdpStickyBar
          quantity={quantity}
          onQuantityChange={setQuantity}
          onAddToCart={handleAddToCartClick}
          busy={busy}
          available={Boolean(selectedVariant?.available && selectedVariant.price)}
          cartMessage={justAdded ? 'Added' : (actionFeedback ?? cartMessage)}
          unselectedAxesCount={unselectedAxes.length}
          unselectedAxisName={unselectedAxes[0]?.name ?? ''}
        />
      </div>

      {/* ═══════════════ DESKTOP LAYOUT (lg+) ═══════════════ */}
      <div className="hidden lg:block w-full bg-[#fff8f5]">
        <div className="max-w-[1240px] mx-auto px-6 lg:px-8 pt-6">
          {/* Top Breadcrumb */}
          <div className="mb-6">
            <Breadcrumb items={effectiveBreadcrumbs} />
          </div>

          {/* TWO-COLUMN LAYOUT: Left (Gallery + Story/Specs/FAQ) & Right (Sticky Core Info + Actions) */}
          <div className="grid grid-cols-12 gap-10 xl:gap-14 items-start">
            {/* ─── LEFT COLUMN (col-span-7) ─── */}
            <div className="col-span-7 flex flex-col gap-10">
              {/* Product Gallery */}
              <div className="rounded-2xl overflow-hidden bg-surface-container-low border border-border/40 shadow-xs">
                <PdpGallery
                  media={shownMedia}
                  productTitle={product.title}
                  activeIndex={activeMedia}
                  onSelect={handleMediaSelect}
                  wishlisted={wishlisted}
                  wishlistPending={wishlistPending}
                  {...(onWishlistToggle
                    ? {
                        onWishlistToggle: () =>
                          onWishlistToggle(
                            product.options.length ? (selectedVariant?.id ?? null) : null,
                          ),
                      }
                    : {})}
                />
              </div>

              {/* Product Details, Specs & FAQs */}
              <PdpProductDetails
                description={product.description}
                productDetails={product.details}
                productFaqs={product.faqs}
                {...(guide ? { onFittingGuide: () => setIsSizeGuideOpen(true) } : {})}
              />
            </div>

            {/* ─── RIGHT COLUMN (col-span-5) ─── */}
            {/* Sticky all the way through the end of the left column's FAQ - Unboxed, independent elements */}
            <div className="col-span-5">
              <div className="sticky top-24 self-start flex flex-col gap-6">
                {/* 1 & 2. Reviews indicator at the top & Product Title closely beneath it */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    {ratingCount > 0 ? (
                      <a
                        href="#reviews"
                        className="inline-flex items-center gap-1.5 py-1 px-3 rounded-full bg-[#faf2ee] hover:bg-[#eee7e3] text-on-surface transition-colors no-underline"
                      >
                        <StarIcon size={14} className="text-[#9e2a4b] fill-current" />
                        <span className="text-[13px] font-bold text-[#1e1b19]">{avg}</span>
                        <span className="text-[12px] text-[#574144]">({ratingCount} reviews)</span>
                      </a>
                    ) : (
                      <a
                        href="#reviews"
                        className="inline-flex items-center gap-1.5 py-1 px-3 rounded-full bg-[#faf2ee] hover:bg-[#eee7e3] text-primary transition-colors no-underline"
                      >
                        <StarIcon size={14} className="text-[#9e2a4b]" />
                        <span className="text-[12px] font-semibold">Be the first reviewer</span>
                      </a>
                    )}
                  </div>

                  <h1 className="text-[28px] xl:text-[32px] leading-tight font-serif font-semibold text-[#1e1b19] tracking-tight">
                    {product.title}
                  </h1>
                </div>

                {/* 3. Price (Price, Compare-at, Save %, strictly no tax/vat) */}
                {priceDisplay?.amount && (
                  <div className="flex items-baseline gap-3 flex-wrap">
                    <span className="text-[26px] font-bold text-primary tabular-nums">
                      {formatTaka(priceDisplay.amount, priceDisplay.currency)}
                    </span>
                    {priceDisplay.compareAtAmount &&
                      Number(priceDisplay.compareAtAmount) > Number(priceDisplay.amount) && (
                        <>
                          <span className="text-[17px] font-semibold text-outline line-through tabular-nums">
                            {formatTaka(priceDisplay.compareAtAmount, priceDisplay.currency)}
                          </span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-secondary-fixed text-on-secondary-fixed">
                            SAVE{' '}
                            {Math.round(
                              ((Number(priceDisplay.compareAtAmount) -
                                Number(priceDisplay.amount)) /
                                Number(priceDisplay.compareAtAmount)) *
                                100,
                            )}
                            %
                          </span>
                        </>
                      )}
                  </div>
                )}

                {/* 4. Options (Color first, then Size, Material, etc.) */}
                <PdpVariantSelector
                  disabled={busy}
                  options={product.options}
                  selected={selected}
                  onChoose={choose}
                  valuePossible={valuePossible}
                  {...(guide ? { onFittingGuide: () => setIsSizeGuideOpen(true) } : {})}
                  className="px-0 pt-0"
                />

                <PdpTrustGrid />

                {/* Quantity and Add to Bag */}
                <div className="flex flex-col gap-2.5 pt-1">
                  <div className="flex items-center gap-2.5 xl:gap-3 w-full">
                    <QuantityStepper
                      value={quantity}
                      onChange={setQuantity}
                      size="touch"
                      disabled={busy}
                    />

                    {/* Add to Bag button */}
                    <button
                      type="button"
                      id="pdp-desktop-add-to-cart"
                      aria-busy={busy || undefined}
                      disabled={
                        busy ||
                        unselectedAxes.length > 0 ||
                        !selectedVariant?.available ||
                        !selectedVariant.price
                      }
                      onClick={(e) => void handleAddToCartClick(e.currentTarget)}
                      className={cx(
                        'relative flex-1 h-12 rounded-full flex select-none items-center justify-center px-4 font-semibold text-[14px] press-cta border-0 shadow-xs cursor-pointer',
                        unselectedAxes.length === 0 &&
                          selectedVariant?.available &&
                          selectedVariant.price &&
                          !busy
                          ? 'bg-primary-container hover:bg-primary text-white'
                          : 'bg-primary-container/60 text-white/85 cursor-not-allowed',
                      )}
                    >
                      <span className={cx(busy && 'invisible')}>
                        {justAdded ||
                        cartMessage?.includes('Added') ||
                        actionFeedback?.includes('Added')
                          ? 'Added ✓'
                          : unselectedAxes.length > 0
                            ? `Select ${unselectedAxes[0]?.name ?? 'Option'}`
                            : !selectedVariant?.available
                              ? 'Selection unavailable'
                              : !selectedVariant.price
                                ? 'Price unavailable'
                                : 'Add to Bag'}
                      </span>
                      {busy ? (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <Spinner label="Adding to bag…" size="sm" variant="white" />
                        </span>
                      ) : null}
                    </button>
                  </div>

                  <CheckoutEntry
                    label="Buy now"
                    disabled={checkoutBusy}
                    onPendingChange={setCheckoutBusy}
                    source={
                      selectedVariant?.available && !unselectedAxes.length
                        ? {
                            kind: 'BUY_NOW',
                            variantId: selectedVariant.id,
                            quantity: String(quantity),
                          }
                        : null
                    }
                    handles={selectedVariant ? { [selectedVariant.id]: product.handle } : {}}
                  />

                  {(actionFeedback || cartMessage) && (
                    <p
                      role="status"
                      className={cx(
                        'text-[12px] font-medium py-1 px-2.5 rounded-lg transition-opacity animate-in fade-in',
                        actionFeedback?.includes('Added') || cartMessage?.includes('Added')
                          ? 'bg-green-50 text-green-700'
                          : 'bg-red-50 text-red-700',
                      )}
                    >
                      {actionFeedback ?? cartMessage}
                      {(actionFeedback?.includes('Added') || cartMessage?.includes('Added')) && (
                        <Link href="/cart" className="ml-2 underline font-semibold">
                          View Bag
                        </Link>
                      )}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Size guide drawer / modal */}
      <SizeGuideDialog
        isOpen={isSizeGuideOpen}
        onClose={() => setIsSizeGuideOpen(false)}
        guide={guide}
        dialogRef={sizeDialogRef}
        productTitle={product.title}
        selectedSizeLabel={
          sizeAxis?.values.find((v) => v.id === selected[sizeAxis?.id ?? ''])?.label
        }
        onSelectSize={(_label, productOptionValueId) => {
          if (!sizeAxis) return;
          const match = sizeAxis.values.find((value) => value.id === productOptionValueId);
          if (match) setSelected((prev) => ({ ...prev, [sizeAxis.id]: match.id }));
        }}
      />
    </>
  );
}
