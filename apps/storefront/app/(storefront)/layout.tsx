import type { ReactNode } from 'react';
import { StorefrontBottomControls } from '@/components/layout/storefront-bottom-controls';
import { StorefrontFooter } from '@/components/layout/storefront-footer';
import { StorefrontHeader } from '@/components/layout/storefront-header';

export default function StorefrontLayout({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <StorefrontHeader />
      <div id="main-content" className="w-full min-w-0 flex-1" tabIndex={-1}>
        {children}
      </div>
      <StorefrontFooter />
      <StorefrontBottomControls />
    </>
  );
}
