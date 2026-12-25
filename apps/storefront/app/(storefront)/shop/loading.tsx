import { Container } from '@/components/layout/container';
import { DelayedFallback } from '@/components/ui/delayed-loading';
import { FilterIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ProductGridSkeleton } from '@/features/catalog/components/product-grid';

export default function ShopLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[60vh]">
      <main>
        <Container className="space-y-2.5 pt-3 pb-12 sm:space-y-3.5 md:space-y-5 md:pt-6">
          <header className="flex flex-col items-center space-y-1 text-center md:space-y-1.5">
            <h1 className="font-serif text-[1.625rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2rem] md:text-[2.25rem]">
              <InlineTokenSkeleton preset="label" widthClassName="w-[10ch]" srLabel="Loading catalog" />
            </h1>
            <p className="text-caption font-medium tabular-nums text-on-surface-variant">
              <InlineTokenSkeleton preset="count-phrase" />
            </p>
          </header>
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
              <span className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-low px-3.5 text-label-md font-semibold text-on-surface-variant sm:gap-2 sm:px-4 pointer-coarse:min-h-11">
                <FilterIcon aria-hidden="true" className="text-primary/60" size={15} />
                <span>Filter</span>
              </span>
              <span className="inline-flex min-h-10 min-w-[8.5rem] shrink-0 items-center justify-center rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface-variant pointer-coarse:min-h-11">
                Sort
              </span>
            </div>
          </div>
          <ProductGridSkeleton />
        </Container>
      </main>
    </DelayedFallback>
  );
}
