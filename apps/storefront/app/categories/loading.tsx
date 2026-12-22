import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';

export default function CategoriesLoading() {
  return (
    <main aria-busy="true">
      <p role="status" className="sr-only">
        Loading categories…
      </p>
      <Container className="space-y-6 pt-5 pb-12 md:space-y-8 md:pt-8">
        <Skeleton variant="text" className="h-9 w-48 animate-none md:h-11" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-32 w-full animate-none rounded-2xl" />
          ))}
        </div>
      </Container>
    </main>
  );
}
