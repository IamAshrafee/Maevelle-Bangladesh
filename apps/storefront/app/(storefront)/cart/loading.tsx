import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';
import { CartLoading } from '@/features/cart/components/cart-loading';

export default function CartRouteLoading() {
  return (
    <main className="min-h-[60vh] bg-surface">
      <Container className="py-6 sm:py-8 md:py-10">
        <div className="mb-7 space-y-2 border-b border-border-subtle pb-5">
          <Skeleton variant="text" className="h-9 w-56" />
          <Skeleton variant="text" className="h-4 w-24" />
        </div>
        <CartLoading />
      </Container>
    </main>
  );
}
