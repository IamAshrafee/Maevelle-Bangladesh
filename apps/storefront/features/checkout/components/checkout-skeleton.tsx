import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Route- and hydration-level Checkout skeleton mirroring the exact 2-column
 * stepped geometry (header bar, mobile summary bar, stepper, form card,
 * sticky summary card) so first paint and session restoration stay CLS-free.
 */
export function CheckoutSkeleton() {
  return (
    <main id="main-content" tabIndex={-1} className="min-h-[60vh] bg-background outline-none">
      <Container className="space-y-5 py-5 sm:py-8 md:py-10">
        <div role="status" aria-busy="true" className="space-y-5">
          <p className="sr-only">Preparing checkout…</p>

          {/* Page header bar */}
          <div
            aria-hidden="true"
            className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3"
          >
            <Skeleton variant="text" className="h-7 w-28" />
            <Skeleton variant="button" className="h-6 w-24 rounded-full" />
          </div>

          <div aria-hidden="true" className="grid min-w-0 items-start gap-5 lg:grid-cols-12 lg:gap-8">
            {/* Mobile collapsible summary bar */}
            <div className="flex min-h-14 items-center justify-between rounded-2xl border border-border-subtle bg-surface-container-low/90 px-4 py-3 lg:hidden">
              <Skeleton variant="text" className="h-4 w-40" />
              <Skeleton variant="text" className="h-5 w-16" />
            </div>

            {/* Left stepped form column */}
            <div className="min-w-0 space-y-5 lg:col-span-7">
              <div className="space-y-3">
                <div className="flex items-center justify-between sm:hidden">
                  <Skeleton variant="text" className="h-4 w-32" />
                  <Skeleton variant="text" className="h-4 w-8" />
                </div>
                <div className="hidden grid-cols-3 gap-2 sm:grid">
                  {[0, 1, 2].map((step) => (
                    <div key={step} className="flex items-center gap-2.5 px-2 py-1.5">
                      <Skeleton variant="circular" className="size-6 shrink-0" />
                      <Skeleton variant="text" className="h-4 w-16" />
                    </div>
                  ))}
                </div>
                <Skeleton className="h-1 w-full rounded-full" />
              </div>

              <div className="space-y-5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-7">
                <div className="space-y-2">
                  <Skeleton variant="text" className="h-8 w-44" />
                  <Skeleton variant="text" className="h-4 w-72 max-w-full" />
                </div>
                <Skeleton className="h-12 w-full rounded-full" />
                <div className="space-y-4">
                  {[0, 1, 2].map((field) => (
                    <div key={field} className="space-y-2">
                      <Skeleton variant="text" className="h-4 w-24" />
                      <Skeleton className="h-12 w-full rounded-xl" />
                    </div>
                  ))}
                </div>
                <div className="flex justify-end border-t border-border-subtle pt-4">
                  <Skeleton variant="button" className="h-12 w-full rounded-full sm:w-48" />
                </div>
              </div>
            </div>

            {/* Right sticky Order Summary column */}
            <aside className="hidden min-w-0 space-y-4 lg:col-span-5 lg:block">
              <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-low/80 p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <Skeleton variant="text" className="h-6 w-36" />
                  <Skeleton variant="text" className="h-4 w-14" />
                </div>
                <div className="flex items-start gap-3 border-t border-border-subtle pt-4">
                  <Skeleton className="aspect-[3/4] w-14 shrink-0 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <Skeleton variant="text" className="h-4 w-4/5" />
                    <Skeleton variant="text" className="h-3.5 w-1/3" />
                  </div>
                  <Skeleton variant="text" className="h-4 w-12 shrink-0" />
                </div>
                <div className="space-y-2.5 border-t border-border-subtle pt-4">
                  <div className="flex justify-between gap-3">
                    <Skeleton variant="text" className="h-4 w-16" />
                    <Skeleton variant="text" className="h-4 w-14" />
                  </div>
                  <div className="flex justify-between gap-3">
                    <Skeleton variant="text" className="h-4 w-16" />
                    <Skeleton variant="text" className="h-4 w-14" />
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3">
                    <Skeleton variant="text" className="h-5 w-14" />
                    <Skeleton variant="text" className="h-6 w-20" />
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </Container>
    </main>
  );
}
