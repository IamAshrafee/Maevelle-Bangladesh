import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AddressListSkeleton } from '@/features/account/account-loading';

export default function AddressesRouteLoading() {
  return (
    <DelayedFallback>
      <h1 className="mb-5 font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
        Saved Addresses
      </h1>
      <AddressListSkeleton label="Loading addresses…" />
    </DelayedFallback>
  );
}
