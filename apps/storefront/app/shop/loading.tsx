import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';
import { ListingLoading } from '@/features/catalog/components/listing-layout';

export default function ShopLoading() {
  return (
    <main>
      <Container className="space-y-6 pt-5 pb-12 md:space-y-8 md:pt-8">
        <Skeleton variant="text" className="h-9 w-40 animate-none md:h-11" />
        <div className="flex flex-wrap gap-2" aria-hidden="true">
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} variant="button" className="h-12 w-28 animate-none rounded-xl" />
          ))}
        </div>
        <ListingLoading />
      </Container>
    </main>
  );
}
