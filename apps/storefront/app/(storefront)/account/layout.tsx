import type { ReactNode } from 'react';
import { AccountPortalShell } from '@/features/account/account-portal-shell';

export default function AccountRouteLayout({ children }: { readonly children: ReactNode }) {
  return <AccountPortalShell>{children}</AccountPortalShell>;
}
