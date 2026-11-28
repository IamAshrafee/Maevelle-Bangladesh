'use client';
import type { PaginationDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';

export function CollectionPagination({
  pagination,
  onPageChange,
  busy = false,
  label = 'records',
}: {
  readonly pagination: PaginationDto;
  readonly onPageChange: (page: number) => void;
  readonly busy?: boolean;
  readonly label?: string;
}) {
  return (
    <nav aria-label={`${label} pagination`} className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground font-mono tabular-nums" aria-live="polite">
        {pagination.totalItems} {label} · Page {pagination.page} of{' '}
        {Math.max(1, pagination.totalPages)}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || pagination.page <= 1}
        onClick={() => onPageChange(pagination.page - 1)}
      >
        Previous
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || pagination.page >= pagination.totalPages}
        onClick={() => onPageChange(pagination.page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
