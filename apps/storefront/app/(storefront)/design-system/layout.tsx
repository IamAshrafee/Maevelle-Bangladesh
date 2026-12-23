import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';

const { index, follow } = storefrontSeoPolicy.DESIGN_SYSTEM;

export const metadata: Metadata = {
  robots: { index, follow },
};

export default function DesignSystemLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
