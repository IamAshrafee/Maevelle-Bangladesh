import type { Metadata } from 'next';
import { GuideCreatorV2 } from '@/components/sizing/v2/guide-creator';

export const metadata: Metadata = {
  title: 'Create Size Guide · Maevelle',
};

export default function NewSizeGuidePage() {
  return <GuideCreatorV2 />;
}
