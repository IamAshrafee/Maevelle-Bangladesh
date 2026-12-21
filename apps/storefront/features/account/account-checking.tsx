import { AccountLayout, type AccountSection } from './account-layout';

/** Keep the public account frame stable without rendering unverified private data. */
export function AccountChecking({ section, title }: { section: AccountSection; title: string }) {
  return (
    <AccountLayout section={section}>
      <div aria-busy="true" role="status">
        <h1 className="mb-5 font-serif text-4xl font-semibold">{title}</h1>
        <p className="mb-4 text-sm text-on-surface-variant">Checking your session…</p>
        <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((item) => (
            <div
              className="h-36 animate-pulse rounded-2xl border border-border bg-surface-container-low motion-reduce:animate-none"
              key={item}
            />
          ))}
        </div>
      </div>
    </AccountLayout>
  );
}
