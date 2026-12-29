import { DelayedFallback } from '@/components/ui/delayed-loading';
import { OrderListSkeleton } from '@/features/account/account-loading';

export default function OrdersRouteLoading() {
  return (
    <DelayedFallback>
      <h1 className="mb-4 hidden font-serif text-headline-lg font-semibold text-on-surface lg:block">
        My Orders
      </h1>
      <OrderListSkeleton label="Loading your orders…" />
    </DelayedFallback>
  );
}
