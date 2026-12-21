export function WishlistLoading({ inDrawer, label }: { inDrawer: boolean; label: string }) {
  return (
    <div
      aria-busy="true"
      aria-label={label}
      className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8"
      role="status"
    >
      {!inDrawer && (
        <h1 className="mb-4 font-headline-lg text-3xl font-semibold text-primary">Your Wishlist</h1>
      )}
      <p className="mb-4 text-sm text-on-surface-variant">{label}…</p>
      <div
        aria-hidden="true"
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
      >
        <div className="space-y-3">
          {[0, 1].map((item) => (
            <div
              className="flex h-40 gap-3 rounded-xl border border-border bg-surface-container-lowest p-3"
              key={item}
            >
              <div className="w-24 shrink-0 animate-pulse rounded-lg bg-surface-container-high motion-reduce:animate-none" />
              <div className="flex flex-1 flex-col justify-center gap-3">
                <div className="h-4 w-2/3 animate-pulse rounded bg-surface-container-high motion-reduce:animate-none" />
                <div className="h-4 w-1/3 animate-pulse rounded bg-surface-container-high motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
        {!inDrawer && (
          <div className="hidden h-48 animate-pulse rounded-xl bg-surface-container-high motion-reduce:animate-none lg:block" />
        )}
      </div>
    </div>
  );
}
