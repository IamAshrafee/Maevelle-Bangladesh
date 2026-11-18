'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Eye, UsersRound } from 'lucide-react';
import type { CustomerSegmentDto } from '@maevelle/contracts';

import { fetchApiData } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { StatusBadge } from '@/components/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { TableSkeletonRows } from '@/components/ui/table-skeleton';
import { CreateSegmentDialog } from './create-segment-dialog';

export function SegmentsConsole() {
  const [segments, setSegments] = useState<readonly CustomerSegmentDto[]>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setSegments(await fetchApiData('/admin/crm/segments'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Segments could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminPage variant="wide">
      <PageHeader
        eyebrow="Customer 360"
        title="Customer segments"
        description="Build reusable static groups and validated rule-based audiences for marketing and customer relationship management."
        actions={
          <div className="flex items-center gap-2">
            <RefreshButton onRefresh={() => void load()} tooltip="Refresh segments" />
            <CreateSegmentDialog onSegmentCreated={() => void load()} />
          </div>
        }
      />

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!segments ? (
        <PagePanel className="p-0 overflow-hidden" aria-busy="true">
          <Table density="compact" stickyHeader>
            <TableHeader>
              <TableRow>
                <TableHead>Segment Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Description / Rule</TableHead>
                <TableHead>Projected Members</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableSkeletonRows
                columns={5}
                rows={5}
                columnWidths={['w-44', 'w-24', 'w-64', 'w-28', 'w-20 ml-auto']}
              />
            </TableBody>
          </Table>
        </PagePanel>
      ) : segments.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          title="No customer segments"
          description="Create a static group or an explainable dynamic segment to start segmenting your customer base."
          action={<CreateSegmentDialog onSegmentCreated={() => void load()} />}
        />
      ) : (
        <PagePanel className="p-0 overflow-hidden">
          <Table density="compact" stickyHeader containerClassName="w-full">
            <TableHeader>
              <TableRow>
                <TableHead>Segment Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Description / Rule</TableHead>
                <TableHead>Projected Members</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {segments.map((segment) => (
                <TableRow key={segment.id} className="hover:bg-muted/40 transition-colors">
                  <TableCell className="font-semibold text-foreground">
                    <div className="flex items-center gap-2">
                      <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                        <UsersRound className="size-3.5" />
                      </span>
                      <span>{segment.name}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={segment.segmentType} tone="info" />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {segment.description ??
                      (segment.segmentType === 'STATIC'
                        ? 'Operator-managed membership'
                        : 'Rule-evaluated membership')}
                  </TableCell>
                  <TableCell className="font-mono text-sm font-bold tabular-nums text-foreground">
                    {segment.memberCount.toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs gap-1"
                      render={<Link href={`/customers/segments/${segment.id}`} />}
                      nativeButton={false}
                    >
                      <Eye className="size-3.5" /> View members
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </PagePanel>
      )}
    </AdminPage>
  );
}
