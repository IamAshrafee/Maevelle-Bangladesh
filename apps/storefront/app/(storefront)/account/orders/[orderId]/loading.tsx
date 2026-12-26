import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AccountLayout } from '@/features/account/account-layout';
import { OrderDetailSkeleton } from '@/features/account/account-loading';
import { ordersPath } from '@/features/account/account-routes';

export default function OrderDetailRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[65svh]">
      <AccountLayout
        section="orders"
        mobileTitle="Order details"
        mobileBackHref={ordersPath}
        mobileBackLabel="My Orders"
      >
        <OrderDetailSkeleton label="Loading order details…" />
      </AccountLayout>
    </DelayedFallback>
  );
}
