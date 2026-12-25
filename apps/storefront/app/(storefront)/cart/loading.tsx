import { Container } from '@/components/layout/container';
import { DelayedFallback } from '@/components/ui/delayed-loading';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { CartLoading } from '@/features/cart/components/cart-loading';

export default function CartRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[60vh]">
      <main className="min-h-[60vh] bg-surface">
        <Container className="py-5 sm:py-8 md:py-10">
          <header className="mb-5 border-b border-border-subtle pb-4 sm:mb-7 sm:pb-5">
            <div className="space-y-1">
              <h1 className="font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.25rem]">
                Your shopping bag
              </h1>
              <p className="text-body-sm tabular-nums text-on-surface-variant">
                <InlineTokenSkeleton preset="count-phrase" srLabel="Loading item count" /> in bag
              </p>
            </div>
          </header>
          <CartLoading />
        </Container>
      </main>
    </DelayedFallback>
  );
}
