import { Container } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';
import { DirectoryHubGridSkeleton } from '@/features/catalog/components/directory-hub-card';

export default function CategoriesLoading() {
  return (
    <main>
      <Container className="space-y-6 pt-3 pb-12 sm:space-y-7 md:pt-6">
        <div className="flex flex-col items-center space-y-2" aria-hidden="true">
          <Skeleton variant="text" className="h-3.5 w-20" />
          <Skeleton variant="text" className="h-8 w-40 rounded-lg sm:h-9 sm:w-48" />
          <Skeleton variant="text" className="h-4 w-72 max-w-full" />
        </div>
        <DirectoryHubGridSkeleton />
      </Container>
    </main>
  );
}
