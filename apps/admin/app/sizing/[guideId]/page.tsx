import type { Metadata } from 'next';
import { GuideEditorV2 } from '@/components/sizing/v2/guide-editor';

export const metadata: Metadata = {
  title: 'Edit Size Guide · Maevelle',
};

export default function SizeGuideDetailV2Page() {
  return <GuideEditorV2 />;
}
