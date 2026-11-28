'use client';

import type { PaginationDto } from '@maevelle/contracts';
import { CollectionPagination } from '@/components/collection-pagination';
import { NativeSelect } from '@/components/ui/native-select';

export type ReconciliationStatus = 'ALL' | 'OPEN' | 'CLOSED';

export function ReconciliationControls({
  pagination,
  status,
  onStatusChange,
  onPageChange,
  busy = false,
}: {
  readonly pagination: PaginationDto;
  readonly status: ReconciliationStatus;
  readonly onStatusChange: (status: ReconciliationStatus) => void;
  readonly onPageChange: (page: number) => void;
  readonly busy?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <NativeSelect
        aria-label="Balance check status"
        value={status}
        disabled={busy}
        onChange={(event) => onStatusChange(event.target.value as ReconciliationStatus)}
      >
        <option value="ALL">All balance checks</option>
        <option value="OPEN">Open differences</option>
        <option value="CLOSED">Closed checks</option>
      </NativeSelect>
      <CollectionPagination
        pagination={pagination}
        onPageChange={onPageChange}
        busy={busy}
        label="checks"
      />
    </div>
  );
}
