import type { Metadata } from 'next';
import { CollectionPage } from '@/components/merchandising/collection-page';

export const metadata: Metadata = {
  title: 'Collection Draft',
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ collectionId: string }> }) {
  const { collectionId } = await params;
  return <CollectionPage collectionId={collectionId} />;
}
