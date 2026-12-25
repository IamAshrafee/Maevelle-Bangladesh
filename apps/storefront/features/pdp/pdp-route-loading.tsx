'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Money } from '@/components/commerce/price';
import { Container } from '@/components/layout/container';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { DelayedFallback } from '@/components/ui/delayed-loading';
import { StarIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { readPdpSeed, type PdpDisplaySeed } from '@/lib/navigation/pdp-seed-store';
import { PdpTrustGrid } from './pdp-trust-grid';

function PdpColdSkeleton() {
  return (
    <main aria-busy="true" className="w-full bg-background pb-10 lg:pb-14">
      <p role="status" className="sr-only">
        Loading product details…
      </p>
      <div className="mx-auto max-w-[1240px] lg:px-6 lg:pt-6 xl:px-8">
        {/* Partial static breadcrumb root + separator + inline token */}
        <div className="px-4 pt-3 pb-2.5 lg:mb-6 lg:px-0 lg:pt-0 lg:pb-0">
          <Breadcrumb
            items={[
              { label: 'Categories', href: '/categories' },
              { label: 'Loading product', loading: true, current: true },
            ]}
          />
        </div>
        <div className="flex flex-col lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-10 xl:gap-x-14">
          <div className="order-1 lg:col-span-7 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-border-subtle lg:bg-surface-container-low lg:shadow-xs">
            <Skeleton className="aspect-square w-full animate-none rounded-none lg:rounded-2xl" />
          </div>
          <div className="order-2 flex flex-col gap-5 px-4 pt-5 lg:sticky lg:top-24 lg:col-span-5 lg:gap-6 lg:px-0 lg:pt-0">
            <header className="flex flex-col gap-2.5 lg:gap-3">
              <div className="flex min-h-8 flex-wrap items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface-container-low px-3 py-1 text-caption text-on-surface-variant"
                >
                  <StarIcon size={13} className="text-primary-container/60" />
                  <InlineTokenSkeleton preset="label" widthClassName="w-[8ch]" />
                </span>
                <span
                  aria-hidden="true"
                  className="inline-flex min-h-6 min-w-[5.25rem] items-center rounded-full bg-surface-container-low/80 px-2.5 py-1 text-label-sm font-medium text-foreground-subtle"
                >
                  <InlineTokenSkeleton preset="price-sm" />
                </span>
              </div>

              {/* Exact H1 typography box so height matches 1:1 on resolution */}
              <h1 className="m-0 font-serif text-[23px] leading-snug font-semibold tracking-tight text-on-surface sm:text-[26px] lg:text-[28px] lg:leading-tight xl:text-[32px]">
                <InlineTokenSkeleton preset="title" widthClassName="w-[78%]" />
              </h1>

              {/* Exact price typography box */}
              <div className="min-h-[2.25rem] pt-0.5 lg:min-h-[2.5rem]">
                <p className="m-0 text-[22px] leading-tight font-bold tracking-tight tabular-nums text-primary lg:text-[26px]">
                  <InlineTokenSkeleton preset="price" />
                </p>
              </div>

              {/* Reserved SKU slot */}
              <div className="min-h-[1.25rem] leading-[1.25rem]">
                <p className="m-0 font-label-sm text-caption leading-[1.25rem] tracking-wide text-foreground-subtle tabular-nums">
                  SKU: <InlineTokenSkeleton preset="sku" />
                </p>
              </div>
            </header>

            <div className="flex flex-col gap-2.5" aria-hidden="true">
              <p className="m-0 text-label-md font-semibold text-on-surface">
                <InlineTokenSkeleton preset="label" widthClassName="w-[8ch]" />
              </p>
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2].map((item) => (
                  <Skeleton
                    key={item}
                    variant="button"
                    className="h-11 w-14 animate-none rounded-xl"
                  />
                ))}
              </div>
            </div>

            {/* Static CTA button shells locked at final height */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2.5 xl:gap-3">
                <Skeleton variant="button" className="h-13 w-32 animate-none rounded-xl" />
                <Button
                  type="button"
                  disabled
                  aria-busy="true"
                  variant="primary-cta"
                  className="min-h-13 min-w-0 flex-1 rounded-full px-5 text-label lg:text-headline-sm"
                >
                  Add to Bag
                </Button>
              </div>
              <Button
                type="button"
                disabled
                aria-busy="true"
                variant="outline"
                className="min-h-12 w-full rounded-full"
              >
                Buy now
              </Button>
            </div>

            <PdpTrustGrid />
          </div>
        </div>
      </div>
    </main>
  );
}

function PdpSeededShell({ seed }: { readonly seed: PdpDisplaySeed }) {
  const breadcrumbs = [
    seed.categoryName && seed.categoryPath
      ? { label: seed.categoryName, href: `/categories/${seed.categoryPath}` }
      : { label: 'Categories', href: '/categories' },
    { label: seed.title, current: true },
  ];
  const currency = seed.currency ?? 'BDT';
  const hasPrice = seed.price !== undefined && seed.price !== null && seed.price !== '';
  const hasSavings =
    hasPrice &&
    seed.originalPrice !== undefined &&
    seed.originalPrice !== null &&
    Number(seed.originalPrice) > Number(seed.price);

  return (
    <main aria-busy="true" className="w-full bg-background pb-10 lg:pb-14">
      <p role="status" className="sr-only">
        Loading live availability and options for {seed.title}…
      </p>
      <div className="mx-auto max-w-[1240px] lg:px-6 lg:pt-6 xl:px-8">
        <div className="px-4 pt-3 pb-2.5 lg:mb-6 lg:px-0 lg:pt-0 lg:pb-0">
          <Breadcrumb items={breadcrumbs} />
        </div>

        <div className="flex flex-col lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-10 xl:gap-x-14">
          {/* Seeded primary hero image renders on Frame 1 at full opacity */}
          <div className="order-1 lg:col-span-7 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-border-subtle lg:bg-surface-container-low lg:shadow-xs">
            <div className="relative aspect-square w-full overflow-hidden bg-surface-container">
              {seed.imageUrl ? (
                <StorefrontImage
                  alt={seed.imageAlt || seed.title}
                  className="size-full object-cover"
                  priority
                  src={seed.imageUrl}
                  srcSet={seed.imageSourceSet}
                  sizes="(min-width: 1280px) 700px, (min-width: 1024px) 58vw, 100vw"
                  width={960}
                  height={960}
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex size-full items-center justify-center bg-gradient-to-br from-surface-container-low to-surface-container-high"
                >
                  <span className="font-serif text-4xl font-semibold text-primary/35 select-none">
                    M
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Seeded commercial header + locked-geometry live-delta placeholders */}
          <div className="order-2 flex flex-col gap-5 px-4 pt-5 lg:sticky lg:top-24 lg:col-span-5 lg:gap-6 lg:px-0 lg:pt-0">
            <header className="flex flex-col gap-2.5 lg:gap-3">
              <div className="flex min-h-8 flex-wrap items-center gap-2">
                {seed.rating && seed.rating.count > 0 ? (
                  <span className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-low px-3 py-1 text-caption whitespace-nowrap text-on-surface">
                    <StarIcon
                      aria-hidden="true"
                      size={13}
                      className="fill-current text-primary-container"
                    />
                    <span className="font-bold tabular-nums text-on-surface">
                      {seed.rating.score.toFixed(1)}
                    </span>
                    <span className="tabular-nums text-on-surface-variant">
                      ({seed.rating.count} {seed.rating.count === 1 ? 'review' : 'reviews'})
                    </span>
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-low px-3 py-1 text-caption font-medium whitespace-nowrap text-on-surface-variant"
                  >
                    <StarIcon size={13} className="text-primary-container/60" />
                    <InlineTokenSkeleton preset="label" widthClassName="w-[8ch]" />
                  </span>
                )}
                {/* Reserved availability slot — live stock status fills in once streamed */}
                <span
                  aria-hidden="true"
                  className="inline-flex min-h-6 min-w-[5.25rem] shrink-0 items-center rounded-full bg-surface-container-low/80 px-2.5 py-1 text-label-sm font-medium whitespace-nowrap text-foreground-subtle"
                >
                  Checking…
                </span>
              </div>

              <h1 className="m-0 font-serif text-[23px] leading-snug font-semibold tracking-tight text-on-surface sm:text-[26px] lg:text-[28px] lg:leading-tight xl:text-[32px]">
                {seed.title}
              </h1>

              <div className="min-h-[2.25rem] pt-0.5 lg:min-h-[2.5rem]">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 tabular-nums">
                  {hasPrice ? (
                    <>
                      {seed.pricePrefix ? (
                        <span className="text-body-sm font-medium text-on-surface-variant">
                          {seed.pricePrefix}
                        </span>
                      ) : null}
                      <Money
                        amount={seed.price!}
                        currency={currency}
                        className="text-[22px] leading-tight font-bold tracking-tight text-primary lg:text-[26px]"
                      />
                      {hasSavings ? (
                        <Money
                          amount={seed.originalPrice!}
                          currency={currency}
                          className="text-[16px] font-medium text-foreground-subtle line-through lg:text-[17px]"
                        />
                      ) : null}
                    </>
                  ) : (
                    <p className="m-0 text-[22px] leading-tight font-bold tracking-tight text-primary lg:text-[26px]">
                      <InlineTokenSkeleton preset="price" srLabel="Loading live price" />
                    </p>
                  )}
                </div>
              </div>

              {/* Reserved SKU height keeps buttons locked during delta hydration */}
              <div className="min-h-[1.25rem] leading-[1.25rem]" aria-hidden="true">
                {seed.variantLabel ? (
                  <p className="m-0 text-caption leading-[1.25rem] text-foreground-subtle">
                    {seed.variantLabel}
                  </p>
                ) : null}
              </div>
            </header>

            {/* Locked-height live options placeholder — never fakes selectable/purchasable stock */}
            <div className="flex flex-col gap-2.5" aria-hidden="true">
              <p className="m-0 text-label-md font-semibold text-on-surface">
                <InlineTokenSkeleton preset="label" widthClassName="w-[8ch]" />
              </p>
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2].map((idx) => (
                  <span
                    key={idx}
                    className="inline-flex h-11 w-14 rounded-xl bg-surface-container-low"
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <div className="flex w-full items-center gap-2.5 xl:gap-3">
                <div
                  aria-hidden="true"
                  className="h-13 w-32 shrink-0 rounded-xl bg-surface-container-low"
                />
                <Button
                  type="button"
                  disabled
                  aria-busy="true"
                  variant="primary-cta"
                  className="min-h-13 min-w-0 flex-1 rounded-full px-5 text-label lg:text-headline-sm"
                >
                  Checking options…
                </Button>
              </div>
              <Button
                type="button"
                disabled
                aria-busy="true"
                variant="outline"
                className="min-h-12 w-full rounded-full"
              >
                Buy now
              </Button>
            </div>

            <PdpTrustGrid />

            {seed.categoryName && seed.categoryPath ? (
              <p className="sr-only">
                <Link href={`/categories/${seed.categoryPath}`}>{seed.categoryName}</Link>
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}

/**
 * Tier-2 PDP route loading boundary.
 *
 * - Warm navigation (from card, search hit, wishlist, or cart): immediately renders
 *   the seeded hero photo, title, base price, rating pill, and locked buying column
 *   while live variant stock, full gallery angles, specs, and reviews stream in.
 * - Cold deep link (direct URL entry, no seed): uses `<DelayedFallback>` (180ms)
 *   with Chrome-First partial breadcrumb root, exact typography boxes, and static CTA shells.
 */
export function PdpRouteLoading() {
  const params = useParams<{ handle?: string | string[] }>();
  const rawHandle = Array.isArray(params?.handle) ? params.handle[0] : params?.handle;
  const seed = typeof window !== 'undefined' ? readPdpSeed(rawHandle) : null;

  if (seed) {
    return <PdpSeededShell seed={seed} />;
  }

  return (
    <DelayedFallback placeholderClassName="min-h-[80vh]">
      <Container className="px-0">
        <PdpColdSkeleton />
      </Container>
    </DelayedFallback>
  );
}
