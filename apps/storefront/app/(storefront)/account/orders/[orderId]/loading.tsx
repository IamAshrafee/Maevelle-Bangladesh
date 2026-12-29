import { DelayedFallback } from '@/components/ui/delayed-loading';
import { OrderDetailSkeleton } from '@/features/account/account-loading';

export default function OrderDetailRouteLoading() {
  return (
    <DelayedFallback>
      <OrderDetailSkeleton label="Loading order details…" />
    </DelayedFallback>
  );
}
