import React, { Suspense } from 'react';
import { ReturnDetailView } from '@/components/returns/return-detail-view';
import { PageSkeleton } from '@/components/ui/page-shell';

export default async function ReturnDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageSkeleton variant="detail" widthVariant="wide" />}>
      <ReturnDetailView id={id} />
    </Suspense>
  );
}
