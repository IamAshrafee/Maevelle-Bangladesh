import { DelayedFallback } from '@/components/ui/delayed-loading';
import { ProfileSkeleton } from '@/features/account/account-loading';

export default function ProfileRouteLoading() {
  return (
    <DelayedFallback>
      <h1 className="mb-6 hidden font-serif text-headline-lg font-semibold text-on-surface lg:block">
        Profile &amp; Security
      </h1>
      <ProfileSkeleton label="Loading your profile…" />
    </DelayedFallback>
  );
}
