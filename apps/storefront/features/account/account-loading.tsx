import { InlineTokenSkeleton, NumericValueSlot } from '@/components/ui/inline-token-skeleton';

const card = 'min-w-0 rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-6';

/**
 * Chrome-First Account overview skeleton preserving real card headings
 * (`Latest order`, `Saved addresses`, `Profile & Security`) with inline tokens
 * matched to the exact typography boxes.
 */
export function AccountLoading({ label }: { readonly label: string }) {
  return (
    <div role="status" aria-busy="true" className="grid gap-4">
      <p className="sr-only">{label}</p>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className={card} aria-hidden="true">
          <h2 className="font-serif text-2xl font-semibold text-on-surface">Latest order</h2>
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-semibold text-on-surface">
              Order <InlineTokenSkeleton preset="sku" />
            </p>
            <span className="font-semibold tabular-nums text-on-surface">
              <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
            </span>
          </div>
          <p className="mt-1 text-sm text-on-surface-variant">
            <InlineTokenSkeleton preset="date" />
          </p>
          <p className="mt-3 text-sm text-on-surface-variant">
            <InlineTokenSkeleton preset="label" widthClassName="w-[16ch]" />
          </p>
        </section>

        <section className={card} aria-hidden="true">
          <h2 className="font-serif text-2xl font-semibold text-on-surface">Saved addresses</h2>
          <p className="mt-3 text-on-surface-variant">
            <InlineTokenSkeleton preset="title" widthClassName="w-[18ch]" />
          </p>
        </section>
      </div>

      <section className={card} aria-hidden="true">
        <h2 className="font-serif text-2xl font-semibold text-on-surface">
          Profile &amp; Security
        </h2>
        <p className="mt-3 text-on-surface-variant">
          Update your contact details, sign-in email and password, or manage active sessions.
        </p>
      </section>
    </div>
  );
}

/** 1:1 metric-matched order row skeleton matching `OrderList` rows. */
export function OrderListSkeleton({
  label = 'Loading your orders…',
  count = 3,
}: {
  readonly label?: string;
  readonly count?: number;
}) {
  return (
    <div role="status" aria-busy="true" className="grid gap-3">
      <p className="sr-only">{label}</p>
      {Array.from({ length: count }, (_, idx) => (
        <article
          aria-hidden="true"
          className="grid min-w-0 gap-3 rounded-xl border border-border bg-surface-container-lowest p-4 sm:grid-cols-[1.2fr_1fr_auto] sm:items-center sm:gap-5"
          key={idx}
        >
          <div className="min-w-0">
            <h2 className="font-semibold text-on-surface">
              Order <InlineTokenSkeleton preset="sku" />
            </h2>
            <p className="text-sm text-on-surface-variant">
              <InlineTokenSkeleton preset="date" /> · <InlineTokenSkeleton preset="count-phrase" />
            </p>
          </div>
          <div className="text-sm">
            <p className="font-medium text-on-surface">
              <InlineTokenSkeleton preset="label" widthClassName="w-[10ch]" />
            </p>
            <p className="text-on-surface-variant">
              <InlineTokenSkeleton preset="label" widthClassName="w-[16ch]" />
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
            <span className="font-semibold tabular-nums text-on-surface">
              <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
            </span>
            <span className="inline-flex min-h-12 items-center font-semibold text-primary/40">
              View order
            </span>
          </div>
        </article>
      ))}
    </div>
  );
}

/** 1:1 metric-matched saved address card skeleton matching `AddressCard` layout. */
export function AddressListSkeleton({
  label = 'Loading addresses…',
  count = 2,
}: {
  readonly label?: string;
  readonly count?: number;
}) {
  return (
    <div role="status" aria-busy="true" className="grid gap-4 md:grid-cols-2">
      <p className="sr-only">{label}</p>
      {Array.from({ length: count }, (_, idx) => (
        <div
          aria-hidden="true"
          className="space-y-2 rounded-xl border border-border bg-surface-container-lowest p-4 sm:p-5"
          key={idx}
        >
          <p className="font-semibold text-on-surface">
            <InlineTokenSkeleton preset="name" />
          </p>
          <p className="text-sm text-on-surface-variant">
            <InlineTokenSkeleton preset="title" widthClassName="w-[24ch]" />
          </p>
          <p className="text-sm text-on-surface-variant">
            <InlineTokenSkeleton preset="label" widthClassName="w-[14ch]" />
          </p>
        </div>
      ))}
    </div>
  );
}
