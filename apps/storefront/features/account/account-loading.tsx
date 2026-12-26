import { InlineTokenSkeleton, NumericValueSlot } from '@/components/ui/inline-token-skeleton';

const card = 'min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-6';

/**
 * Chrome-First Account overview skeleton preserving real Hub rows (mobile) and
 * concierge cards + metric strip (desktop) with exact typography box heights.
 */
export function AccountOverviewSkeleton({ label = 'Loading your account overview…' }: { readonly label?: string }) {
  return (
    <div role="status" aria-busy="true" className="grid gap-5">
      <p className="sr-only">{label}</p>

      {/* Desktop 3-stat calm strip */}
      <div aria-hidden="true" className="hidden gap-3 sm:grid-cols-3 lg:grid">
        {['Orders', 'Active', 'Addresses'].map((metric) => (
          <div
            key={metric}
            className="rounded-2xl border border-border-subtle bg-surface-container-lowest px-5 py-4"
          >
            <p className="text-caption font-medium text-on-surface-variant">{metric}</p>
            <p className="mt-1 text-headline-md font-semibold tabular-nums text-on-surface">
              <InlineTokenSkeleton preset="count" />
            </p>
          </div>
        ))}
      </div>

      {/* Latest order showcase */}
      <section className={card} aria-hidden="true">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-headline-md font-semibold text-on-surface">Latest order</h2>
          <span className="text-body-sm font-semibold tabular-nums text-on-surface">
            <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
          </span>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="size-12 shrink-0 rounded-xl bg-surface-container-high/70 animate-pulse motion-reduce:animate-none" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-body-md font-semibold text-on-surface">
              Order <InlineTokenSkeleton preset="sku" />
            </p>
            <p className="text-body-sm text-on-surface-variant">
              <InlineTokenSkeleton preset="date" /> · <InlineTokenSkeleton preset="label" widthClassName="w-[10ch]" />
            </p>
          </div>
        </div>
      </section>

      {/* Mobile iOS Hub grouped navigation skeleton */}
      <div
        aria-hidden="true"
        className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-lowest lg:hidden"
      >
        {['My Orders', 'Saved Addresses', 'Profile & Security'].map((item) => (
          <div key={item} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3">
            <span className="text-body-md font-medium text-on-surface">{item}</span>
            <InlineTokenSkeleton preset="count-phrase" widthClassName="w-[8ch]" />
          </div>
        ))}
      </div>

      {/* Desktop Saved Addresses card */}
      <div aria-hidden="true" className="hidden gap-4 lg:grid lg:grid-cols-2">
        <section className={card}>
          <h2 className="font-serif text-headline-md font-semibold text-on-surface">
            Saved addresses
          </h2>
          <p className="mt-3 text-body-sm text-on-surface-variant">
            <InlineTokenSkeleton preset="title" widthClassName="w-[20ch]" />
          </p>
        </section>
        <section className={card}>
          <h2 className="font-serif text-headline-md font-semibold text-on-surface">
            Profile &amp; Security
          </h2>
          <p className="mt-3 text-body-sm text-on-surface-variant">
            Manage contact details, password, and active sessions.
          </p>
        </section>
      </div>
    </div>
  );
}

/** Backwards-compatible alias for `AccountOverviewSkeleton`. */
export const AccountLoading = AccountOverviewSkeleton;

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
          className="grid min-w-0 gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:grid-cols-[auto_1.2fr_1fr_auto] sm:items-center sm:gap-5"
          key={idx}
        >
          <div className="flex -space-x-2">
            <div className="size-11 rounded-xl border border-surface-container-lowest bg-surface-container-high/70 animate-pulse motion-reduce:animate-none" />
            <div className="size-11 rounded-xl border border-surface-container-lowest bg-surface-container-high/55 animate-pulse motion-reduce:animate-none" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-body-md font-semibold text-on-surface">
              Order <InlineTokenSkeleton preset="sku" />
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              <InlineTokenSkeleton preset="date" /> · <InlineTokenSkeleton preset="count-phrase" />
            </p>
          </div>
          <div className="space-y-1 text-body-sm">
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
            <span className="inline-flex min-h-11 items-center text-body-sm font-semibold text-primary/40">
              View order
            </span>
          </div>
        </article>
      ))}
    </div>
  );
}

/** 1:1 Chrome-First skeleton matching `OrderDetail` header + 2-column layout. */
export function OrderDetailSkeleton({
  label = 'Loading order details…',
}: {
  readonly label?: string;
}) {
  return (
    <div role="status" aria-busy="true" className="grid gap-5">
      <p className="sr-only">{label}</p>
      <header
        aria-hidden="true"
        className="flex flex-wrap items-end justify-between gap-4 border-b border-border-subtle pb-5"
      >
        <div className="space-y-2">
          <h1 className="font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
            Order <InlineTokenSkeleton preset="sku" />
          </h1>
          <p className="text-body-sm text-on-surface-variant">
            Placed <InlineTokenSkeleton preset="date" />
          </p>
        </div>
        <div className="space-y-1 text-body-sm">
          <p className="font-semibold text-on-surface">
            <InlineTokenSkeleton preset="label" widthClassName="w-[10ch]" />
          </p>
          <p className="text-on-surface-variant">
            <InlineTokenSkeleton preset="label" widthClassName="w-[16ch]" />
          </p>
        </div>
      </header>
      <div aria-hidden="true" className="grid items-start gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="grid gap-4">
          <section className={card}>
            <h2 className="mb-3 font-serif text-headline-md font-semibold text-on-surface">Items</h2>
            <div className="divide-y divide-border-subtle">
              {[0, 1].map((item) => (
                <div key={item} className="flex items-start justify-between gap-3 py-3 first:pt-0">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="size-14 shrink-0 rounded-xl bg-surface-container-high/70 animate-pulse motion-reduce:animate-none" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-body-md font-medium text-on-surface">
                        <InlineTokenSkeleton preset="title" widthClassName="w-[18ch]" />
                      </p>
                      <p className="text-body-sm text-on-surface-variant">
                        <InlineTokenSkeleton preset="label" widthClassName="w-[12ch]" />
                      </p>
                    </div>
                  </div>
                  <span className="font-semibold tabular-nums text-on-surface">
                    <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
                  </span>
                </div>
              ))}
            </div>
          </section>
          <section className={card}>
            <h2 className="mb-3 font-serif text-headline-md font-semibold text-on-surface">
              Delivery
            </h2>
            <div className="space-y-1.5 text-body-sm text-on-surface-variant">
              <p><InlineTokenSkeleton preset="name" /></p>
              <p><InlineTokenSkeleton preset="title" widthClassName="w-[26ch]" /></p>
              <p><InlineTokenSkeleton preset="label" widthClassName="w-[18ch]" /></p>
            </div>
          </section>
        </div>
        <div className="grid gap-4">
          <section className={card}>
            <h2 className="mb-3 font-serif text-headline-md font-semibold text-on-surface">
              Payment summary
            </h2>
            <div className="space-y-2 text-body-sm">
              {['Subtotal', 'Delivery', 'Order total'].map((row) => (
                <div key={row} className="flex items-center justify-between gap-3">
                  <span className="text-on-surface-variant">{row}</span>
                  <NumericValueSlot loading minWidthClassName="min-w-[7ch]" preset="price-sm" srLabel="" />
                </div>
              ))}
            </div>
          </section>
          <section className={card}>
            <h2 className="mb-3 font-serif text-headline-md font-semibold text-on-surface">
              Order updates
            </h2>
            <div className="flex items-center justify-between text-body-sm">
              <span className="text-on-surface-variant">Order placed</span>
              <InlineTokenSkeleton preset="date" />
            </div>
          </section>
        </div>
      </div>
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
          className="space-y-2.5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5"
          key={idx}
        >
          <p className="font-semibold text-on-surface">
            <InlineTokenSkeleton preset="name" />
          </p>
          <p className="text-body-sm text-on-surface-variant">
            <InlineTokenSkeleton preset="title" widthClassName="w-[24ch]" />
          </p>
          <p className="text-body-sm text-on-surface-variant">
            <InlineTokenSkeleton preset="label" widthClassName="w-[14ch]" />
          </p>
          <div className="flex gap-2 pt-1">
            <span className="inline-block h-9 w-16 rounded-full bg-surface-container-high/60 animate-pulse motion-reduce:animate-none" />
            <span className="inline-block h-9 w-20 rounded-full bg-surface-container-high/45 animate-pulse motion-reduce:animate-none" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 1:1 Chrome-First skeleton matching `Profile`, `Sign-in email`, and `Password` cards. */
export function ProfileSkeleton({
  label = 'Loading your profile…',
}: {
  readonly label?: string;
}) {
  return (
    <div role="status" aria-busy="true" className="grid min-w-0 gap-4">
      <p className="sr-only">{label}</p>
      <section className={card} aria-hidden="true">
        <h2 className="mb-4 font-serif text-headline-md font-semibold text-on-surface">Profile</h2>
        <div className="grid max-w-lg gap-4">
          <div className="space-y-1.5">
            <span className="block text-body-sm font-medium text-on-surface">Display name</span>
            <div className="h-11 rounded-xl border border-border-subtle bg-surface-container-low/70 animate-pulse motion-reduce:animate-none" />
          </div>
          <div className="space-y-1.5">
            <span className="block text-body-sm font-medium text-on-surface">Contact mobile</span>
            <div className="h-11 rounded-xl border border-border-subtle bg-surface-container-low/70 animate-pulse motion-reduce:animate-none" />
          </div>
          <div className="h-11 w-32 rounded-full bg-surface-container-high/70 animate-pulse motion-reduce:animate-none" />
        </div>
      </section>
      <section className={card} aria-hidden="true">
        <h2 className="mb-2 font-serif text-headline-md font-semibold text-on-surface">
          Sign-in email
        </h2>
        <p className="text-body-md text-on-surface-variant">
          <InlineTokenSkeleton preset="title" widthClassName="w-[24ch]" />
        </p>
        <div className="mt-4 h-10 w-36 rounded-full bg-surface-container-high/55 animate-pulse motion-reduce:animate-none" />
      </section>
      <section className={card} aria-hidden="true">
        <h2 className="mb-2 font-serif text-headline-md font-semibold text-on-surface">Password</h2>
        <p className="text-body-sm text-on-surface-variant">
          Changing your password signs out your other sessions.
        </p>
        <div className="mt-4 h-10 w-40 rounded-full bg-surface-container-high/55 animate-pulse motion-reduce:animate-none" />
      </section>
    </div>
  );
}

/** 1:1 Chrome-First skeleton matching `Active sessions` device rows. */
export function ProfileSessionsSkeleton({
  label = 'Loading active sessions…',
}: {
  readonly label?: string;
}) {
  return (
    <div role="status" aria-busy="true" aria-hidden="false" className="divide-y divide-border-subtle">
      <p className="sr-only">{label}</p>
      {[0, 1].map((row) => (
        <div key={row} aria-hidden="true" className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="space-y-1">
            <p className="text-body-md font-semibold text-on-surface">
              <InlineTokenSkeleton preset="title" widthClassName="w-[18ch]" />
            </p>
            <p className="text-body-sm text-on-surface-variant">
              <InlineTokenSkeleton preset="date" widthClassName="w-[16ch]" />
            </p>
          </div>
          {row > 0 && (
            <div className="h-9 w-36 rounded-full bg-surface-container-high/55 animate-pulse motion-reduce:animate-none" />
          )}
        </div>
      ))}
    </div>
  );
}
