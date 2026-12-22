import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';

export default function ProductLoading() {
  return (
    <main aria-busy="true">
      <p role="status" className="sr-only">
        Loading product details…
      </p>
      <Container className="py-5 md:py-8">
        <div className="mb-4 flex gap-2" aria-hidden="true">
          <Skeleton variant="text" className="h-4 w-20 animate-none" />
          <Skeleton variant="text" className="h-4 w-28 animate-none" />
        </div>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12" aria-hidden="true">
          <Skeleton className="aspect-[3/4] w-full animate-none rounded-2xl" />
          <div className="space-y-5">
            <Skeleton variant="text" className="h-4 w-24 animate-none" />
            <Skeleton variant="text" className="h-9 w-4/5 animate-none" />
            <Skeleton variant="text" className="h-7 w-32 animate-none" />
            <div className="flex gap-2 pt-2">
              {[0, 1, 2, 3].map((item) => (
                <Skeleton key={item} variant="button" className="h-11 w-14 animate-none rounded-xl" />
              ))}
            </div>
            <Skeleton variant="button" className="h-12 w-full animate-none rounded-full" />
            <Skeleton variant="button" className="h-12 w-full animate-none rounded-full" />
            <div className="space-y-2 pt-4">
              <Skeleton variant="text" className="h-4 w-full animate-none" />
              <Skeleton variant="text" className="h-4 w-5/6 animate-none" />
              <Skeleton variant="text" className="h-4 w-2/3 animate-none" />
            </div>
          </div>
        </div>
      </Container>
    </main>
  );
}
