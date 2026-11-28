'use client';

import { ModuleNav } from '@/components/ui/module-nav';
import type { ModuleNavItem } from '@/lib/navigation/route-registry';

const items: readonly ModuleNavItem[] = [
  {
    label: 'Discounts',
    href: '/promotions',
    icon: 'hand-coins',
    exact: true,
    capability: 'promotions.view',
  },
  {
    label: 'Announcements',
    href: '/promotions/announcements',
    icon: 'message-square',
    capability: 'promotions.announcements.view',
  },
];

export function PromotionsNav() {
  return (
    <ModuleNav
      items={items}
      ariaLabel="Promotions navigation"
      className="border-b border-border py-2"
    />
  );
}
