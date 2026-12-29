import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AccountOverviewSkeleton } from '@/features/account/account-loading';

export default function AccountRouteLoading() {
  return (
    <DelayedFallback>
      <AccountOverviewSkeleton label="Loading your account…" />
    </DelayedFallback>
  );
}
