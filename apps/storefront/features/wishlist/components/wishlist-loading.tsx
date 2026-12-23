import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';

export function WishlistLoading({ inDrawer, label }: { inDrawer: boolean; label: string }) {
  if (inDrawer) {
    return (
      <div
        aria-busy="true"
        aria-label={label}
        className="space-y-3 px-4 py-4 sm:px-6"
        role="status"
      >
        <p className="sr-only">{label}…</p>
        {[0, 1, 2].map((item) => (
          <div
            aria-hidden="true"
            className="flex gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-2.5"
            key={item}
          >
            <Skeleton className="aspect-[3/4] w-20 shrink-0 rounded-xl" />
            <div className="flex flex-1 flex-col justify-center gap-2">
              <Skeleton variant="button" className="h-4 w-16 rounded-full" />
              <Skeleton variant="text" className="h-4 w-3/4" />
              <Skeleton variant="text" className="h-4 w-1/4" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <Container aria-busy="true" aria-label={label} className="py-8 md:py-10" role="status">
      <div className="mb-7 space-y-2 border-b border-border-subtle pb-6">
        <Skeleton variant="text" className="h-3.5 w-28" />
        <h1 className="font-serif text-[1.75rem] font-semibold text-on-surface md:text-[2.25rem]">
          Your Wishlist
        </h1>
        <p className="text-body-sm text-on-surface-variant">{label}…</p>
      </div>

      <div aria-hidden="true" className="grid items-start gap-8 lg:grid-cols-12">
        <div className="space-y-3.5 lg:col-span-8">
          {[0, 1].map((item) => (
            <div
              className="flex gap-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-3 sm:p-4"
              key={item}
            >
              <Skeleton className="aspect-[3/4] w-24 shrink-0 rounded-xl sm:w-28" />
              <div className="flex flex-1 flex-col justify-center gap-3">
                <Skeleton variant="button" className="h-5 w-20 rounded-full" />
                <Skeleton variant="text" className="h-5 w-2/3" />
                <Skeleton variant="text" className="h-4 w-1/3" />
              </div>
            </div>
          ))}
        </div>
        <div className="hidden h-56 animate-pulse rounded-3xl bg-surface-container-low motion-reduce:animate-none lg:col-span-4 lg:block" />
      </div>
    </Container>
  );
}
