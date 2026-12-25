import { Container } from '@/components/layout/container';
import { DelayedFallback } from '@/components/ui/delayed-loading';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { DirectoryHubGridSkeleton } from '@/features/catalog/components/directory-hub-card';

export default function CollectionsLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-[60vh]">
      <main>
        <Container className="space-y-6 pt-3 pb-12 sm:space-y-7 md:pt-6">
          <header className="flex flex-col items-center space-y-1 text-center md:space-y-1.5">
            <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
              Curated edits
            </p>
            <h1 className="font-serif text-[1.625rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2rem] md:text-[2.25rem]">
              Collections
            </h1>
            <p className="max-w-xl text-body-sm leading-relaxed text-on-surface-variant sm:text-body-md">
              <InlineTokenSkeleton preset="title" widthClassName="w-[26ch]" />
            </p>
          </header>
          <DirectoryHubGridSkeleton />
        </Container>
      </main>
    </DelayedFallback>
  );
}
