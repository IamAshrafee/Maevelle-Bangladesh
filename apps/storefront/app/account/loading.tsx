import { AccountLoading } from '@/features/account/account-loading';

export default function AccountRouteLoading() {
  return (
    <main className="mx-auto min-h-[65vh] max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6 h-9 w-44 rounded bg-surface-container-high" aria-hidden="true" />
      <AccountLoading label="Loading your account…" />
    </main>
  );
}
