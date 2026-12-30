import type { Metadata } from 'next';
import { Suspense } from 'react';

import { BatchOrderPrint } from '@/components/orders/print/batch-order-print';
import { PageSkeleton } from '@/components/ui/page-shell';

export const metadata: Metadata = { title: 'Batch Print Orders' };

export default function AdminOrdersPrintPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="detail" />}>
      <BatchOrderPrint />
    </Suspense>
  );
}
