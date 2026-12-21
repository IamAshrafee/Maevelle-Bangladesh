export function AccountLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true">
      <p className="mb-4 text-sm text-on-surface-variant">{label}</p>
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
        {[0, 1].map((item) => (
          <div
            key={item}
            className="h-36 animate-pulse rounded-2xl border border-border bg-surface-container-low motion-reduce:animate-none"
          />
        ))}
      </div>
    </div>
  );
}
