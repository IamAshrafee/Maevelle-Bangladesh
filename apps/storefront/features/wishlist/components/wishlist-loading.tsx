import { Container } from '@/components/layout/container';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { StorefrontIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton, NumericValueSlot, Skeleton } from '@/components/ui/skeleton';

/**
 * 1:1 metric-matched Wishlist item card skeleton mirroring `WishlistItemCard`'s
 * exact `aspect-[3/4]` artwork, status pill, title line box, and price line box.
 */
function WishlistCardSkeleton({ inDrawer }: { readonly inDrawer: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`flex min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest ${
        inDrawer ? 'gap-3 p-2.5' : 'gap-3.5 p-3 sm:gap-5 sm:p-4'
      }`}
    >
      <Skeleton
        className={`aspect-[3/4] shrink-0 animate-none rounded-xl ${
          inDrawer ? 'w-20' : 'w-24 sm:w-28 lg:w-32'
        }`}
      />
      <div
        className={`flex min-w-0 flex-1 flex-col ${
          inDrawer ? 'justify-center gap-1' : 'justify-between gap-2.5'
        }`}
      >
        <div className="space-y-1">
          <div className="pt-0.5">
            <Skeleton
              variant="button"
              className={`animate-none rounded-full ${inDrawer ? 'h-4 w-16' : 'h-5 w-20'}`}
            />
          </div>
          <h2
            className={`${
              inDrawer ? 'text-body-md' : 'text-headline-sm'
            } font-semibold leading-snug text-on-surface`}
          >
            <InlineTokenSkeleton preset="title" widthClassName="w-[74%]" />
          </h2>
          <p className={`${inDrawer ? 'text-body-md' : 'text-price-md'} font-semibold tabular-nums`}>
            <InlineTokenSkeleton preset="price" />
          </p>
        </div>
        {!inDrawer ? (
          <div className="flex items-center justify-between gap-2.5 border-t border-border-subtle pt-2.5">
            <Skeleton variant="button" className="h-9 w-28 animate-none rounded-full" />
            <span className="text-label-md font-semibold text-primary/40">View piece</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Chrome-First Wishlist loading state matching `WishlistDesktopView` &
 * `WishlistMobileView` 1:1 (real breadcrumb, heading, summary chrome, and
 * private-edit reassurance card).
 */
export function WishlistLoading({
  inDrawer,
  label,
}: {
  readonly inDrawer: boolean;
  readonly label: string;
}) {
  if (inDrawer) {
    return (
      <div
        aria-busy="true"
        aria-label={label}
        className="space-y-2.5 px-4 py-4 sm:px-6"
        role="status"
      >
        <p className="sr-only">{label}…</p>
        {[0, 1, 2].map((item) => (
          <WishlistCardSkeleton inDrawer key={item} />
        ))}
      </div>
    );
  }

  return (
    <div aria-busy="true" aria-label={label} role="status">
      {/* Mobile header matching WishlistMobileView */}
      <header className="px-gutter pt-4 pb-3 sm:px-gutter-desktop lg:hidden">
        <div className="space-y-0.5">
          <h1 className="font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface">
            Your Wishlist
          </h1>
          <p className="text-caption font-medium tabular-nums text-on-surface-variant">
            <InlineTokenSkeleton preset="count-phrase" srLabel={label} /> saved
          </p>
        </div>
        <p className="mt-1.5 text-body-sm text-on-surface-variant">
          Pieces you love, saved for whenever inspiration strikes.
        </p>
      </header>

      <Container className="py-2 lg:py-8 md:lg:py-10">
        {/* Desktop header matching WishlistDesktopView */}
        <header className="mb-7 hidden space-y-2 border-b border-border-subtle pb-6 lg:block">
          <Breadcrumb items={[{ label: 'All Pieces', href: '/shop' }, { label: 'Wishlist' }]} />
          <div className="flex items-end justify-between gap-6">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="font-serif text-[2.125rem] leading-[1.12] font-semibold tracking-[-0.02em] text-on-surface md:text-[2.375rem]">
                  Your Wishlist
                </h1>
                <span className="text-label-md font-medium tabular-nums text-on-surface-variant">
                  <InlineTokenSkeleton preset="count-phrase" /> saved
                </span>
              </div>
              <p className="max-w-xl text-body-md text-on-surface-variant">
                A private edit of pieces you love, ready to revisit, move to your bag, or share.
              </p>
            </div>
          </div>
        </header>

        <div className="grid items-start gap-8 lg:grid-cols-12">
          <div className="space-y-3.5 lg:col-span-8">
            {[0, 1].map((item) => (
              <WishlistCardSkeleton inDrawer={false} key={item} />
            ))}
          </div>

          <aside className="hidden space-y-4 lg:col-span-4 lg:block">
            <div className="space-y-5 rounded-3xl bg-surface-container-low/80 p-6">
              <div className="flex items-baseline justify-between border-b border-border-subtle pb-3">
                <h2 className="font-serif text-headline-md font-semibold text-on-surface">
                  Summary
                </h2>
                <span className="text-caption font-medium tabular-nums text-on-surface-variant">
                  <InlineTokenSkeleton preset="count-phrase" />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-body-md">
                <span className="text-on-surface-variant">Available in view</span>
                <span className="font-semibold tabular-nums text-on-surface">
                  <NumericValueSlot loading minWidthClassName="min-w-[4ch]" preset="count" srLabel="" />
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary"
              >
                <StorefrontIcon size={18} />
              </span>
              <div className="space-y-1">
                <h3 className="text-label-md font-semibold text-on-surface">Your private edit</h3>
                <p className="text-caption leading-relaxed text-on-surface-variant">
                  Saved pieces stay private until you choose to share them. Prices and stock are
                  verified live when you move items to your bag.
                </p>
              </div>
            </div>
          </aside>
        </div>
      </Container>
    </div>
  );
}
