import type { Metadata } from 'next';
import { RankingPage } from '@/components/merchandising/ranking-page';

export const metadata: Metadata = {
  title: 'Category Featured Order',
  robots: { index: false, follow: false },
};

export default function Page() {
  return <RankingPage scope="category" />;
}
