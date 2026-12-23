import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';
import { ListingLoading } from '@/features/catalog/components/listing-layout';

export default function SearchLoading() {
  return (
    <main>
      <Container className="space-y-4 pt-4 pb-14 sm:space-y-5 md:pt-7 md:space-y-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <div className="space-y-2">
            <Skeleton variant="text" className="h-3.5 w-36" />
            <Skeleton variant="text" className="h-9 w-48 rounded-lg sm:h-10 sm:w-64" />
          </div>
          <div className="flex w-full items-center gap-2 md:max-w-md lg:max-w-lg" aria-hidden="true">
            <Skeleton variant="button" className="h-12 flex-1 rounded-full" />
            <Skeleton variant="button" className="h-12 w-24 shrink-0 rounded-full" />
          </div>
        </div>
        <ListingLoading />
      </Container>
    </main>
  );
}
