import type { Metadata } from 'next';
import { GuidesLibraryV2 } from '@/components/sizing/v2/guides-library';

export const metadata: Metadata = {
  title: 'Size Guides · Maevelle',
};

export default function SizingPage() {
  return <GuidesLibraryV2 />;
}
