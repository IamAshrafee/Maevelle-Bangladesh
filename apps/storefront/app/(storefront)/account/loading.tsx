import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AccountLayout } from '@/features/account/account-layout';
import { AccountOverviewSkeleton } from '@/features/account/account-loading';

export default function AccountRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[65svh]">
      <AccountLayout section="overview">
        <AccountOverviewSkeleton label="Loading your account…" />
      </AccountLayout>
    </DelayedFallback>
  );
}
