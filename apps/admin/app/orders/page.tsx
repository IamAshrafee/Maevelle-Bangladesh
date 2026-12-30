import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OrdersListWorkspace } from '@/components/orders/list/orders-list-workspace';
import { PageSkeleton } from '@/components/ui/page-shell';

export const metadata: Metadata = { title: 'Orders' };

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="table" />}>
      <OrdersListWorkspace />
    </Suspense>
  );
}
