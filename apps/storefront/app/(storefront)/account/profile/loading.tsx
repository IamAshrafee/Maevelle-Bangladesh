import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AccountLayout } from '@/features/account/account-layout';
import { ProfileSkeleton } from '@/features/account/account-loading';

export default function ProfileRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[65svh]">
      <AccountLayout section="profile" mobileTitle="Profile & Security">
        <h1 className="mb-5 font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
          Profile &amp; Security
        </h1>
        <ProfileSkeleton label="Loading your profile…" />
      </AccountLayout>
    </DelayedFallback>
  );
}
