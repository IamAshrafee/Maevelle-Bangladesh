import type { Metadata } from 'next';
import { SizingAttentionV2 } from '@/components/sizing/v2/attention-list';

export const metadata: Metadata = {
  title: 'Needs Attention · Sizing · Maevelle',
};

export default function SizingAttentionPage() {
  return <SizingAttentionV2 />;
}
