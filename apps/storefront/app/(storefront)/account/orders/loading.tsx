import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AccountLayout } from '@/features/account/account-layout';
import { OrderListSkeleton } from '@/features/account/account-loading';

export default function OrdersRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[65svh]">
      <AccountLayout section="orders" mobileTitle="My Orders">
        <h1 className="mb-5 font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
          My Orders
        </h1>
        <OrderListSkeleton label="Loading your orders…" />
      </AccountLayout>
    </DelayedFallback>
  );
}
