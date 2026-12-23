import { Skeleton } from '@/components/ui/skeleton';

export function CartLoading() {
  return (
    <div role="status" aria-busy="true">
      <p className="sr-only">Loading your bag…</p>
      <div aria-hidden="true" className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="divide-y divide-border-subtle rounded-3xl border border-border-subtle bg-surface-container-lowest px-4 sm:px-6 lg:col-span-8">
          <div className="flex items-center justify-between py-4">
            <Skeleton variant="text" className="h-6 w-28" />
            <Skeleton variant="button" className="h-8 w-20 rounded-full" />
          </div>
          {[0, 1].map((item) => (
            <div key={item} className="flex gap-4 py-5">
              <Skeleton className="aspect-[3/4] w-20 shrink-0 rounded-xl sm:w-24" />
              <div className="flex flex-1 flex-col justify-center gap-2.5">
                <Skeleton variant="text" className="h-5 w-2/3" />
                <Skeleton variant="text" className="h-4 w-1/3" />
                <Skeleton variant="button" className="mt-1 h-10 w-32 rounded-full" />
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-4 rounded-3xl bg-surface-container-low/80 p-5 sm:p-6 lg:col-span-4">
          <Skeleton variant="text" className="h-6 w-40" />
          <div className="space-y-2.5">
            <Skeleton variant="text" className="h-4 w-full" />
            <Skeleton variant="text" className="h-5 w-full" />
          </div>
          <Skeleton variant="button" className="h-12 w-full rounded-full" />
        </div>
      </div>
    </div>
  );
}
