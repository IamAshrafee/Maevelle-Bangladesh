import type { Metadata } from 'next';
import { HomepagePage } from '@/components/merchandising/homepage-page';

export const metadata: Metadata = {
  title: 'Homepage Sections',
  robots: { index: false, follow: false },
};

export default function Page() {
  return <HomepagePage />;
}
