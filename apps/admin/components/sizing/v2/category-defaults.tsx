'use client';

import { FolderTree, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CategorySizingDefaultRowDto,
  SizeGuideSummaryV2Dto,
} from '@maevelle/contracts/sizing';

import { useAdminCapability } from '@/components/admin-capabilities';
import { Badge } from '@/components/ui/badge';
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
import { Switch } from '@/components/ui/switch';
import { CardSkeletonStack } from '@/components/ui/table-skeleton';
import { SizingHelpTooltip, SizingHowToButton } from './sizing-help';
import {
  fetchCategorySizingDefaultsV2,
  fetchGuidesV2,
  updateCategorySizingDefaultV2,
} from '@/lib/sizing/v2-api';

export function CategoryDefaultsV2() {
  const canManage =
    useAdminCapability('sizing.assignments.manage') || useAdminCapability('sizing.manage');

  const [rows, setRows] = useState<readonly CategorySizingDefaultRowDto[]>([]);
  const [guides, setGuides] = useState<readonly SizeGuideSummaryV2Dto[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [categoryRows, guideList] = await Promise.all([
        fetchCategorySizingDefaultsV2(),
        fetchGuidesV2({ status: 'ACTIVE', pageSize: 100 }),
      ]);
      setRows(categoryRows);
      setGuides(guideList.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load category defaults.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => row.path.toLowerCase().includes(q));
  }, [rows, search]);

  async function save(
    categoryId: string,
    patch: { expectsSizeGuide?: boolean; defaultSizeGuideId?: string | null },
  ) {
    setBusyId(categoryId);
    setFeedback('');
    setError('');
    try {
      await updateCategorySizingDefaultV2(categoryId, patch);
      setFeedback('Category sizing rule saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save category rule.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Sizing & Fit"
        title="Category Defaults"
        description="Assign a default Size Guide to each category. Child categories automatically inherit from their parent unless overridden. Turn off 'Expects guide' for hairpins, bags, nail glue, and non-sized items."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SizingHowToButton />
            <RefreshButton loading={loading} onRefresh={() => void load()} tooltip="Refresh categories" />
          </div>
        }
      />

      {feedback ? (
        <p role="status" className="rounded-lg border border-success/30 bg-success/10 px-4 py-2 text-sm text-success">
          {feedback}
        </p>
      ) : null}
      {error ? (
        <ErrorState title="Could not update category defaults" message={error} onRetry={() => void load()} />
      ) : null}

      <PagePanel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter categories…"
            className="pl-9"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Example: set <strong className="text-foreground">Tops</strong> → Shirt Guide and child
          categories inherit it automatically.
        </p>
      </PagePanel>

      {loading && rows.length === 0 ? (
        <CardSkeletonStack count={4} />
      ) : !loading && filtered.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No categories found"
          description="Create categories first, then set default size guides here."
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((row) => (
            <PagePanel key={row.id} className="p-4">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(16rem,22rem)] lg:items-center">
                <div className="min-w-0" style={{ paddingLeft: `${Math.min(row.depth, 4) * 14}px` }}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-foreground">{row.name}</h2>
                    <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                      {row.productCount} product{row.productCount === 1 ? '' : 's'}
                    </Badge>
                    {row.defaultSizeGuideStatus === 'ARCHIVED' ? (
                      <Badge
                        variant="secondary"
                        className="bg-warning/15 text-warning text-[10px]"
                      >
                        Archived default
                      </Badge>
                    ) : null}
                    {row.inheritedFromCategoryName && !row.defaultSizeGuideId ? (
                      <Badge variant="secondary" className="text-[10px]">
                        Inherits: {row.effectiveGuideName} ({row.inheritedFromCategoryName})
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.path}</p>
                </div>

                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={row.expectsSizeGuide}
                    disabled={!canManage || busyId === row.id}
                    onCheckedChange={(checked) => void save(row.id, { expectsSizeGuide: checked })}
                  />
                  <span>Expects guide</span>
                  <SizingHelpTooltip
                    label="About expects guide"
                    content="Turn ON for sized apparel, footwear, or jewelry so missing guides show in Needs Attention. Turn OFF for hairpins, bags, earrings, or nail glue."
                  />
                </label>

                <NativeSelect
                  aria-label={`Default size guide for ${row.name}`}
                  value={row.defaultSizeGuideId ?? ''}
                  disabled={!canManage || busyId === row.id}
                  onChange={(event) =>
                    void save(row.id, { defaultSizeGuideId: event.target.value || null })
                  }
                >
                  <option value="">
                    {row.inheritedFromCategoryName && row.effectiveGuideName
                      ? `Inherit (${row.effectiveGuideName})`
                      : 'No default guide'}
                  </option>
                  {row.defaultSizeGuideId &&
                  row.defaultSizeGuideStatus === 'ARCHIVED' ? (
                    <option value={row.defaultSizeGuideId}>
                      {row.defaultSizeGuideName ?? 'Deleted guide'} (Archived — reassign)
                    </option>
                  ) : null}
                  {guides.map((guide) => (
                    <option key={guide.id} value={guide.id}>
                      {guide.name}
                      {guide.publicationState === 'DRAFT' ? ' (Draft)' : ''}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </PagePanel>
          ))}
        </div>
      )}
    </AdminPage>
  );
}
