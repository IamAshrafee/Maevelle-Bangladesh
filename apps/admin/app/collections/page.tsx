import type { Metadata } from 'next';
import { CollectionsPage } from '@/components/merchandising/collections-page';

export const metadata: Metadata = { title: 'Collections', robots: { index: false, follow: false } };

export default function Page() {
  return <CollectionsPage />;
}
