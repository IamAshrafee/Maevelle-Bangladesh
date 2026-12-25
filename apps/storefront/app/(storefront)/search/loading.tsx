import { Container } from '@/components/layout/container';
import { DelayedFallback } from '@/components/ui/delayed-loading';
import { FilterIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ProductGridSkeleton } from '@/features/catalog/components/product-grid';

export default function SearchLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[60vh]">
      <main>
        <Container className="space-y-4 pt-4 pb-14 sm:space-y-5 md:pt-7 md:space-y-6">
          <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-label-sm text-on-surface-variant">
                <span className="font-semibold tracking-[0.14em] text-primary/85 uppercase">
                  Search results
                </span>
                <span aria-hidden="true" className="text-border-strong">
                  ·
                </span>
                <span className="font-medium tabular-nums">
                  <InlineTokenSkeleton preset="count-phrase" />
                </span>
              </div>
              <h1 className="font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.125rem] md:text-[2.375rem]">
                <InlineTokenSkeleton preset="title" widthClassName="w-[14ch]" srLabel="Loading search results" />
              </h1>
            </div>
            <div className="flex w-full items-center gap-2 md:max-w-md lg:max-w-lg" aria-hidden="true">
              <Skeleton variant="button" className="h-12 flex-1 rounded-full" />
              <span className="inline-flex h-12 w-24 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-label-md font-semibold text-on-surface-variant">
                Search
              </span>
            </div>
          </header>

          <div aria-hidden="true" className="flex items-center justify-between gap-3 py-1">
            <span className="hidden text-label-md font-medium tabular-nums text-on-surface-variant sm:block">
              <InlineTokenSkeleton preset="count-phrase" />
            </span>
            <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
              <span className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-low px-3.5 text-label-md font-semibold text-on-surface-variant sm:px-4">
                <FilterIcon size={15} className="text-primary/60" />
                <span>Filter</span>
              </span>
              <span className="inline-flex min-h-10 min-w-[8.5rem] shrink-0 items-center justify-center rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface-variant">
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
