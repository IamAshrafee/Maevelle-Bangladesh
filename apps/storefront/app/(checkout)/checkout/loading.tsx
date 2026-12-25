import { DelayedFallback } from '@/components/ui/delayed-loading';
import { CheckoutSkeleton } from '@/features/checkout/components/checkout-skeleton';

export default function CheckoutRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[60vh]">
      <CheckoutSkeleton />
    </DelayedFallback>
  );
}
