'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, GitCompareArrows, ShieldCheck } from 'lucide-react';
import { fetchApiData } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

type Candidate = {
  id: string;
  confidence: string;
  signals: readonly string[];
  createdAt: string;
  customerA: { id: string; customerNumber: string; displayName: string };
  customerB: { id: string; customerNumber: string; displayName: string };
};

type MergeHistory = {
  id: string;
  sourceCustomer: { id: string; customerNumber: string; displayName: string };
  targetCustomer: { id: string; customerNumber: string; displayName: string };
  reason: string | null;
  createdAt: string;
};

export function DuplicateReviewConsole() {
  const [items, setItems] = useState<readonly Candidate[]>();
  const [history, setHistory] = useState<readonly MergeHistory[]>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [candidates, merges] = await Promise.all([
        fetchApiData<{ items: readonly Candidate[] }>('/admin/crm/duplicates?pageSize=100'),
        fetchApiData<{ items: readonly MergeHistory[] }>('/admin/crm/merges?pageSize=25'),
      ]);
      setItems(candidates.items);
      setHistory(merges.items);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Duplicate review data could not be loaded.',
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function dismiss() {
    if (!selected || !reason.trim()) return;
    setSaving(true);
    setError('');
    try {
      await fetchApiData(`/admin/crm/duplicates/${selected.id}/dismissal`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setSelected(null);
      setReason('');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Candidate could not be dismissed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminPage variant="wide">
      <PageHeader
        eyebrow="Customer 360"
        title="Duplicate review center"
        description="Compare explainable identity signals before merging. No candidate is merged automatically."
        actions={
          <RefreshButton onRefresh={() => void load()} tooltip="Refresh duplicate reviews" />
        }
      />

      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !items || !history ? (
        <div className="space-y-4" aria-busy="true">
          {[1, 2].map((i) => (
            <PagePanel key={i} className="space-y-3">
              <div className="flex items-center justify-between">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-8 w-24" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border/50">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            </PagePanel>
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Open Candidate Matches */}
          <section aria-labelledby="open-duplicates" className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="open-duplicates" className="text-base font-semibold">
                  Open Candidate Matches
                </h2>
                <p className="text-xs text-muted-foreground">
                  Conservative checkout matching identifies profiles sharing contact points.
                </p>
              </div>
              <Badge variant="outline" className="font-mono text-xs">
                {items.length} candidate(s)
              </Badge>
            </div>

            {items.length === 0 ? (
              <EmptyState
                icon={GitCompareArrows}
                title="No open duplicate candidates"
                description="Conservative checkout matching will create review candidates when phone or email evidence matches multiple customer profiles."
              />
            ) : (
              <div className="grid gap-3.5">
                {items.map((item) => {
                  const confidencePct = Math.round(Number(item.confidence) * 100);

                  return (
                    <PagePanel key={item.id} className="p-4 sm:p-5 shadow-2xs">
                      <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr] md:items-center">
                        {/* Customer A */}
                        <div className="rounded-lg border bg-muted/20 p-3.5 space-y-2">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                            Profile A
                          </span>
                          <div>
                            <p className="font-semibold text-foreground text-sm">
                              {item.customerA.displayName}
                            </p>
                            <p className="font-mono text-xs text-muted-foreground">
                              {item.customerA.customerNumber}
                            </p>
                          </div>
                          <Button
                            className="h-7 px-2.5 text-xs"
                            size="sm"
                            variant="outline"
                            render={
                              <Link href={`/customers/${item.customerA.id}`} target="_blank" />
                            }
                            nativeButton={false}
                          >
                            Open profile <ExternalLink className="ml-1 size-3 opacity-60" />
                          </Button>
                        </div>

                        {/* Middle Match Comparator */}
                        <div className="flex flex-col items-center justify-center gap-1.5 py-2">
                          <span className="flex size-8 items-center justify-center rounded-full bg-primary/10 text-primary">
                            <GitCompareArrows className="size-4" />
                          </span>
                          <span className="font-mono text-xs font-bold text-primary tabular-nums">
                            {confidencePct}% match
                          </span>
                        </div>

                        {/* Customer B */}
                        <div className="rounded-lg border bg-muted/20 p-3.5 space-y-2">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                            Profile B
                          </span>
                          <div>
                            <p className="font-semibold text-foreground text-sm">
                              {item.customerB.displayName}
                            </p>
                            <p className="font-mono text-xs text-muted-foreground">
                              {item.customerB.customerNumber}
                            </p>
                          </div>
                          <Button
                            className="h-7 px-2.5 text-xs"
                            size="sm"
                            variant="outline"
                            render={
                              <Link href={`/customers/${item.customerB.id}`} target="_blank" />
                            }
                            nativeButton={false}
                          >
                            Open profile <ExternalLink className="ml-1 size-3 opacity-60" />
                          </Button>
                        </div>
                      </div>

                      {/* Evidence & Dismissal footer */}
                      <div className="mt-3.5 flex flex-col gap-2.5 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between text-xs">
                        <div className="space-y-0.5">
                          <p className="font-medium text-foreground">
                            Signals: {item.signals.join(', ') || 'Contact point match detected'}
                          </p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            Detected{' '}
                            {new Date(item.createdAt).toLocaleDateString('en-BD', {
                              dateStyle: 'medium',
                            })}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => setSelected(item)}
                        >
                          <ShieldCheck className="size-3.5 mr-1" /> Not a duplicate
                        </Button>
                      </div>
                    </PagePanel>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: Historical Merges (Table View) */}
          <section aria-labelledby="merge-history" className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="merge-history" className="text-base font-semibold">
                  Merge Audit History
                </h2>
                <p className="text-xs text-muted-foreground">
                  Permanent record of previously merged customer profiles and operator reasons.
                </p>
              </div>
            </div>

            {history.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                No customer profiles have been merged yet.
              </p>
            ) : (
              <PagePanel className="p-0 overflow-hidden shadow-2xs">
                <Table density="compact" stickyHeader containerClassName="w-full">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Source Profile (Alias)</TableHead>
                      <TableHead>Merged Into (Canonical)</TableHead>
                      <TableHead>Auditable Reason</TableHead>
                      <TableHead>Merged At</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.map((item) => (
                      <TableRow key={item.id} className="hover:bg-muted/40 transition-colors">
                        <TableCell>
                          <div>
                            <span className="font-medium text-foreground block">
                              {item.sourceCustomer.displayName}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground">
                              {item.sourceCustomer.customerNumber}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div>
                            <span className="font-semibold text-primary block">
                              {item.targetCustomer.displayName}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground">
                              {item.targetCustomer.customerNumber}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                          {item.reason || 'Operator verified duplicate profile'}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          {new Date(item.createdAt).toLocaleDateString('en-BD', {
                            dateStyle: 'medium',
                          })}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            render={<Link href={`/customers/${item.targetCustomer.id}`} />}
                            nativeButton={false}
                          >
                            Canonical
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </PagePanel>
            )}
          </section>
        </div>
      )}

      {/* Dismiss Candidate Dialog */}
      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null);
            setReason('');
          }
        }}
      >
        <DialogContent className="sm:max-w-md p-5 sm:p-6">
          <DialogHeader className="border-b pb-3 mb-2">
            <DialogTitle className="text-base font-semibold">
              Dismiss duplicate candidate
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Record why these profiles represent distinct customers. The dismissal remains
              auditable.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. Verified as different family members sharing the same residential telephone number"
            rows={4}
            className="text-xs"
          />
          <DialogFooter className="pt-2 border-t flex-row items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSelected(null);
                setReason('');
              }}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={saving || !reason.trim()}
              onClick={() => void dismiss()}
              className="h-9 text-xs"
            >
              {saving ? 'Saving…' : 'Dismiss Candidate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}
