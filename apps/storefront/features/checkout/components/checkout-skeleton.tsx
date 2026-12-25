import { Container } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { RotateCcwIcon, ShieldCheckIcon, VerifiedIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton, NumericValueSlot, Skeleton } from '@/components/ui/skeleton';

/**
 * Chrome-First Checkout loading state mirroring the exact 2-column stepped geometry.
 * Renders real Step 1 chrome (`Your details`, `Guest checkout` / `Sign in`, field labels,
 * `Continue to delivery` button shell), real stepper labels, real `Order summary` row
 * labels (`Subtotal`, `Delivery`, `Total`), and trust strip immediately on Frame 1.
 */
export function CheckoutSkeleton() {
  return (
    <main id="main-content" tabIndex={-1} className="min-h-[60vh] bg-background outline-none">
      <Container className="space-y-5 py-5 sm:py-8 md:py-10">
        <div role="status" aria-busy="true" className="space-y-5">
          <p className="sr-only">Preparing checkout…</p>

          {/* Static page header bar */}
          <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
            <h1 className="font-serif text-[1.5rem] leading-tight font-semibold text-on-surface sm:text-[1.75rem]">
              Checkout
            </h1>
            <span className="rounded-full bg-surface-container-low px-3 py-1 text-caption font-medium text-on-surface-variant">
              Secure checkout
            </span>
          </div>

          <div className="grid min-w-0 items-start gap-5 lg:grid-cols-12 lg:gap-8">
            {/* Mobile collapsible summary bar with static label + inline total token */}
            <div className="flex min-h-14 items-center justify-between rounded-2xl border border-border-subtle bg-surface-container-low/90 px-4 py-3 lg:hidden">
              <span className="text-body-sm font-semibold text-primary">
                Show order summary (<InlineTokenSkeleton preset="count" />)
              </span>
              <span className="text-body-md font-semibold tabular-nums text-on-surface">
                <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
              </span>
            </div>

            {/* Left stepped form column — exact Step 1 chrome */}
            <div className="min-w-0 space-y-5 lg:col-span-7">
              <nav aria-label="Checkout progress" className="space-y-3">
                <div className="flex items-center justify-between text-caption sm:hidden">
                  <span className="font-semibold text-on-surface">Step 1 of 3 · Account</span>
                  <span className="tabular-nums text-on-surface-variant">33%</span>
                </div>
                <ol className="hidden grid-cols-3 gap-2 sm:grid">
                  {(['Account', 'Delivery', 'Payment'] as const).map((label, index) => (
                    <li
                      key={label}
                      className="flex items-center gap-2.5 rounded-full px-2 py-1.5 text-body-sm"
                    >
                      <span
                        aria-hidden="true"
                        className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                          index === 0
                            ? 'bg-primary text-white'
                            : 'bg-surface-container text-on-surface-variant'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <span
                        className={
                          index === 0
                            ? 'font-semibold text-on-surface'
                            : 'text-on-surface-variant'
                        }
                      >
                        {label}
                      </span>
                    </li>
                  ))}
                </ol>
                <div
                  aria-hidden="true"
                  className="h-1 w-full overflow-hidden rounded-full bg-surface-container"
                >
                  <div className="h-full w-1/3 rounded-full bg-primary" />
                </div>
              </nav>

              <div className="space-y-5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-7">
                <header className="space-y-1.5">
                  <h2 className="font-serif text-[1.625rem] leading-[1.18] font-semibold tracking-[-0.015em] text-on-surface sm:text-[1.875rem]">
                    Your details
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Checkout quickly as a guest, or sign in to use your saved addresses.
                  </p>
                </header>

                {/* Static Guest / Sign in pill switcher */}
                <div
                  aria-hidden="true"
                  className="grid grid-cols-2 rounded-full border border-border-subtle bg-surface-container-low p-1"
                >
                  <span className="flex min-h-11 items-center justify-center rounded-full bg-surface-container-lowest px-3 text-body-sm font-semibold text-on-surface shadow-2xs">
                    Guest checkout
                  </span>
                  <span className="flex min-h-11 items-center justify-center rounded-full px-3 text-body-sm font-semibold text-on-surface-variant">
                    Sign in
                  </span>
                </div>

                {/* Real Step 1 field labels + locked input shells */}
                <div aria-hidden="true" className="space-y-4">
                  <div className="space-y-1.5">
                    <span className="block text-label-md font-medium text-on-surface">
                      Full name <span className="text-primary">*</span>
                    </span>
                    <div className="flex h-12 w-full items-center rounded-xl border border-border-subtle bg-surface-container-lowest px-3.5 text-body-sm text-on-surface-variant/60">
                      <InlineTokenSkeleton preset="name" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="block text-label-md font-medium text-on-surface">
                      Mobile number <span className="text-primary">*</span>
                    </span>
                    <div className="flex h-12 w-full items-center rounded-xl border border-border-subtle bg-surface-container-lowest px-3.5 text-body-sm text-on-surface-variant/60">
                      <InlineTokenSkeleton preset="sku" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="block text-label-md font-medium text-on-surface">
                      Email address{' '}
                      <span className="text-caption font-normal text-on-surface-variant">
                        (optional)
                      </span>
                    </span>
                    <div className="flex h-12 w-full items-center rounded-xl border border-border-subtle bg-surface-container-lowest px-3.5 text-body-sm text-on-surface-variant/60">
                      <InlineTokenSkeleton preset="title" widthClassName="w-[18ch]" />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end border-t border-border-subtle pt-4">
                  <Button
                    type="button"
                    disabled
                    aria-busy="true"
                    size="lg"
                    className="min-h-12 w-full rounded-full px-8 sm:w-auto"
                  >
                    Continue to delivery
                  </Button>
                </div>
              </div>
            </div>

            {/* Right sticky Order Summary column — Chrome-First static labels */}
            <aside
              aria-label="Order summary"
              className="hidden min-w-0 space-y-4 lg:col-span-5 lg:block"
            >
              <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-low/80 p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-2">
                    <h2 className="font-serif text-headline-md font-semibold text-on-surface">
                      Order summary
                    </h2>
                    <span className="text-caption tabular-nums text-on-surface-variant">
                      (<InlineTokenSkeleton preset="count" />)
                    </span>
                  </div>
                  <span className="text-caption font-semibold text-primary/40">Edit bag</span>
                </div>
                <div
                  aria-hidden="true"
                  className="flex items-start gap-3 border-t border-border-subtle pt-4"
                >
                  <Skeleton className="aspect-[3/4] w-14 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-body-sm font-semibold leading-snug text-on-surface">
                      <InlineTokenSkeleton preset="title" widthClassName="w-[78%]" />
                    </p>
                    <p className="text-caption text-on-surface-variant">
                      <InlineTokenSkeleton preset="label" widthClassName="w-[9ch]" />
                    </p>
                    <p className="text-caption tabular-nums text-on-surface-variant">
                      Qty <InlineTokenSkeleton preset="count" />
                    </p>
                  </div>
                  <span className="shrink-0 text-body-sm tabular-nums">
                    <NumericValueSlot
                      loading
                      minWidthClassName="min-w-[8ch]"
                      preset="price-sm"
                      srLabel=""
                    />
                  </span>
                </div>
                <dl className="space-y-2.5 border-t border-border-subtle pt-4 text-body-sm tabular-nums">
                  <div className="flex justify-between gap-3 text-on-surface-variant">
                    <dt>Subtotal</dt>
                    <dd className="font-medium text-on-surface">
                      <NumericValueSlot
                        loading
                        minWidthClassName="min-w-[8ch]"
                        preset="price"
                        srLabel=""
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 text-on-surface-variant">
                    <dt>Delivery</dt>
                    <dd className="font-medium text-on-surface">
                      <NumericValueSlot
                        loading
                        minWidthClassName="min-w-[8ch]"
                        preset="price-sm"
                        srLabel=""
                      />
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3 text-on-surface">
                    <dt className="font-semibold">Total</dt>
                    <dd className="text-price-lg font-semibold">
                      <NumericValueSlot
                        loading
                        minWidthClassName="min-w-[8ch]"
                        preset="price"
                        srLabel=""
                      />
                    </dd>
                  </div>
                </dl>
              </div>

              <ul
                aria-label="Shopping assurances"
                className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 px-2 text-caption text-on-surface-variant"
              >
                <li className="inline-flex items-center gap-1.5">
                  <ShieldCheckIcon aria-hidden="true" size={14} className="text-primary" />
                  <span>Secure payments</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <RotateCcwIcon aria-hidden="true" size={13} className="text-primary" />
                  <span>7-day exchange</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <VerifiedIcon aria-hidden="true" size={14} className="text-primary" />
                  <span>Quality checked</span>
                </li>
              </ul>
            </aside>
          </div>
        </div>
      </Container>
    </main>
  );
}
