import { CartLoading } from '@/features/cart/components/cart-loading';

export default function CartRouteLoading() {
  return (
    <main className="mx-auto min-h-[60vh] max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 border-b border-border-subtle pb-4">
        <div className="h-9 w-52 rounded bg-surface-container-high" aria-hidden="true" />
      </div>
      <CartLoading />
    </main>
  );
}
