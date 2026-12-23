'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import type { PublicAnnouncementDto, StorefrontCategoryDto } from '@maevelle/contracts';
import { AnnouncementBar } from '@/components/layout/announcement-bar';
import { DesktopNavbar } from '@/components/layout/desktop-navbar';
import { MobileNavbar } from '@/components/layout/mobile-navbar';
import {
  dismissStorefrontToast,
  registerBagDrawerOpener,
} from '@/components/ui/storefront-toast';

const loadCartDrawer = () => import('@/components/commerce/cart-drawer');
const CartDrawer = dynamic(() =>
  import('@/components/commerce/cart-drawer').then((module) => module.CartDrawer),
);

export type HeaderClientShellProps = {
  announcements: readonly PublicAnnouncementDto[];
  categories?: readonly StorefrontCategoryDto[] | undefined;
  storeName?: string | undefined;
  organizationId?: string | undefined;
};

export function HeaderClientShell({
  announcements,
  categories,
  organizationId,
  storeName = 'Maevelle',
}: HeaderClientShellProps) {
  const [bagOpen, setBagOpen] = useState<boolean | null>(null);
  const openBag = useCallback(() => {
    dismissStorefrontToast();
    setBagOpen(true);
  }, []);
  const prepareBag = () => {
    void loadCartDrawer().catch(() => undefined);
  };
  useEffect(() => {
    registerBagDrawerOpener(openBag);
    return () => registerBagDrawerOpener(null);
  }, [openBag]);
  return (
    <>
      {announcements.length > 0 && <AnnouncementBar messages={announcements} recheckOnReturn />}
      <div className="lg:hidden">
        <MobileNavbar
          categories={categories}
          organizationId={organizationId}
          storeName={storeName}
          onOpenCart={openBag}
          onPrepareCart={prepareBag}
          cartOpen={bagOpen === true}
        />
      </div>
      <DesktopNavbar
        organizationId={organizationId}
        categories={categories}
        storeName={storeName}
        onOpenCart={openBag}
        onPrepareCart={prepareBag}
      />
      {bagOpen !== null && <CartDrawer isOpen={bagOpen} onClose={() => setBagOpen(false)} />}
    </>
  );
}
