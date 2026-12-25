import { DelayedFallback } from '@/components/ui/delayed-loading';
import { AccountLoading } from '@/features/account/account-loading';

export default function AccountRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[65vh]">
      <main className="mx-auto min-h-[65vh] max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-serif text-4xl font-semibold text-on-surface sm:text-5xl">
            Your account
          </h1>
        </header>
        <AccountLoading label="Loading your account…" />
      </main>
    </DelayedFallback>
  );
}
