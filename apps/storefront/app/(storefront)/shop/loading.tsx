import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';
import { ProductGridSkeleton } from '@/features/catalog/components/product-grid';

export default function ShopLoading() {
  return (
    <main>
      <Container className="space-y-2.5 pt-3 pb-12 sm:space-y-3.5 md:space-y-5 md:pt-6">
        <div className="flex flex-col items-center space-y-1.5" aria-hidden="true">
          <Skeleton variant="text" className="h-8 w-36 rounded-lg sm:h-9 sm:w-44" />
          <Skeleton variant="text" className="h-3.5 w-20" />
        </div>
        <div
          aria-hidden="true"
          className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4"
        >
          <div className="-mx-gutter flex min-w-0 flex-1 items-center gap-2 overflow-hidden px-gutter py-1 md:mx-0 md:px-0">
            {[16, 28, 24, 28, 24].map((width, index) => (
              <Skeleton
                key={index}
                variant="button"
                className={`h-9 shrink-0 rounded-full ${
                  width === 16 ? 'w-16' : width === 24 ? 'w-24' : 'w-28'
                }`}
              />
            ))}
          </div>
          <span className="hidden h-5 w-px shrink-0 bg-border-subtle lg:block" />
          <div className="flex w-full items-center justify-between gap-2 lg:w-auto lg:shrink-0 lg:justify-end">
            <Skeleton variant="button" className="h-10 w-24 rounded-full" />
            <Skeleton variant="button" className="h-10 w-36 rounded-full" />
          </div>
        </div>
        <ProductGridSkeleton />
      </Container>
    </main>
  );
}
