export function CartLoading() {
  return (
    <div role="status" aria-busy="true">
      <p className="mb-4 text-sm text-on-surface-variant">Loading your bag…</p>
      <div
        aria-hidden="true"
        className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      >
        <div className="space-y-3">
          {[0, 1].map((item) => (
            <div key={item} className="flex h-36 gap-4 rounded-2xl border border-border-subtle p-4">
              <div className="w-20 shrink-0 animate-pulse rounded-lg bg-surface-container-high motion-reduce:animate-none" />
              <div className="flex flex-1 flex-col justify-center gap-3">
                <div className="h-4 w-2/3 animate-pulse rounded bg-surface-container-high motion-reduce:animate-none" />
                <div className="h-4 w-1/3 animate-pulse rounded bg-surface-container-high motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
        <div className="h-48 animate-pulse rounded-2xl border border-border-subtle bg-surface-container-low motion-reduce:animate-none" />
      </div>
    </div>
  );
}
