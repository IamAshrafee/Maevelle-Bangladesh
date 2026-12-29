'use client';

import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Plus,
  RotateCcw,
  Ruler,
  Search,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  formatSizeGuideAsText,
  type MeasurementBasis,
  type SizeGuideArchiveImpactDto,
  type SizeGuideSummaryV2Dto,
} from '@maevelle/contracts/sizing';

import { useAdminCapability } from '@/components/admin-capabilities';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { CardSkeletonStack, TableSkeletonRows } from '@/components/ui/table-skeleton';
import { SizingHelpTooltip, SizingHowToButton } from './sizing-help';
import {
  archiveGuideV2,
  duplicateGuideV2,
  fetchGuideArchiveImpactV2,
  fetchGuideDetailV2,
  fetchGuidesV2,
  restoreGuideV2,
} from '@/lib/sizing/v2-api';
import { cn } from '@/lib/utils';

const BASIS_LABEL: Record<MeasurementBasis, string> = {
  GARMENT: 'Garment',
  BODY: 'Body',
  PRODUCT: 'Product',
};

function PublicationBadge({
  state,
  archived,
}: {
  state: SizeGuideSummaryV2Dto['publicationState'];
  archived: boolean;
}) {
  if (archived) {
    return (
      <Badge variant="secondary" className="text-[11px]">
        Archived
      </Badge>
    );
  }
  if (state === 'PUBLISHED') {
    return (
      <Badge variant="secondary" className="bg-success/15 text-success text-[11px]">
        Published
      </Badge>
    );
  }
  if (state === 'UNPUBLISHED_CHANGES') {
    return (
      <Badge variant="secondary" className="bg-warning/15 text-warning text-[11px]">
        Unpublished changes
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="bg-muted text-muted-foreground text-[11px]">
      Draft
    </Badge>
  );
}

export function GuidesLibraryV2() {
  const router = useRouter();
  const canManage =
    useAdminCapability('sizing.guides.manage') || useAdminCapability('sizing.manage');

  const [items, setItems] = useState<readonly SizeGuideSummaryV2Dto[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<'ACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE');
  const [pubState, setPubState] = useState<'ALL' | 'PUBLISHED' | 'UNPUBLISHED_CHANGES' | 'DRAFT'>(
    'ALL',
  );
  const [sort, setSort] = useState<'UPDATED_DESC' | 'NAME_ASC' | 'USAGE_DESC'>('UPDATED_DESC');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ message: string; tone: 'success' | 'danger' } | null>(
    null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [archiveImpact, setArchiveImpact] = useState<SizeGuideArchiveImpactDto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchGuidesV2({
        page,
        pageSize: 25,
        status,
        pubState,
        sort,
        ...(search ? { search } : {}),
      });
      setItems(result.items);
      setTotalItems(result.pagination.totalItems);
      setTotalPages(result.pagination.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load size guides.');
    } finally {
      setLoading(false);
    }
  }, [page, pubState, search, sort, status]);

  useEffect(() => {
    void load();
  }, [load]);

  function onSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function handleCopyAsText(guide: SizeGuideSummaryV2Dto) {
    setBusyId(guide.id);
    setFeedback(null);
    try {
      const detail = await fetchGuideDetailV2(guide.id);
      const version = detail.currentPublishedVersion ?? detail.draftVersion;
      if (!version) throw new Error('This guide has no content to copy yet.');
      const text = formatSizeGuideAsText({
        name: detail.name,
        measurementBasis: detail.measurementBasis,
        defaultUnit: detail.defaultUnit,
        fitNotes: version.fitNotes,
        content: version.content,
      });
      await navigator.clipboard.writeText(text);
      setFeedback({ message: `Copied "${guide.name}" chart text for chat/sharing.`, tone: 'success' });
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not copy chart text.',
        tone: 'danger',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDuplicate(guide: SizeGuideSummaryV2Dto) {
    setBusyId(guide.id);
    setFeedback(null);
    try {
      const created = await duplicateGuideV2(guide.id);
      router.push(`/sizing/${created.id}`);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not duplicate guide.',
        tone: 'danger',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleStartArchive(guide: SizeGuideSummaryV2Dto) {
    setBusyId(guide.id);
    setFeedback(null);
    try {
      const impact = await fetchGuideArchiveImpactV2(guide.id);
      setArchiveImpact(impact);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not inspect archive impact.',
        tone: 'danger',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function confirmArchive() {
    if (!archiveImpact) return;
    setBusyId(archiveImpact.guideId);
    try {
      await archiveGuideV2(archiveImpact.guideId);
      setFeedback({ message: `"${archiveImpact.guideName}" archived.`, tone: 'success' });
      setArchiveImpact(null);
      await load();
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not archive guide.',
        tone: 'danger',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(guide: SizeGuideSummaryV2Dto) {
    setBusyId(guide.id);
    try {
      await restoreGuideV2(guide.id);
      setFeedback({ message: `"${guide.name}" restored.`, tone: 'success' });
      await load();
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not restore guide.',
        tone: 'danger',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Sizing & Fit"
        title="Size Guides"
        description="One simple place to create reusable size charts and fit guides for your categories and products."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SizingHowToButton />
            <RefreshButton loading={loading} onRefresh={() => void load()} tooltip="Refresh guides" />
            {canManage ? (
              <Button size="sm" render={<Link href="/sizing/new" />} className="min-h-10 gap-1.5 sm:min-h-9">
                <Plus className="size-4" />
                <span>Create Guide</span>
              </Button>
            ) : null}
          </div>
        }
      />

      {feedback ? (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-sm ${
            feedback.tone === 'success'
              ? 'border-success/30 bg-success/10 text-success'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {error ? (
        <ErrorState title="Could not load size guides" message={error} onRetry={() => void load()} />
      ) : null}

      {/* Concise 3-step guide strip */}
      <div className="grid gap-2.5 sm:grid-cols-3">
        {[
          {
            step: '1',
            title: 'Create a guide',
            text: 'Use a template (Shirt, 3-Piece, Abaya, Ring) and publish when ready.',
            href: canManage ? '/sizing/new' : undefined,
          },
          {
            step: '2',
            title: 'Assign to categories',
            text: 'Set a default guide per category so new products inherit automatically.',
            href: '/sizing/category-defaults',
          },
          {
            step: '3',
            title: 'Check Needs Attention',
            text: 'Spot missing guides, unmatched sizes, or unpublished draft edits.',
            href: '/sizing/attention',
          },
        ].map((card) => (
          <Link
            key={card.step}
            href={card.href ?? '/sizing'}
            className="flex items-start gap-2.5 rounded-xl border border-border bg-card p-3 text-xs transition-colors hover:border-primary/40"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-[11px] font-semibold text-primary">
              {card.step}
            </span>
            <span className="min-w-0">
              <strong className="block font-semibold text-foreground">{card.title}</strong>
              <span className="mt-0.5 block leading-4 text-muted-foreground">{card.text}</span>
            </span>
          </Link>
        ))}
      </div>

      <PagePanel className="space-y-3 p-4">
        <form onSubmit={onSearchSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search size guides…"
              className="pl-9"
            />
          </div>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>

        <div className="grid gap-2 sm:grid-cols-3">
          <NativeSelect
            aria-label="Status"
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value as typeof status);
            }}
          >
            <option value="ACTIVE">Active guides</option>
            <option value="ARCHIVED">Archived guides</option>
            <option value="ALL">All statuses</option>
          </NativeSelect>

          <NativeSelect
            aria-label="Publication state"
            value={pubState}
            onChange={(event) => {
              setPage(1);
              setPubState(event.target.value as typeof pubState);
            }}
          >
            <option value="ALL">All live states</option>
            <option value="PUBLISHED">Published</option>
            <option value="UNPUBLISHED_CHANGES">Unpublished changes</option>
            <option value="DRAFT">Draft only</option>
          </NativeSelect>

          <NativeSelect
            aria-label="Sort guides"
            value={sort}
            onChange={(event) => {
              setPage(1);
              setSort(event.target.value as typeof sort);
            }}
          >
            <option value="UPDATED_DESC">Recently updated</option>
            <option value="USAGE_DESC">Most used</option>
            <option value="NAME_ASC">Name (A–Z)</option>
          </NativeSelect>
        </div>
      </PagePanel>

      {loading && items.length === 0 ? (
        <div className="space-y-4">
          <div className="hidden lg:block">
            <PagePanel className="overflow-hidden p-0">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-border">
                  <TableSkeletonRows columns={5} rows={5} />
                </tbody>
              </table>
            </PagePanel>
          </div>
          <div className="lg:hidden">
            <CardSkeletonStack count={4} />
          </div>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Ruler}
          title="No size guides yet"
          description={
            search
              ? `No size guides matched "${search}".`
              : 'Create your first reusable guide from a women’s fashion template or a blank chart.'
          }
          action={
            canManage ? (
              <Button size="sm" render={<Link href="/sizing/new" />}>
                <Plus className="size-4" /> Create Guide
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="hidden lg:block">
            <PagePanel className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 font-semibold text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Guide</th>
                      <th className="px-4 py-3">
                        <span className="inline-flex items-center gap-1">
                          Coverage
                          <SizingHelpTooltip
                            label="About coverage"
                            content="Shows how many sections and size rows are in this guide (e.g. XS–XXL or 3 sections)."
                          />
                        </span>
                      </th>
                      <th className="px-4 py-3">
                        <span className="inline-flex items-center gap-1">
                          Status
                          <SizingHelpTooltip
                            label="About publication status"
                            content="Published guides are live on the Storefront. Unpublished changes stay in draft until you click Review & Publish."
                          />
                        </span>
                      </th>
                      <th className="px-4 py-3">
                        <span className="inline-flex items-center gap-1">
                          Used by
                          <SizingHelpTooltip
                            label="About usage counts"
                            content="Direct products override their category with this guide. Categories pass this guide down to products inside them."
                          />
                        </span>
                      </th>
                      <th className="px-4 py-3">Updated</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={cn('divide-y divide-border', loading && 'opacity-60 transition-opacity')}>
                    {items.map((guide) => {
                      const busy = busyId === guide.id;
                      return (
                        <tr key={guide.id} className="transition-colors hover:bg-muted/30">
                          <td className="px-4 py-3">
                            <Link
                              href={`/sizing/${guide.id}`}
                              className="block max-w-xs truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
                            >
                              {guide.name}
                            </Link>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {BASIS_LABEL[guide.measurementBasis]} · {guide.defaultUnit}
                            </p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-foreground">
                            {guide.sizeSummary}
                          </td>
                          <td className="px-4 py-3">
                            <PublicationBadge
                              state={guide.publicationState}
                              archived={guide.status === 'ARCHIVED'}
                            />
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-muted-foreground">
                            <div>
                              {guide.productCount} direct product{guide.productCount === 1 ? '' : 's'}
                            </div>
                            <div className="text-[11px]">
                              {guide.categoryCount} categor{guide.categoryCount === 1 ? 'y' : 'ies'}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-muted-foreground">
                            {new Date(guide.updatedAt).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                render={<Link href={`/sizing/${guide.id}`} />}
                                className="h-8 px-2.5 text-xs"
                              >
                                Open
                              </Button>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                disabled={busy}
                                title="Copy formatted text for chat"
                                aria-label={`Copy ${guide.name} as text`}
                                onClick={() => void handleCopyAsText(guide)}
                              >
                                <FileText className="size-3.5" />
                              </Button>
                              {canManage ? (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  disabled={busy}
                                  title="Duplicate guide"
                                  aria-label={`Duplicate ${guide.name}`}
                                  onClick={() => void handleDuplicate(guide)}
                                >
                                  <Copy className="size-3.5" />
                                </Button>
                              ) : null}
                              {canManage && guide.status === 'ACTIVE' ? (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  disabled={busy}
                                  title="Archive guide"
                                  aria-label={`Archive ${guide.name}`}
                                  className="text-muted-foreground hover:text-destructive"
                                  onClick={() => void handleStartArchive(guide)}
                                >
                                  <Archive className="size-3.5" />
                                </Button>
                              ) : canManage ? (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  disabled={busy}
                                  title="Restore guide"
                                  aria-label={`Restore ${guide.name}`}
                                  className="text-success"
                                  onClick={() => void handleRestore(guide)}
                                >
                                  <RotateCcw className="size-3.5" />
                                </Button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </PagePanel>
          </div>

          <div className={cn('space-y-3 lg:hidden', loading && 'opacity-60 transition-opacity')}>
            {items.map((guide) => (
              <PagePanel key={guide.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/sizing/${guide.id}`}
                      className="block truncate text-sm font-semibold text-foreground hover:text-primary"
                    >
                      {guide.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {BASIS_LABEL[guide.measurementBasis]} · {guide.defaultUnit} · {guide.sizeSummary}
                    </p>
                  </div>
                  <PublicationBadge
                    state={guide.publicationState}
                    archived={guide.status === 'ARCHIVED'}
                  />
                </div>
                <div className="flex items-center justify-between border-t border-border/50 pt-2.5 text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums">
                    {guide.productCount} prod · {guide.categoryCount} cat
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={busyId === guide.id}
                      title="Copy formatted text for chat"
                      aria-label={`Copy ${guide.name} as text`}
                      onClick={() => void handleCopyAsText(guide)}
                    >
                      <FileText className="size-3.5" />
                    </Button>
                    {canManage ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={busyId === guide.id}
                        title="Duplicate guide"
                        aria-label={`Duplicate ${guide.name}`}
                        onClick={() => void handleDuplicate(guide)}
                      >
                        <Copy className="size-3.5" />
                      </Button>
                    ) : null}
                    {canManage && guide.status === 'ACTIVE' ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={busyId === guide.id}
                        title="Archive guide"
                        aria-label={`Archive ${guide.name}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => void handleStartArchive(guide)}
                      >
                        <Archive className="size-3.5" />
                      </Button>
                    ) : canManage ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={busyId === guide.id}
                        title="Restore guide"
                        aria-label={`Restore ${guide.name}`}
                        className="text-success"
                        onClick={() => void handleRestore(guide)}
                      >
                        <RotateCcw className="size-3.5" />
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      render={<Link href={`/sizing/${guide.id}`} />}
                      className="min-h-9 px-3 text-xs"
                    >
                      Open
                    </Button>
                  </div>
                </div>
              </PagePanel>
            ))}
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">
                Page {page} of {totalPages} · {totalItems} guides
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-3.5" /> Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <Dialog open={Boolean(archiveImpact)} onOpenChange={(open) => !open && setArchiveImpact(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Archive &ldquo;{archiveImpact?.guideName}&rdquo;?</DialogTitle>
            <DialogDescription>
              Archived guides stop appearing on the Storefront immediately. You can restore this
              guide later.
            </DialogDescription>
          </DialogHeader>
          {archiveImpact ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-border p-3">
                  <p className="font-mono text-lg font-semibold tabular-nums">
                    {archiveImpact.categoryCount}
                  </p>
                  <p className="text-xs text-muted-foreground">Categories</p>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <p className="font-mono text-lg font-semibold tabular-nums">
                    {archiveImpact.directProductCount}
                  </p>
                  <p className="text-xs text-muted-foreground">Direct products</p>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <p className="font-mono text-lg font-semibold tabular-nums">
                    {archiveImpact.inheritedProductCount}
                  </p>
                  <p className="text-xs text-muted-foreground">Inherited</p>
                </div>
              </div>
              {archiveImpact.categoryCount + archiveImpact.directProductCount > 0 ? (
                <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
                  Consider reassigning affected categories or products after archiving so shoppers
                  continue seeing accurate sizing.
                </p>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveImpact(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busyId === archiveImpact?.guideId}
              onClick={() => void confirmArchive()}
            >
              Archive guide
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}
