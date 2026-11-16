'use client';

import { Fragment, useMemo, type ReactNode } from 'react';
import { useAdminContext } from '@/components/admin-capabilities';
import { ModuleLayout, ModuleNav } from '@/components/ui/module-nav';
import { AdminPage, ErrorState } from '@/components/ui/page-shell';
import type { ModuleNavItem } from '@/lib/navigation/route-registry';
import { merchandisingApi, type MerchandisingApi } from '@/lib/merchandising/api';

export type WorkspaceAccess = {
  api: MerchandisingApi;
  canEdit: boolean;
  canPublish: boolean;
};

const destinations = [
  { label: 'Shop order', href: '/merchandising', icon: 'package-search', exact: true },
  { label: 'Category order', href: '/merchandising/categories', icon: 'folder-tree' },
  { label: 'Homepage', href: '/merchandising/homepage', icon: 'layout-dashboard' },
] as const satisfies readonly ModuleNavItem[];

export function MerchandisingWorkspace({
  navigation = 'collections',
  children,
}: {
  navigation?: 'collections' | 'merchandising';
  children: (access: WorkspaceAccess) => ReactNode;
}) {
  const { isOwner, capabilities, organizationId, actorId, membershipId } = useAdminContext();
  const api = useMemo(() => merchandisingApi(organizationId), [organizationId]);
  const has = (capability: string) => isOwner || capabilities.includes(capability);
  const canView = has('catalog.view');
  return (
    <ModuleLayout moduleId="products" widthVariant="wide" ariaLabel="Catalog navigation">
      {canView && organizationId ? (
        <Fragment key={JSON.stringify([organizationId, actorId, membershipId])}>
          {navigation === 'merchandising' ? (
            <ModuleNav
              items={destinations}
              ariaLabel="Merchandising navigation"
              className="mx-auto w-full max-w-[1600px] flex-wrap overflow-x-visible px-4 md:px-6 lg:px-8"
            />
          ) : null}
          {children({
            api,
            canEdit: has('catalog.manage'),
            canPublish: has('catalog.publish'),
          })}
        </Fragment>
      ) : (
        <AdminPage>
          <ErrorState title="Access denied" message="Catalog view permission is required." />
        </AdminPage>
      )}
    </ModuleLayout>
  );
}
