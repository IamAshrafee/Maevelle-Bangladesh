import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';

export default function ProductLoading() {
  return (
    <main aria-busy="true" className="w-full bg-background">
      <p role="status" className="sr-only">
        Loading product details…
      </p>
      <Container className="pt-3 pb-10 lg:pt-6">
        <div className="mb-3 flex gap-2 lg:mb-6" aria-hidden="true">
          <Skeleton variant="text" className="h-4 w-20 animate-none" />
          <Skeleton variant="text" className="h-4 w-32 animate-none" />
        </div>
        <div
          className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-x-10 xl:gap-x-14"
          aria-hidden="true"
        >
          <div className="lg:col-span-7">
            <Skeleton className="aspect-square w-full animate-none rounded-none lg:rounded-2xl" />
          </div>
          <div className="space-y-5 lg:col-span-5">
            <Skeleton variant="text" className="h-6 w-28 animate-none rounded-full" />
            <Skeleton variant="text" className="h-9 w-4/5 animate-none" />
            <Skeleton variant="text" className="h-7 w-32 animate-none" />
            <div className="flex flex-wrap gap-2 pt-2">
              {[0, 1, 2, 3].map((item) => (
                <Skeleton
                  key={item}
                  variant="button"
                  className="h-11 w-16 animate-none rounded-xl"
                />
              ))}
            </div>
            <div className="flex items-center gap-3 pt-1">
              <Skeleton variant="button" className="h-12 w-32 animate-none rounded-xl" />
              <Skeleton variant="button" className="h-12 flex-1 animate-none rounded-full" />
            </div>
            <Skeleton variant="button" className="h-12 w-full animate-none rounded-xl" />
            <Skeleton className="h-20 w-full animate-none rounded-2xl" />
          </div>
        </div>
      </Container>
    </main>
  );
}
