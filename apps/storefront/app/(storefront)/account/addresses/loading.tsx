import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AccountLayout } from '@/features/account/account-layout';
import { AddressListSkeleton } from '@/features/account/account-loading';

export default function AddressesRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[65svh]">
      <AccountLayout section="addresses" mobileTitle="Saved Addresses">
        <h1 className="mb-5 font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
          Saved Addresses
        </h1>
        <AddressListSkeleton label="Loading addresses…" />
      </AccountLayout>
    </DelayedFallback>
  );
}
