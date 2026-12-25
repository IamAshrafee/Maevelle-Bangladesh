import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { ArrowLeftIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton, NumericValueSlot } from '@/components/ui/inline-token-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Metric-matched cold skeleton for a single `CartLine`.
 * Mirrors the exact thumbnail aspect ratio, padding, grid columns, typography
 * line boxes, stepper height, and right-aligned total column.
 */
export function CartLineSkeleton({
  layout = 'page',
}: {
  readonly layout?: 'default' | 'page' | 'sheet';
}) {
  const isPage = layout === 'page';
  const isSheet = layout === 'sheet';

  return (
    <div
      aria-hidden="true"
      className={cx(
        isSheet ? 'space-y-2 py-3' : 'space-y-3 py-4 sm:py-5',
        isPage &&
          'lg:grid lg:grid-cols-[minmax(0,1fr)_9.5rem_7.5rem] lg:items-start lg:gap-x-4 lg:gap-y-2.5 lg:space-y-0',
      )}
    >
      <div
        className={cx(
          'flex min-w-0 items-start',
          isSheet ? 'gap-3' : 'gap-3 sm:gap-4',
          isPage && 'lg:col-start-1 lg:row-start-1',
        )}
      >
        <Skeleton
          className={cx(
            'aspect-[3/4] shrink-0 rounded-xl',
            isSheet ? 'w-[4.5rem]' : 'w-20 sm:w-24',
          )}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p
            className={cx(
              'font-semibold leading-snug text-on-surface',
              isSheet ? 'text-body-md' : 'text-body-md sm:text-headline-sm',
            )}
          >
            <InlineTokenSkeleton preset="title" widthClassName="w-[72%]" />
          </p>
          <p className="text-caption text-on-surface-variant">
            <InlineTokenSkeleton preset="label" widthClassName="w-[11ch]" />
          </p>
          <p className="text-caption tabular-nums text-on-surface-variant">
            <InlineTokenSkeleton preset="price-sm" /> each
          </p>
          <div className={cx('pt-0.5 text-body-sm tabular-nums', isPage && 'lg:hidden')}>
            <InlineTokenSkeleton preset="price" />
          </div>
        </div>
      </div>

      <div
        className={cx(
          'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5',
          isPage && 'lg:col-start-2 lg:row-start-1 lg:flex-col lg:items-start',
        )}
      >
        <Skeleton
          variant="button"
          className={cx('rounded-full', isSheet ? 'h-9 w-28' : 'h-10 w-32')}
        />
      </div>

      {isPage && (
        <div className="hidden min-w-0 pt-1 text-end text-body-sm lg:col-start-3 lg:row-start-1 lg:block">
          <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
        </div>
      )}
    </div>
  );
}

/**
 * Chrome-First Cart loading state.
 * Renders all static structure immediately (`Bag items`, `Quantity`, `Total`,
 * `Continue shopping`, `Merchandise summary`, row labels, disclaimer, `Checkout`
 * button shell, and policy links) while isolating waits strictly to inline tokens
 * and line-item rows.
 */
export function CartLoading({ rowCount = 2 }: { readonly rowCount?: number }) {
  return (
    <div role="status" aria-busy="true">
      <p className="sr-only">Loading your bag…</p>
      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="min-w-0 space-y-3 lg:col-span-8">
          <section
            aria-label="Bag items"
            className="min-w-0 divide-y divide-border-subtle rounded-3xl border border-border-subtle bg-surface-container-lowest px-4 sm:px-6"
          >
            <header className="flex items-baseline justify-between gap-4 py-3.5 sm:py-4 lg:grid lg:grid-cols-[minmax(0,1fr)_9.5rem_7.5rem]">
              <h2 className="font-serif text-xl font-semibold text-on-surface lg:font-sans lg:text-label-sm lg:font-semibold lg:tracking-[0.12em] lg:text-on-surface-variant lg:uppercase">
                Bag items
              </h2>
              <span
                aria-hidden="true"
                className="hidden text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase lg:block"
              >
                Quantity
              </span>
              <span
                aria-hidden="true"
                className="hidden text-end text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase lg:block"
              >
                Total
              </span>
              <span className="text-caption tabular-nums text-on-surface-variant lg:hidden">
                <InlineTokenSkeleton preset="count-phrase" />
              </span>
            </header>
            {Array.from({ length: rowCount }, (_, item) => (
              <CartLineSkeleton key={item} layout="page" />
            ))}
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <Link
              className="inline-flex min-h-9 items-center gap-1.5 text-label-md font-semibold text-primary transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href="/shop"
            >
              <ArrowLeftIcon aria-hidden="true" size={15} />
              <span>Continue shopping</span>
            </Link>
          </div>
        </div>

        <aside
          aria-label="Merchandise summary"
          className="min-w-0 space-y-5 rounded-3xl bg-surface-container-low/80 p-5 sm:p-6 lg:col-span-4"
        >
          <h2 className="font-serif text-headline-md font-semibold text-on-surface">
            Merchandise summary
          </h2>
          <dl className="text-body-sm tabular-nums">
            <div className="flex flex-wrap justify-between gap-x-3 pb-2.5 text-on-surface-variant">
              <dt>Subtotal</dt>
              <dd className="font-medium text-on-surface">
                <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border-subtle pt-3 text-on-surface">
              <dt className="font-semibold">Merchandise total</dt>
              <dd className="text-price-md font-semibold">
                <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
              </dd>
            </div>
          </dl>
          <div className="space-y-3 border-t border-border-subtle pt-4 text-body-sm text-on-surface-variant">
            <p className="text-caption leading-relaxed text-on-surface-variant">
              Delivery charges and final availability are confirmed at checkout.
            </p>
            <Button
              type="button"
              disabled
              aria-busy="true"
              variant="primary-cta"
              className="min-h-12 w-full rounded-full"
            >
              Checkout
            </Button>
            <nav
              aria-label="Shopping policies"
              className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1 text-caption text-on-surface-variant"
            >
              <Link
                className="underline decoration-border-strong underline-offset-4 transition-colors hover:text-primary"
                href="/policies/shipping"
              >
                Shipping &amp; Delivery
              </Link>
              <span aria-hidden="true" className="text-border-strong">
                ·
              </span>
              <Link
                className="underline decoration-border-strong underline-offset-4 transition-colors hover:text-primary"
                href="/policies/returns"
              >
                Returns &amp; Refunds
              </Link>
            </nav>
          </div>
        </aside>
      </div>
    </div>
  );
}
