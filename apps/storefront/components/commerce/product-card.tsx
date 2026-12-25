'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { cx } from '@/components/ui/classnames';
import { LinkPending } from '@/components/ui/link-pending';
import { BellIcon, BoltIcon, CheckIcon, ShoppingBagIcon, StarIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import { Money } from '@/components/commerce/price';
import { WishlistButton } from '@/components/commerce/wishlist-button';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { stripMediaVersion, stripMediaVersionFromSrcSet } from '@/lib/media/url';
import {
  beginAnchoredErrorScope,
  bounceControl,
  captureSourceRect,
  flyDotToTarget,
  notifyBagAdded,
  showButtonBubble,
} from '@/components/commerce/fly-to-target';
import { cartIssue, isTransientCartIssue } from '@/features/cart/errors';
import { toggleWishlistItem, useWishlistItemState } from '@/features/wishlist/use-wishlist';

export type ProductCardFinish = {
  color: string;
  imageUrl?: string;
  name: string;
};

export type ProductCardRating = {
  count: number;
  score: number;
};

export type ProductCardBadgeType = 'primary' | 'secondary' | 'scarcity' | 'neutral' | 'sale';

export interface ProductCardProps {
  /** Optional craft or specification label under image (e.g. "Adjustable Fit", "18k Gold Plated") */
  attributeTag?: string | undefined;
  /** Primary badge label (e.g. "Editor's Pick", "New In", "Low Stock (3 left)", "Best Seller") */
  badge?: string | undefined;
  /** Visual category style for the badge */
  badgeType?: ProductCardBadgeType | undefined;
  /** Additional container classes */
  className?: string | undefined;
  /** Floating delivery reassurance pill on image (e.g. "Dhaka 24-48h Delivery") */
  deliveryPill?: string | undefined;
  /** Available color or material finish options */
  finishes?: ProductCardFinish[] | undefined;
  /** Suffix label for finish options (e.g. "2 Finishes", "3 Hues", "2 Tones") */
  finishesCountLabel?: string | undefined;
  /** Direct link URL for product navigation */
  href?: string | undefined;
  /** Link label when configuration should be resolved on the product page. */
  selectionLinkLabel?: string;
  /** Unique product identifier */
  id: string;
  /** Image accessible description */
  imageAlt?: string | undefined;
  /** Primary 3:4 product hero image URL */
  imageUrl: string;
  imageSourceSet?: string | undefined;
  imageSizes?: string | undefined;
  eagerImage?: boolean | undefined;
  /** Initial wishlist toggle state */
  initialWishlist?: boolean | undefined;
  /** Hide the control when this surface has no working wishlist action. */
  showWishlist?: boolean | undefined;
  /** Whether the product is currently sold out */
  isSoldOut?: boolean | undefined;
  /** Button label for sold-out restock notification (defaults to "Notify Me") */
  notifyMeLabel?: string | undefined;
  /** Quick-add to bag callback. Return `false` (or reject) to suppress the fly-to-bag visual. */
  onAddToCart?: (() => boolean | void | Promise<boolean | void>) | undefined;
  /** Card click callback */
  onClick?: (() => void) | undefined;
  /** Notify-me restock alert callback for sold-out items */
  onNotifyMe?: (() => void) | undefined;
  /** Quick view trigger callback */
  onQuickView?: (() => void) | undefined;
  /** Wishlist toggle callback */
  onWishlistToggle?: ((active: boolean) => void) | undefined;
  /** Crossed-out original price (MSRP) */
  originalPrice?: number | string | undefined;
  /** Current retail selling price */
  price: number | string | null;
  currency?: string | undefined;
  pricePrefix?: string | undefined;
  /** Star rating and count */
  rating?: ProductCardRating | undefined;
  /** Secondary image URL for desktop hover crossfade */
  secondaryImageUrl?: string | undefined;
  /** Optional responsive `srcSet` for the secondary hover image */
  secondaryImageSourceSet?: string | undefined;
  /** Legacy alias for delivery/shipping pill */
  shippingTag?: string | undefined;
  /** Legacy prop: display persistent button on mobile */
  showAddButton?: boolean | undefined;
  /** Display label for sold out badge (defaults to "Sold Out") */
  soldOutLabel?: string | undefined;
  /** Editorial subtitle or material summary */
  subtitle?: string | undefined;
  /** Product display title */
  title: string;
  /** Product options for the variant shown in the listing. */
  variantLabel?: string | undefined;
  /** Card layout variant: auto (responsive), mobile (mobile/tablet), desktop (expanded with desktop hover) */
  variant?: 'auto' | 'mobile' | 'desktop' | undefined;
}

function resolveBadgeStyle(badge: string, badgeType?: ProductCardBadgeType) {
  if (badgeType === 'scarcity') {
    return 'bg-secondary-fixed text-on-secondary-fixed';
  }
  if (badgeType === 'secondary') {
    return 'bg-surface-container-low/95 backdrop-blur-md text-secondary';
  }
  if (badgeType === 'sale') {
    return 'bg-primary text-on-primary';
  }
  if (badgeType === 'neutral') {
    return 'bg-surface-container-high text-on-surface';
  }

  const lower = badge.toLowerCase();
  if (
    lower.includes('low stock') ||
    lower.includes('left') ||
    lower.includes('urgent') ||
    lower.includes('scarce')
  ) {
    return 'bg-secondary-fixed text-on-secondary-fixed';
  }
  if (lower.includes('new') || lower.includes('arrival')) {
    return 'bg-surface-container-low/95 backdrop-blur-md text-secondary';
  }
  if (lower.startsWith('-') || lower.includes('% off')) {
    return 'bg-primary text-on-primary';
  }

  // Default Editorial Atelier badge (Editor's Pick, Best Seller, Curated, etc.)
  return 'bg-surface-container-low/95 backdrop-blur-md text-primary';
}

export function ProductCard({
  attributeTag,
  badge,
  badgeType,
  className,
  deliveryPill,
  finishes,
  finishesCountLabel,
  href,
  selectionLinkLabel,
  id,
  imageAlt,
  imageUrl,
  imageSourceSet,
  imageSizes,
  eagerImage,
  initialWishlist = false,
  showWishlist = true,
  isSoldOut = false,
  notifyMeLabel = 'Notify Me',
  onAddToCart,
  onClick,
  onNotifyMe,
  onWishlistToggle,
  originalPrice,
  price,
  currency = 'BDT',
  pricePrefix,
  rating,
  secondaryImageUrl,
  secondaryImageSourceSet,
  shippingTag,
  showAddButton = false,
  soldOutLabel = 'Sold Out',
  subtitle,
  title,
  variantLabel,
  variant = 'auto',
}: ProductCardProps) {
  const router = useRouter();
  const wishlistState = useWishlistItemState(id, Boolean(onWishlistToggle));
  const [callbackWishlist, setCallbackWishlist] = useState(initialWishlist);
  const saved = onWishlistToggle ? callbackWishlist : wishlistState.saved;
  const wishlistPending = !onWishlistToggle && wishlistState.pending;
  const [selectedFinishIdx, setSelectedFinishIdx] = useState(0);
  const [quickAddState, setQuickAddState] = useState<'idle' | 'pending' | 'added'>('idle');
  const [failedImage, setFailedImage] = useState<string>();
  const [fallbackImage, setFallbackImage] = useState<Record<string, string>>({});
  const [alternateRequested, setAlternateRequested] = useState(false);
  const [readyAlternate, setReadyAlternate] = useState<string>();
  const prefetchedHref = useRef<string | undefined>(undefined);
  const hoverPrefetchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const quickAddTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mountedRef = useRef(true);

  const cancelHoverPrefetch = () => {
    if (hoverPrefetchTimer.current !== undefined) {
      clearTimeout(hoverPrefetchTimer.current);
      hoverPrefetchTimer.current = undefined;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelHoverPrefetch();
      if (quickAddTimer.current !== undefined) {
        clearTimeout(quickAddTimer.current);
        quickAddTimer.current = undefined;
      }
    };
  }, []);

  const flashQuickAdded = () => {
    if (!mountedRef.current) return;
    if (quickAddTimer.current !== undefined) clearTimeout(quickAddTimer.current);
    setQuickAddState('added');
    quickAddTimer.current = setTimeout(() => {
      quickAddTimer.current = undefined;
      if (mountedRef.current) setQuickAddState('idle');
    }, 1400);
  };

  const prefetchProduct = () => {
    cancelHoverPrefetch();
    if (!href || prefetchedHref.current === href) return;
    prefetchedHref.current = href;
    router.prefetch(href);
  };

  const scheduleHoverPrefetch = () => {
    if (!href || prefetchedHref.current === href || hoverPrefetchTimer.current !== undefined) return;
    hoverPrefetchTimer.current = setTimeout(() => {
      hoverPrefetchTimer.current = undefined;
      prefetchProduct();
    }, 100);
  };

  const activeDeliveryPill = deliveryPill || shippingTag;
  const rawImage =
    finishes && finishes[selectedFinishIdx]?.imageUrl
      ? finishes[selectedFinishIdx].imageUrl
      : imageUrl;
  const currentImage = fallbackImage[rawImage] ?? rawImage;
  const resolvedSourceSet =
    rawImage === imageUrl && imageSourceSet
      ? fallbackImage[rawImage]
        ? (stripMediaVersionFromSrcSet(imageSourceSet) ?? undefined)
        : imageSourceSet
      : undefined;
  const resolvedSecondarySrc = secondaryImageUrl
    ? (fallbackImage[secondaryImageUrl] ?? secondaryImageUrl)
    : undefined;
  const resolvedSecondarySourceSet =
    secondaryImageUrl && secondaryImageSourceSet
      ? fallbackImage[secondaryImageUrl]
        ? (stripMediaVersionFromSrcSet(secondaryImageSourceSet) ?? undefined)
        : secondaryImageSourceSet
      : undefined;

  const handleWishlistToggle = (active: boolean) => {
    if (onWishlistToggle) {
      setCallbackWishlist(active);
      onWishlistToggle(active);
      return;
    }
    if (!href?.startsWith('/products/')) return;
    toggleWishlistItem({
      id,
      handle: href.slice('/products/'.length).split('?')[0] ?? '',
      title,
      subtitle: subtitle ?? '',
      category: 'all',
      categoryLabel: 'Saved product',
      price: price ?? '0',
      imageUrl,
      alt: imageAlt ?? title,
      inStock: !isSoldOut,
    });
  };

  const handleCardClick = (e: React.MouseEvent) => {
    if (onClick) {
      onClick();
      return;
    }
    if (href && !(e.target as HTMLElement).closest('button, a, input, select')) {
      router.push(href);
    }
  };

  const content = (
    <article
      aria-label={title}
      className={cx(
        'group relative flex min-w-0 flex-col cursor-pointer press-card',
        isSoldOut && 'opacity-90',
        className,
      )}
      data-pressable=""
      data-product-id={id}
      data-scroll-anchor={`product:${id}`}
      onClick={handleCardClick}
      onFocus={prefetchProduct}
      onTouchStart={prefetchProduct}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') {
          scheduleHoverPrefetch();
          if (secondaryImageUrl) setAlternateRequested(true);
        }
      }}
      onPointerLeave={cancelHoverPrefetch}
    >
      {/* 3:4 Aspect Ratio Hero Container */}
      <div
        className="relative w-full aspect-[3/4] rounded-xl overflow-hidden bg-surface-container-low"
        data-press-media=""
      >
        {href ? (
          <Link
            aria-label={`View ${title}`}
            aria-hidden="true"
            className="absolute inset-0 z-[1] rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={href}
            prefetch={false}
            tabIndex={-1}
          >
            <LinkPending className="absolute bottom-3 left-3 rounded-full bg-surface-container-lowest p-2 text-primary shadow-sm" label={`Opening ${title}…`} />
          </Link>
        ) : null}
        {/* Primary Product Artwork */}
        <StorefrontImage
          alt={imageAlt || title}
          className={cx(
            'size-full object-cover transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none',
            !isSoldOut && 'group-hover:scale-[1.03] motion-reduce:group-hover:scale-100',
            isSoldOut && 'filter grayscale-[30%]',
            readyAlternate === secondaryImageUrl &&
              readyAlternate &&
              !isSoldOut &&
              'group-hover:opacity-0',
          )}
          priority={Boolean(eagerImage)}
          width={640}
          height={853}
          sizes={rawImage === imageUrl ? imageSizes : undefined}
          srcSet={resolvedSourceSet}
          src={currentImage}
          onPermanentError={() => setFailedImage(currentImage)}
          fallback={
            <div
              role="img"
              aria-label={imageAlt || title}
              className="flex size-full flex-col items-center justify-center bg-gradient-to-br from-surface-container-low to-surface-container-high p-4 text-center select-none"
            >
              <span
                aria-hidden="true"
                className="font-serif text-3xl font-semibold leading-none text-primary/35"
              >
                M
              </span>
              <span className="mt-1.5 font-label-sm text-[10px] font-medium text-on-surface-variant/75">
                Image unavailable
              </span>
            </div>
          }
        />

        {/* Secondary Image for Desktop Hover Crossfade (mouse hover only, lazy-mounted) */}
        {alternateRequested &&
        resolvedSecondarySrc &&
        secondaryImageUrl &&
        currentImage &&
        failedImage !== currentImage &&
        !isSoldOut ? (
          <img
            alt=""
            aria-hidden="true"
            decoding="async"
            width={640}
            height={853}
            sizes={imageSizes}
            srcSet={resolvedSecondarySourceSet}
            className={cx(
              'absolute inset-0 size-full object-cover opacity-0 transition-opacity duration-250 ease-out motion-reduce:transition-none pointer-events-none',
              readyAlternate === secondaryImageUrl && 'group-hover:opacity-100',
            )}
            onLoad={() => setReadyAlternate(secondaryImageUrl)}
            onError={() => {
              const unversioned = !fallbackImage[secondaryImageUrl]
                ? stripMediaVersion(secondaryImageUrl)
                : null;
              if (unversioned) {
                setFallbackImage((previous) => ({ ...previous, [secondaryImageUrl]: unversioned }));
                return;
              }
              setReadyAlternate(undefined);
            }}
            src={resolvedSecondarySrc}
          />
        ) : null}

        {/* Top-Left Editorial Capsule Badge */}
        {badge ? (
          <span
            className={cx(
              'absolute top-2.5 left-2.5 z-10 px-2 py-0.5 rounded-full font-label-sm text-[10px] font-bold tracking-wider uppercase shadow-sm',
              resolveBadgeStyle(badge, badgeType),
            )}
          >
            {badge}
          </span>
        ) : null}

        {/* Top-Right Frosted Wishlist Toggle */}
        {showWishlist && (onWishlistToggle || href?.startsWith('/products/')) ? (
          <div className="absolute top-2.5 right-2.5 z-10">
            <WishlistButton
              active={saved}
              className="shadow-sm"
              disabled={saved === null || wishlistPending}
              pending={wishlistPending}
              onToggle={handleWishlistToggle}
              productTitle={title}
              size="md"
              variant="floating"
            />
          </div>
        ) : null}

        {/* Floating Bottom Reassurance / Rating Pill */}
        {!isSoldOut && activeDeliveryPill ? (
          <div
            className={cx(
              'absolute bottom-2 left-2 right-2 z-10 flex items-center gap-1 rounded-full bg-surface-container-lowest/92 px-2.5 py-1 backdrop-blur-sm shadow-2xs',
              onAddToCart && 'transition-opacity duration-150 group-hover:opacity-0',
            )}
          >
            <BoltIcon className="text-tertiary shrink-0" size={13} />
            <span className="font-label-sm text-[10px] text-tertiary font-bold tracking-tight truncate">
              {activeDeliveryPill}
            </span>
          </div>
        ) : !isSoldOut && rating ? (
          <div
            className={cx(
              'absolute bottom-2 left-2 z-10 flex items-center gap-1 rounded-full bg-surface-container-lowest/92 px-2.5 py-0.5 backdrop-blur-sm shadow-2xs',
              onAddToCart && 'transition-opacity duration-150 group-hover:opacity-0',
            )}
          >
            <StarIcon className="text-warning fill-warning shrink-0" size={12} />
            <span className="font-label-sm text-[10px] text-on-surface font-semibold tabular-nums">
              {rating.score.toFixed(1)} ({rating.count})
            </span>
          </div>
        ) : null}

        {/* Sold-Out Atelier Scrim & Notify Action */}
        {isSoldOut ? (
          <div className="pointer-events-none absolute inset-0 z-5 bg-inverse-surface/35 backdrop-blur-[1px] flex flex-col items-center justify-center p-3 text-center">
            <span className="rounded-full bg-on-surface/80 px-3 py-1 font-label-sm text-[11px] font-bold uppercase tracking-wider text-surface-container-lowest shadow-xs">
              {soldOutLabel}
            </span>
            {onNotifyMe ? (
              <button
                className="pointer-events-auto mt-2 text-[11px] font-label-sm font-semibold text-on-primary bg-primary/95 px-3 py-1.5 rounded-lg press-chip select-none hover:bg-primary flex items-center gap-1.5 shadow-sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onNotifyMe?.();
                }}
                type="button"
              >
                <BellIcon size={14} />
                <span>{notifyMeLabel}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Desktop Slide-Up Quick Add Bar */}
        {!isSoldOut && onAddToCart ? (
          <div
            className={cx(
              'absolute inset-x-2 bottom-2 z-20',
              variant === 'desktop' ? 'flex' : variant === 'mobile' ? 'hidden' : 'hidden md:flex',
              'items-center justify-center gap-1.5 py-2 px-3 rounded-lg',
              'bg-surface-container-lowest/95 backdrop-blur-md text-primary font-label-sm text-xs font-semibold shadow-md',
              'translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100',
              'transition-[transform,opacity,background-color,color] duration-200 ease-out',
              'hover:bg-primary hover:text-on-primary',
            )}
          >
            <button
              aria-busy={quickAddState === 'pending' || undefined}
              className="relative flex size-full select-none items-center justify-center gap-1.5 rounded-lg press-cta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-wait"
              disabled={quickAddState === 'pending'}
              onClick={(e) => {
                e.stopPropagation();
                if (quickAddState === 'pending') return;
                const btn = e.currentTarget;
                const sourceRect = captureSourceRect(btn);
                bounceControl(btn);
                const result = onAddToCart();
                const flyOptions = currentImage ? { imageUrl: currentImage } : undefined;
                if (result && typeof (result as Promise<unknown>).then === 'function') {
                  setQuickAddState('pending');
                  const endAnchoredScope = beginAnchoredErrorScope();
                  void (result as Promise<boolean | void>).then(
                    (outcome) => {
                      endAnchoredScope();
                      if (outcome !== false) {
                        flashQuickAdded();
                        if (!flyDotToTarget('bag', sourceRect, flyOptions)) {
                          notifyBagAdded();
                        }
                      } else if (mountedRef.current) {
                        setQuickAddState('idle');
                      }
                    },
                    (error: unknown) => {
                      if (mountedRef.current) setQuickAddState('idle');
                      const issue = cartIssue(error, Date.now(), true);
                      if (isTransientCartIssue(issue)) {
                        showButtonBubble(btn, issue.message, { tone: 'danger' });
                      }
                      endAnchoredScope();
                    },
                  );
                } else if (result !== false) {
                  flashQuickAdded();
                  if (!flyDotToTarget('bag', sourceRect, flyOptions)) {
                    notifyBagAdded();
                  }
                }
              }}
              type="button"
            >
              <span
                aria-hidden={quickAddState !== 'idle' || undefined}
                className={cx(
                  'inline-flex items-center justify-center gap-1.5',
                  quickAddState !== 'idle' && 'invisible',
                )}
              >
                <ShoppingBagIcon size={14} />
                <span>Quick Add to Bag</span>
              </span>
              {quickAddState === 'pending' ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <Spinner label={`Adding ${title} to bag…`} size="xs" />
                </span>
              ) : quickAddState === 'added' ? (
                <span
                  className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1"
                  role="status"
                >
                  <CheckIcon aria-hidden="true" size={14} strokeWidth="2.5" />
                  <span>Added</span>
                </span>
              ) : null}
            </button>
          </div>
        ) : null}
      </div>

      {/* Product Details Column */}
      <div className="flex flex-col mt-2.5 gap-0.5">
        {/* Row 1: Finishes Swatches, Attribute Tag, or Desktop Rating (rendered only when populated) */}
        {(finishes && finishes.length > 0) ||
        attributeTag ||
        (rating && activeDeliveryPill && !isSoldOut) ? (
          <div className="flex items-center justify-between gap-1.5 mb-0.5 min-h-[16px]">
            {finishes && finishes.length > 0 ? (
              <div className="flex items-center gap-1.5">
                {finishes.map((finish, idx) => (
                  <button
                    aria-label={finish.name}
                    className={cx(
                      'size-2.5 rounded-full press-chip select-none',
                      'shadow-[0_0_0_1px_rgba(0,0,0,0.12)]',
                      selectedFinishIdx === idx
                        ? 'ring-1 ring-primary/60 ring-offset-1 scale-110'
                        : 'hover:scale-110 opacity-90 hover:opacity-100',
                    )}
                    key={finish.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFinishIdx(idx);
                    }}
                    style={{ backgroundColor: finish.color }}
                    title={finish.name}
                    type="button"
                  />
                ))}
                {finishesCountLabel ? (
                  <span className="font-label-sm text-[10px] text-on-surface-variant ml-0.5">
                    {finishesCountLabel}
                  </span>
                ) : null}
              </div>
            ) : attributeTag ? (
              <span
                className={cx(
                  'font-label-sm text-[10px] font-medium',
                  attributeTag.toLowerCase().includes('gold') ||
                    attributeTag.toLowerCase().includes('plated') ||
                    attributeTag.toLowerCase().includes('silk')
                    ? 'text-tertiary font-semibold'
                    : attributeTag.toLowerCase().includes('soon') ||
                        attributeTag.toLowerCase().includes('restock')
                      ? 'text-outline'
                      : 'text-on-surface-variant',
                )}
              >
                {attributeTag}
              </span>
            ) : (
              <span />
            )}

            {/* Desktop Star Rating Pill in Row 1 when delivery pill took the image */}
            {rating && activeDeliveryPill && !isSoldOut ? (
              <div
                className={cx(
                  'items-center gap-1 font-label-sm text-[10px] text-on-surface-variant tabular-nums',
                  variant === 'desktop' ? 'flex' : 'hidden md:flex',
                )}
              >
                <StarIcon className="text-warning fill-warning shrink-0" size={11} />
                <span className="font-bold text-on-surface">{rating.score.toFixed(1)}</span>
                <span className="text-on-surface-variant/70">({rating.count})</span>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Row 2: Product Title */}
        <h3
          className={cx(
            'font-headline-sm text-headline-sm font-semibold leading-snug wrap-anywhere',
            'line-clamp-2',
            isSoldOut ? 'text-on-surface-variant' : 'text-on-surface',
          )}
        >
          {href ? (
            <Link
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href={href}
              prefetch={false}
            >
              {title}
              <LinkPending className="ml-2 inline-flex" label={`Opening ${title}…`} />
            </Link>
          ) : (
            title
          )}
        </h3>

        {variantLabel && (
          <p className="text-body-sm text-on-surface-variant wrap-anywhere">{variantLabel}</p>
        )}

        {/* Row 3: Editorial Subtitle (Visible on desktop or when expanded) */}
        {subtitle ? (
          <p
            className={cx(
              'mt-0.5 text-body-sm text-[11px] text-on-surface-variant line-clamp-1',
              variant === 'mobile' ? 'hidden' : 'hidden md:block',
            )}
          >
            {subtitle}
          </p>
        ) : null}

        {/* Row 4: Price & Savings Row */}
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 wrap-anywhere">
          <span
            className={cx(
              'text-price-md font-semibold tabular-nums',
              isSoldOut ? 'text-on-surface-variant' : 'text-on-surface',
            )}
          >
            {price === null ? (
              'Price unavailable'
            ) : (
              <>
                {pricePrefix && (
                  <span className="text-body-sm font-normal text-on-surface-variant">
                    {pricePrefix}{' '}
                  </span>
                )}
                <Money amount={price} currency={currency} />
              </>
            )}
          </span>

          {originalPrice ? (
            <span className="text-body-sm text-on-surface-variant/70 line-through tabular-nums">
              <Money amount={originalPrice} currency={currency} />
            </span>
          ) : null}
        </div>

        {href && selectionLinkLabel && !isSoldOut && (
          <Link
            href={href}
            prefetch={false}
            aria-label={`${selectionLinkLabel} for ${title}`}
            className="inline-flex min-h-12 items-center font-semibold text-primary underline underline-offset-4"
          >
            {selectionLinkLabel}
          </Link>
        )}

        {/* Optional Mobile Persistent Button (Legacy / Specimen Support) */}
        {showAddButton && !isSoldOut && onAddToCart ? (
          <button
            className="mt-3 flex h-10 w-full select-none items-center justify-center gap-1.5 rounded-xl bg-primary text-label-md font-semibold text-white shadow-xs press-cta hover:bg-primary-hover"
            onClick={(e) => {
              e.stopPropagation();
              onAddToCart();
            }}
            type="button"
          >
            <ShoppingBagIcon size={16} />
            <span>Add to Bag</span>
          </button>
        ) : null}
      </div>
    </article>
  );

  return content;
}

/** Convenience wrapper explicitly configured for Mobile and Tablet viewports */
export function MobileProductCard(props: Omit<ProductCardProps, 'variant'>) {
  return <ProductCard {...props} variant="mobile" />;
}

/** Convenience wrapper explicitly configured for Desktop viewports with hover interactions */
export function DesktopProductCard(props: Omit<ProductCardProps, 'variant'>) {
  return <ProductCard {...props} variant="desktop" />;
}
