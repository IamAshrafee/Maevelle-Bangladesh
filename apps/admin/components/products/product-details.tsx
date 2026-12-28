'use client';

import {
  Archive,
  ArrowLeft,
  Boxes,
  Camera,
  CheckCircle2,
  Edit3,
  EyeOff,
  ExternalLink,
  ImageIcon,
  PackageOpen,
  RotateCcw,
  Star,
  Tags,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import type {
  CatalogCategoryChoiceDto,
  CatalogProductWorkspaceDto,
  CatalogVocabularyItemDto,
  CatalogVocabularyListDto,
  ProductSizingDto,
  ProductSizeReconciliationDto,
  WarehouseLocationDto,
} from '@maevelle/contracts';

import { CopyReference } from '@/components/copy-reference';
import { ProductReadiness } from '@/components/products/product-readiness';
import { ProductGuideAssignmentDialog } from '@/components/products/product-guide-assignment-dialog';
import { QuickStockAdjustDialog } from '@/components/products/quick-stock-adjust-dialog';
import { storefrontProductHref } from '@/components/products/product-workspace-links';
import { StatusBadge } from '@/components/status-badge';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { AdminPage, EmptyState, ErrorState, PageSkeleton } from '@/components/ui/page-shell';
import { Stats, StatsCard, StatsTitle, StatsValue, StatsDescription } from '@/components/ui/stats';
import { cn } from '@/lib/utils';
import {
  CatalogRequestError,
  catalogData,
  formatCatalogMoney,
  productMediaUrl,
} from '@/lib/catalog/api';
import { formatQuantity } from '@/lib/format/numbers';

const sections = ['overview', 'variants', 'media', 'organization', 'content'] as const;
type Section = (typeof sections)[number];

function optionSummary(
  workspace: CatalogProductWorkspaceDto,
  optionValueIds: readonly string[],
): string {
  const values = workspace.options.flatMap((axis) => axis.values);
  const labels = optionValueIds.map(
    (id) => values.find((value) => value.id === id)?.label ?? 'Unavailable value',
  );
  return labels.length > 0 ? labels.join(' / ') : 'Default Variant';
}

function formatMeasurement(value: string): string {
  const number = Number(value);
  return Number.isFinite(number)
    ? new Intl.NumberFormat('en-BD', { maximumFractionDigits: 3 }).format(number)
    : value;
}

export function ProductDetails({ productId }: { productId: string }) {
  const searchParameters = useSearchParams();
  const requested = searchParameters.get('section') as Section | null;
  const section: Section = requested && sections.includes(requested) ? requested : 'overview';
  const [workspace, setWorkspace] = useState<CatalogProductWorkspaceDto>();
  const [categories, setCategories] = useState<readonly CatalogCategoryChoiceDto[]>([]);
  const [vocabulary, setVocabulary] = useState<{
    tags: readonly CatalogVocabularyItemDto[];
    occasions: readonly CatalogVocabularyItemDto[];
    collections: readonly CatalogVocabularyItemDto[];
  }>({ tags: [], occasions: [], collections: [] });
  const [sizing, setSizing] = useState<ProductSizingDto>();
  const [sizingReconciliation, setSizingReconciliation] = useState<ProductSizeReconciliationDto>();
  const [sizingUnavailable, setSizingUnavailable] = useState(false);
  const [locations, setLocations] = useState<readonly WarehouseLocationDto[]>([]);
  const [adjustingVariant, setAdjustingVariant] = useState<
    CatalogProductWorkspaceDto['variants'][number] | null
  >(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [showGuideAssignment, setShowGuideAssignment] = useState(false);

  async function load(signal?: AbortSignal) {
    setState('loading');
    try {
      const [
        product,
        categoryChoices,
        tags,
        occasions,
        collections,
        productSizing,
        reconciliation,
        warehouseLocations,
      ] = await Promise.all([
        catalogData<CatalogProductWorkspaceDto>(
          `/admin/catalog/products/${productId}`,
          signal ? { signal } : undefined,
        ).catch((error: unknown) => {
          if (
            error instanceof CatalogRequestError &&
            error.status === 404 &&
            error.code === 'NOT_FOUND'
          ) {
            return undefined;
          }
          throw error;
        }),
        catalogData<readonly CatalogCategoryChoiceDto[]>(
          '/admin/catalog/categories',
          signal ? { signal } : undefined,
        ),
        catalogData<CatalogVocabularyListDto>(
          '/admin/catalog/vocabulary/TAG?status=ALL&page=1&pageSize=100',
          signal ? { signal } : undefined,
        ),
        catalogData<CatalogVocabularyListDto>(
          '/admin/catalog/vocabulary/OCCASION?status=ALL&page=1&pageSize=100',
          signal ? { signal } : undefined,
        ),
        catalogData<CatalogVocabularyListDto>(
          '/admin/catalog/vocabulary/COLLECTION?status=ALL&page=1&pageSize=100',
          signal ? { signal } : undefined,
        ),
        catalogData<ProductSizingDto>(
          `/admin/catalog/products/${productId}/size-configuration`,
          signal ? { signal } : undefined,
        ).catch(() => undefined),
        catalogData<ProductSizeReconciliationDto>(
          `/admin/sizing/products/${productId}/reconciliation`,
          signal ? { signal } : undefined,
        ).catch(() => undefined),
        catalogData<readonly WarehouseLocationDto[]>(
          '/admin/warehouse/locations',
          signal ? { signal } : undefined,
        ).catch(() => []),
      ]);
      if (signal?.aborted) return;
      if (!product) {
        setState('missing');
        return;
      }
      setWorkspace(product);
      setSizing(productSizing);
      setSizingReconciliation(reconciliation);
      setSizingUnavailable(productSizing === undefined && product.sizeSystemId !== null);
      setCategories(categoryChoices);
      setLocations(warehouseLocations ?? []);
      setVocabulary({
        tags: tags.items,
        occasions: occasions.items,
        collections: collections.items,
      });
      setState('ready');
    } catch (error) {
      if (signal?.aborted) return;
      setLoadError(error instanceof Error ? error.message : 'Product could not be loaded.');
      setState('error');
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [productId]);

  const primaryMedia = workspace?.media.find((media) => media.isPrimary) ?? workspace?.media[0];
  const productMedia =
    workspace?.media.filter((media) => !media.variantId && !media.optionValueId) ?? [];
  const mediaScopeCounts = useMemo(() => {
    const media = workspace?.media ?? [];
    return {
      product: media.filter((item) => !item.variantId && !item.optionValueId).length,
      option: media.filter((item) => item.optionValueId !== null).length,
      variant: media.filter((item) => item.variantId !== null).length,
    };
  }, [workspace?.media]);
  const optionMediaCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const media of workspace?.media ?? []) {
      if (media.optionValueId)
        counts.set(media.optionValueId, (counts.get(media.optionValueId) ?? 0) + 1);
    }
    return counts;
  }, [workspace?.media]);

  const organizationLabels = useMemo(() => {
    if (!workspace) return { categories: [], tags: [], occasions: [], collections: [] };
    return {
      categories: workspace.organization.categoryIds.map(
        (id) => categories.find((category) => category.id === id)?.path ?? id,
      ),
      tags: workspace.organization.tagIds.map(
        (id) => vocabulary.tags.find((item) => item.id === id)?.name ?? id,
      ),
      occasions: workspace.organization.occasionIds.map(
        (id) => vocabulary.occasions.find((item) => item.id === id)?.name ?? id,
      ),
      collections: workspace.organization.collectionIds.map(
        (id) => vocabulary.collections.find((item) => item.id === id)?.name ?? id,
      ),
    };
  }, [workspace, categories, vocabulary]);

  async function lifecycle(action: 'publish' | 'unpublish' | 'archive' | 'restore') {
    if (!workspace || busy) return;
    if (
      (action === 'unpublish' || action === 'archive') &&
      !window.confirm(
        action === 'unpublish'
          ? `Unpublish ${workspace.title}? Customers will no longer discover it.`
          : `Archive ${workspace.title}? It will leave normal catalog operations and the Storefront. Historical references remain intact.`,
      )
    )
      return;
    setBusy(true);
    setMessage('');
    try {
      await catalogData(`/admin/catalog/products/${workspace.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ version: workspace.version }),
      });
      setMessage(
        action === 'publish'
          ? 'Product published successfully.'
          : action === 'unpublish'
            ? 'Product is no longer public.'
            : action === 'archive'
              ? 'Product archived.'
              : 'Product restored as a Draft.',
      );
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Product state could not be changed.');
    } finally {
      setBusy(false);
    }
  }

  if (state === 'missing' || state === 'error')
    return (
      <AdminPage variant="wide" className="gap-5">
        <div>
          <Button variant="outline" render={<Link href="/products" />} nativeButton={false}>
            <ArrowLeft aria-hidden="true" /> Products
          </Button>
        </div>
        {state === 'missing' ? (
          <EmptyState
            icon={PackageOpen}
            title="Product not found"
            description="This product is unavailable in the current organization."
          />
        ) : (
          <ErrorState
            title="Couldn’t load product details"
            message={loadError}
            onRetry={() => void load()}
          />
        )}
      </AdminPage>
    );

  if (state === 'loading' || !workspace)
    return <PageSkeleton variant="detail" widthVariant="wide" />;

  return (
    <AdminPage variant="wide" className="gap-5">
      <Breadcrumb
        items={[
          { label: 'Products', href: '/products' },
          { label: workspace.title, current: true },
        ]}
        maxLabelWidth="50vw"
      />
      <header className="flex flex-col gap-4 border-b pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10">
            {primaryMedia ? (
              <img
                alt={primaryMedia.altText ?? workspace.title}
                className="size-full object-cover"
                height={96}
                src={productMediaUrl(primaryMedia.assetId, primaryMedia.visibility)}
                width={96}
              />
            ) : (
              <PackageOpen className="size-6 text-muted-foreground" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={workspace.status} />
              <StatusBadge status={workspace.publicationStatus} />
              <StatusBadge status={workspace.readiness.state} />
            </div>
            <h1 className="truncate text-2xl font-semibold tracking-tight">{workspace.title}</h1>
            <p className="truncate text-sm text-muted-foreground">
              {workspace.productTypeName} · /{workspace.handle}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" render={<Link href="/products" />} nativeButton={false}>
            <ArrowLeft aria-hidden="true" /> Products
          </Button>
          {workspace.status === 'ARCHIVED' ? (
            <Button variant="outline" disabled={busy} onClick={() => void lifecycle('restore')}>
              <RotateCcw aria-hidden="true" /> Restore Draft
            </Button>
          ) : (
            <>
              <Button variant="outline" render={<Link href={`/products/${workspace.id}/edit`} />}>
                <Edit3 aria-hidden="true" /> Edit Product
              </Button>
              <Button
                variant="outline"
                render={<Link href={`/inventory/stock?q=${encodeURIComponent(workspace.title)}`} />}
              >
                <PackageOpen aria-hidden="true" /> View Inventory
              </Button>
              {workspace.publicationStatus === 'PUBLISHED' ? (
                <Button
                  variant="outline"
                  render={
                    <a
                      aria-label={`Open ${workspace.title} in the Storefront`}
                      href={storefrontProductHref(workspace.handle)}
                      rel="noopener noreferrer"
                      target="_blank"
                    />
                  }
                >
                  <ExternalLink aria-hidden="true" /> View Storefront
                </Button>
              ) : null}
              {workspace.publicationStatus === 'PUBLISHED' ? (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void lifecycle('unpublish')}
                >
                  <EyeOff aria-hidden="true" /> Unpublish
                </Button>
              ) : (
                <Button
                  disabled={busy || !workspace.readiness.canPublish}
                  title={
                    workspace.readiness.canPublish
                      ? 'Publish Product'
                      : 'Resolve publishing blockers first'
                  }
                  onClick={() => void lifecycle('publish')}
                >
                  <CheckCircle2 aria-hidden="true" /> Publish
                </Button>
              )}
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => void lifecycle('archive')}
              >
                <Archive aria-hidden="true" /> Archive
              </Button>
            </>
          )}
        </div>
      </header>

      {message ? (
        <div
          className="rounded-lg border bg-card px-3 py-2 text-sm"
          role="status"
          aria-live="polite"
        >
          {message}
        </div>
      ) : null}

      <Stats aria-label="Product summary" className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {[
          {
            label: 'Variants',
            value: workspace.operationalSignals.activeVariantCount,
            description: 'Active SKUs defined',
            icon: Boxes,
            iconClass: 'text-muted-foreground',
            valueClass: undefined,
          },
          {
            label: 'Priced',
            value: `${workspace.operationalSignals.pricedVariantCount}/${workspace.operationalSignals.activeVariantCount}`,
            description: 'Variants with price',
            icon: Tags,
            iconClass: 'text-muted-foreground',
            valueClass: undefined,
          },
          {
            label: 'Available Variants',
            value: workspace.operationalSignals.availableVariantCount,
            description: 'Sellable stock',
            icon: CheckCircle2,
            iconClass: 'text-success',
            valueClass: 'text-success',
          },
          {
            label: 'Public Images',
            value: workspace.operationalSignals.publicMediaCount,
            description: 'Published assets',
            icon: ImageIcon,
            iconClass: 'text-muted-foreground',
            valueClass: undefined,
          },
          {
            label: 'Categories',
            value: workspace.operationalSignals.categoryCount,
            description: 'Taxonomy assignments',
            icon: PackageOpen,
            iconClass: 'text-muted-foreground',
            valueClass: undefined,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <StatsCard key={card.label} className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <StatsTitle>{card.label}</StatsTitle>
                <StatsValue className={card.valueClass}>{card.value}</StatsValue>
                <StatsDescription>{card.description}</StatsDescription>
              </div>
              <Icon className={cn('h-4 w-4 shrink-0 mt-0.5', card.iconClass)} />
            </StatsCard>
          );
        })}
      </Stats>

      <nav className="flex gap-1 overflow-x-auto border-b" aria-label="Product detail sections">
        {sections.map((item) => (
          <Link
            className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium focus-visible:ring-3 focus-visible:ring-ring/30 ${section === item ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            aria-current={section === item ? 'page' : undefined}
            href={
              item === 'overview'
                ? `/products/${workspace.id}`
                : `/products/${workspace.id}?section=${item}`
            }
            key={item}
          >
            {item.charAt(0).toUpperCase() + item.slice(1)}
          </Link>
        ))}
      </nav>

      {section === 'overview' ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-5">
            <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">Product Overview</h2>
                <Button
                  size="sm"
                  variant="ghost"
                  render={<Link href={`/products/${workspace.id}/edit?section=overview`} />}
                >
                  Edit
                </Button>
              </div>
              <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Product Name</dt>
                  <dd className="mt-1 text-sm">{workspace.title}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Product Type</dt>
                  <dd className="mt-1 text-sm">{workspace.productTypeName}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Storefront Handle</dt>
                  <dd className="mt-1 break-all text-sm">/{workspace.handle}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Version</dt>
                  <dd className="mt-1 text-sm tabular-nums">{workspace.version}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium text-muted-foreground">
                    Customer Description
                  </dt>
                  <dd className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">
                    {workspace.description || 'No description yet.'}
                  </dd>
                </div>
              </dl>
            </section>
            <ProductReadiness readiness={workspace.readiness} productId={workspace.id} />
          </div>
          <aside className="space-y-4">
            <section className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
              <h2 className="text-sm font-semibold">Product-level Gallery</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {mediaScopeCounts.product} Product-level · {mediaScopeCounts.option} option gallery
                · {mediaScopeCounts.variant} SKU-specific image
                {mediaScopeCounts.variant === 1 ? '' : 's'}. Option and SKU images can appear for
                matching customer choices.
              </p>
              {productMedia.length > 0 ? (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {productMedia.slice(0, 6).map((media) => (
                    <img
                      alt={media.altText ?? ''}
                      className="aspect-[3/4] w-full rounded-md object-cover"
                      height={128}
                      key={media.id}
                      loading="lazy"
                      src={productMediaUrl(media.assetId, media.visibility)}
                      width={96}
                    />
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  No Product-level fallback images attached.
                </p>
              )}
              <Button
                className="mt-3 w-full"
                variant="outline"
                render={<Link href={`/products/${workspace.id}/edit?section=media`} />}
              >
                Manage Media
              </Button>
            </section>
            <section className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
              <h2 className="text-sm font-semibold">Record Information</h2>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Updated</dt>
                  <dd>
                    {workspace.updatedAt
                      ? new Intl.DateTimeFormat('en-BD', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }).format(new Date(workspace.updatedAt))
                      : '—'}
                  </dd>
                </div>
                {workspace.displayReference && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Product reference</dt>
                    <dd className="text-xs">
                      <CopyReference value={workspace.displayReference} label="product reference" />
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">SKU Preview</dt>
                  <dd className="font-mono text-xs">{workspace.skuPreview ?? '—'}</dd>
                </div>
              </dl>
            </section>
          </aside>
        </div>
      ) : null}

      {section === 'variants' ? (
        <section className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <div>
              <h2 className="font-semibold">Sellable Variants</h2>
              <p className="text-sm text-muted-foreground">
                Each row is an orderable and inventory-tracked SKU.
              </p>
            </div>
            <Button
              size="sm"
              render={<Link href={`/products/${workspace.id}/edit?section=variants`} />}
            >
              Manage Variants
            </Button>
          </header>
          {workspace.options.length > 0 ? (
            <div className="border-b px-4 py-4">
              <h3 className="text-sm font-semibold">Option Structure</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                The customer choices that define each exact sellable combination.
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {workspace.options.map((axis) => (
                  <div className="rounded-lg border bg-background p-3" key={axis.id}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <strong className="text-sm">{axis.name}</strong>
                        {axis.isVisual ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                            <Camera className="size-3" /> Visual Axis
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                            Specification
                          </span>
                        )}
                      </div>
                      <StatusBadge status={axis.status} />
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">{axis.code}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {axis.values.map((value) => (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs',
                            value.isPrimary
                              ? 'bg-primary/15 font-semibold text-foreground ring-1 ring-primary/40 shadow-xs'
                              : 'bg-muted',
                          )}
                          key={value.id}
                          title={
                            value.isPrimary
                              ? 'Primary Catalog Cover Presentation'
                              : value.sizeDefinitionId
                                ? 'Linked to a normalized Size definition'
                                : value.color
                                  ? `Linked to ${value.color.name}`
                                  : undefined
                          }
                        >
                          {value.color ? (
                            <span
                              className="size-3 rounded-full border shrink-0"
                              style={{ backgroundColor: value.color.hexValue ?? 'transparent' }}
                            />
                          ) : null}
                          {value.isPrimary ? (
                            <Star className="size-3 fill-warning text-warning shrink-0" />
                          ) : null}
                          <span>{value.label}</span>
                          {value.isPrimary ? (
                            <span className="text-[10px] text-primary">· Cover</span>
                          ) : null}
                          {value.sizeDefinitionId ? ' · Normalized' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] text-left text-sm">
              <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Variant</th>
                  <th className="px-4 py-2.5">Options</th>
                  <th className="px-4 py-2.5">Colors</th>
                  <th className="px-4 py-2.5">Price & Margin</th>
                  <th className="px-4 py-2.5">Physical (Shipping)</th>
                  <th className="px-4 py-2.5">Available</th>
                  <th className="px-4 py-2.5">Media</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {workspace.variants.map((variant) => {
                  const priceNum = variant.currentPrice
                    ? parseFloat(variant.currentPrice.amount)
                    : null;
                  const marginCost =
                    variant.latestAcquisitionCost?.amount ?? variant.estimatedCostAmount;
                  const costNum = marginCost ? parseFloat(marginCost) : null;
                  const variantMedia =
                    variant.media.find((item) => item.isPrimary) ??
                    variant.media[0] ??
                    primaryMedia;
                  const marginPercent =
                    priceNum !== null && costNum !== null && priceNum > 0
                      ? Math.round(((priceNum - costNum) / priceNum) * 1000) / 10
                      : null;

                  return (
                    <tr key={variant.id}>
                      <td className="px-4 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
                            {variantMedia ? (
                              <img
                                alt={variantMedia.altText ?? variant.title ?? variant.sku}
                                className="size-full object-cover"
                                height={64}
                                src={productMediaUrl(variantMedia.assetId, variantMedia.visibility)}
                                width={64}
                              />
                            ) : (
                              <ImageIcon
                                className="size-5 text-muted-foreground"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <div className="min-w-0">
                            <strong className="block font-medium">
                              {variant.title ?? variant.sku}
                            </strong>
                            <span className="font-mono text-xs text-muted-foreground">
                              {variant.sku}
                            </span>
                            {variant.barcode ? (
                              <span className="block font-mono text-xs text-muted-foreground">
                                Barcode {variant.barcode}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {optionSummary(workspace, variant.optionValueIds)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {[
                            ...(variant.primaryColor ? [variant.primaryColor] : []),
                            ...variant.associatedColors,
                          ].map((color) => (
                            <span
                              className="size-5 rounded-full border"
                              key={color.id}
                              style={{ backgroundColor: color.hexValue ?? 'transparent' }}
                              title={color.name}
                            />
                          ))}
                          {!variant.primaryColor && variant.associatedColors.length === 0
                            ? '—'
                            : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <div className="font-medium">
                          {variant.currentPrice
                            ? formatCatalogMoney(
                                variant.currentPrice.amount,
                                variant.currentPrice.currency,
                              )
                            : 'Not priced'}
                          {variant.currentPrice?.compareAtAmount ? (
                            <span className="block text-xs font-normal text-muted-foreground line-through">
                              {formatCatalogMoney(
                                variant.currentPrice.compareAtAmount,
                                variant.currentPrice.currency,
                              )}
                            </span>
                          ) : null}
                        </div>
                        {variant.latestAcquisitionCost ? (
                          <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="font-medium text-foreground">
                                Landed cost:{' '}
                                {formatCatalogMoney(
                                  variant.latestAcquisitionCost.amount,
                                  variant.latestAcquisitionCost.currency,
                                )}
                              </span>
                              <StatusBadge status={variant.latestAcquisitionCost.state} />
                            </div>
                            <span className="block font-mono">
                              Receipt {variant.latestAcquisitionCost.receiptNumber}
                            </span>
                            {marginPercent !== null && (
                              <span
                                className={`font-mono tabular-nums text-[10px] font-semibold px-1 rounded ${
                                  marginPercent >= 40
                                    ? 'bg-success/10 text-success'
                                    : marginPercent >= 20
                                      ? 'bg-warning/10 text-warning'
                                      : 'bg-destructive/10 text-destructive'
                                }`}
                              >
                                {marginPercent}%
                              </span>
                            )}
                          </div>
                        ) : variant.estimatedCostAmount ? (
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                            <span>
                              Planning estimate:{' '}
                              {formatCatalogMoney(
                                variant.estimatedCostAmount,
                                variant.currentPrice?.currency ?? 'BDT',
                              )}
                            </span>
                            {marginPercent !== null ? (
                              <span className="rounded bg-muted px-1 font-mono text-[10px] font-semibold">
                                {marginPercent}% est.
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="block">
                          {variant.weight ? (
                            <span>
                              {formatMeasurement(variant.weight.value)}{' '}
                              {variant.weight.unit.toLowerCase()}{' '}
                              <span className="text-[10px] text-primary font-medium">
                                (Override)
                              </span>
                            </span>
                          ) : workspace.shipping?.weight ? (
                            <span className="text-muted-foreground">
                              {formatMeasurement(workspace.shipping.weight.value)}{' '}
                              {workspace.shipping.weight.unit.toLowerCase()}{' '}
                              <span className="text-[10px] text-muted-foreground/70">
                                (Inherited)
                              </span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">No weight</span>
                          )}
                        </span>
                        <span className="block text-muted-foreground">
                          {variant.dimensions ? (
                            <span>
                              {formatMeasurement(variant.dimensions.length)} ×{' '}
                              {formatMeasurement(variant.dimensions.width)} ×{' '}
                              {formatMeasurement(variant.dimensions.height)}{' '}
                              {variant.dimensions.unit.toLowerCase()}{' '}
                              <span className="text-[10px] text-primary font-medium">
                                (Override)
                              </span>
                            </span>
                          ) : workspace.shipping?.dimensions ? (
                            <span className="text-muted-foreground/80">
                              {formatMeasurement(workspace.shipping.dimensions.length)} ×{' '}
                              {formatMeasurement(workspace.shipping.dimensions.width)} ×{' '}
                              {formatMeasurement(workspace.shipping.dimensions.height)}{' '}
                              {workspace.shipping.dimensions.unit.toLowerCase()}{' '}
                              <span className="text-[10px] text-muted-foreground/70">
                                (Inherited)
                              </span>
                            </span>
                          ) : (
                            <span>No dimensions</span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <span className="font-mono font-semibold tabular-nums text-foreground">
                          {formatQuantity(variant.sellableQuantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAdjustingVariant(variant)}
                          className="mt-1 flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                        >
                          <Boxes className="size-3" />
                          <span>Adjust Stock</span>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {variant.media.length > 0
                          ? `${variant.media.length} SKU-specific`
                          : variant.optionValueIds.reduce(
                                (total, valueId) => total + (optionMediaCounts.get(valueId) ?? 0),
                                0,
                              ) > 0
                            ? 'Option gallery'
                            : mediaScopeCounts.product > 0
                              ? 'Product fallback'
                              : 'No image'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={variant.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {workspace.variants.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-muted-foreground">
              No Variants yet. Build the default SKU or a Product option matrix.
            </div>
          ) : null}
        </section>
      ) : null}

      {section === 'media' ? (
        <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Product & Variant Media</h2>
              <p className="text-sm text-muted-foreground">
                Product fallback, option galleries, and exact-SKU images are kept as separate
                scopes.
              </p>
            </div>
            <Button render={<Link href={`/products/${workspace.id}/edit?section=media`} />}>
              Manage Media
            </Button>
          </div>
          {workspace.media.length > 0 ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {workspace.media.map((media) => {
                const variant = workspace.variants.find((item) => item.id === media.variantId);
                const value = workspace.options
                  .flatMap((axis) => axis.values)
                  .find((item) => item.id === media.optionValueId);
                return (
                  <figure
                    className="overflow-hidden rounded-lg border bg-background"
                    key={media.id}
                  >
                    <img
                      alt={media.altText ?? ''}
                      className="aspect-[3/4] w-full object-cover"
                      height={320}
                      loading="lazy"
                      src={productMediaUrl(media.assetId, media.visibility)}
                      width={240}
                    />
                    <figcaption className="space-y-0.5 p-2 text-xs">
                      <strong className="block truncate">
                        {media.title ?? media.role.replaceAll('_', ' ')}
                      </strong>
                      <span className="block truncate text-muted-foreground">
                        {variant
                          ? variant.sku
                          : value
                            ? `${value.label} gallery`
                            : 'Product gallery'}
                        {media.isPrimary ? ' · Primary' : ''}
                      </span>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No images attached yet.
            </div>
          )}
        </section>
      ) : null}

      {section === 'organization' ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            <div className="flex justify-between gap-3">
              <h2 className="font-semibold">Catalog Organization</h2>
              <Button
                size="sm"
                variant="ghost"
                render={<Link href={`/products/${workspace.id}/edit?section=organization`} />}
              >
                Edit
              </Button>
            </div>
            {(['categories', 'collections', 'tags', 'occasions'] as const).map((group) => (
              <div className="mt-4" key={group}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {group}
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {organizationLabels[group].length > 0 ? (
                    organizationLabels[group].map((label) => (
                      <span className="rounded-full bg-muted px-2.5 py-1 text-xs" key={label}>
                        {label}
                      </span>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">None assigned</span>
                  )}
                </div>
              </div>
            ))}
          </section>
          <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            <h2 className="font-semibold">Structured Attributes</h2>
            <dl className="mt-4 divide-y">
              {workspace.organization.attributes.map((attribute) => (
                <div className="grid grid-cols-2 gap-3 py-2.5 text-sm" key={attribute.id}>
                  <dt className="text-muted-foreground">
                    {attribute.name}
                    {attribute.required ? ' · Required' : ''}
                  </dt>
                  <dd>
                    {attribute.value === null
                      ? 'Not set'
                      : typeof attribute.value === 'boolean'
                        ? attribute.value
                          ? 'Yes'
                          : 'No'
                        : (attribute.referenceOptions.find(
                            (option) => option.id === attribute.value,
                          )?.label ?? attribute.value)}
                  </dd>
                </div>
              ))}
            </dl>
            {workspace.organization.attributes.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                This Product Type has no Product-level attributes.
              </p>
            ) : null}
          </section>
          <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Customer sizing
                </p>
                <h2 className="mt-1 font-semibold">
                  {sizing?.effectiveGuideName ??
                    (sizing?.guideOutcome === 'NONE'
                      ? 'No customer guide'
                      : 'Sizing needs attention')}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {sizing?.effectiveSource === 'PRODUCT'
                    ? `Assigned directly${sizing.directAssignmentOrigin === 'SUPPLY_PURCHASE' ? ' from a reviewed Supply purchase' : ''}.`
                    : sizing?.effectiveSource === 'CATEGORY'
                      ? `Inherited from primary Category: ${sizing.categoryName ?? 'Primary Category'}.`
                      : sizing?.guideOutcome === 'NONE'
                        ? sizing.noGuideReason
                        : 'No published guide currently reaches the Storefront.'}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setShowGuideAssignment(true)}>
                Change guide
              </Button>
            </div>

            {sizingReconciliation ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <p className="text-xs text-muted-foreground">Product sizes</p>
                  <p className="mt-1 font-mono text-lg font-semibold tabular-nums">
                    {sizingReconciliation.productSizeCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <p className="text-xs text-muted-foreground">Guide match</p>
                  <p className="mt-1 font-mono text-lg font-semibold tabular-nums">
                    {sizingReconciliation.matchedCount} of {sizingReconciliation.productSizeCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <p className="text-xs text-muted-foreground">Conflicts</p>
                  <p
                    className={`mt-1 font-mono text-lg font-semibold tabular-nums ${sizingReconciliation.conflictCount > 0 ? 'text-destructive' : 'text-success'}`}
                  >
                    {sizingReconciliation.conflictCount}
                  </p>
                </div>
              </div>
            ) : null}

            {sizingUnavailable ? (
              <p className="mt-4 text-sm text-muted-foreground">
                Your current access cannot inspect the customer sizing outcome.
              </p>
            ) : null}

            <div className="mt-4 flex flex-wrap gap-2">
              {sizing?.effectiveGuideId ? (
                <Button
                  size="sm"
                  variant="outline"
                  render={<Link href={`/sizing/guides/${sizing.effectiveGuideId}`} />}
                >
                  Open guide
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" render={<Link href="/sizing/assignments" />}>
                View assignments
              </Button>
            </div>

            {sizing?.configured ? (
              <details className="mt-4 rounded-lg border border-border">
                <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground">
                  Advanced details
                </summary>
                <dl className="grid gap-2 border-t border-border p-3 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Size system</dt>
                    <dd className="mt-0.5 font-medium text-foreground">
                      {sizing.sizeSystemName ?? 'Custom'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Assignment origin</dt>
                    <dd className="mt-0.5 font-medium text-foreground">
                      {sizing.directAssignmentOrigin?.replaceAll('_', ' ') ??
                        'Category inheritance'}
                    </dd>
                  </div>
                </dl>
              </details>
            ) : null}
          </section>
        </div>
      ) : null}

      {section === 'content' ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            <div className="flex justify-between gap-3">
              <h2 className="font-semibold">Customer Information</h2>
              <Button
                size="sm"
                variant="ghost"
                render={<Link href={`/products/${workspace.id}/edit?section=content`} />}
              >
                Edit
              </Button>
            </div>
            {workspace.content.informationGroups.map((group) => (
              <div className="mt-4" key={group.id}>
                <h3 className="text-sm font-semibold">{group.title}</h3>
                <dl className="mt-2 divide-y">
                  {group.items.map((item) => (
                    <div className="grid grid-cols-2 gap-3 py-2 text-sm" key={item.id}>
                      <dt className="text-muted-foreground">{item.label}</dt>
                      <dd>{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
            {workspace.content.informationGroups.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No information groups yet.</p>
            ) : null}
          </section>
          <div className="space-y-5">
            <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
              <h2 className="font-semibold">Frequently Asked Questions</h2>
              <div className="mt-3 space-y-3">
                {workspace.content.faqs.map((faq) => (
                  <details className="rounded-lg border px-3 py-2" key={faq.id}>
                    <summary className="cursor-pointer text-sm font-medium">{faq.question}</summary>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                      {faq.answer}
                    </p>
                  </details>
                ))}
              </div>
              {workspace.content.faqs.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">No FAQs yet.</p>
              ) : null}
            </section>
            <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
              <h2 className="font-semibold">Search Preview</h2>
              <p className="mt-3 text-sm font-medium text-info">
                {workspace.content.seoTitle || workspace.title}
              </p>
              <p className="font-mono text-xs tabular-nums text-success">
                /products/{workspace.handle}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {workspace.content.seoDescription ||
                  workspace.description ||
                  'No search description provided.'}
              </p>
            </section>
          </div>
        </div>
      ) : null}
      {adjustingVariant && (
        <QuickStockAdjustDialog
          open={Boolean(adjustingVariant)}
          onOpenChange={(open) => {
            if (!open) setAdjustingVariant(null);
          }}
          variantId={adjustingVariant.id}
          variantTitle={adjustingVariant.title || adjustingVariant.sku}
          sku={adjustingVariant.sku}
          currentSellable={adjustingVariant.sellableQuantity}
          locations={locations}
          onSuccess={() => void load()}
        />
      )}
      <ProductGuideAssignmentDialog
        open={showGuideAssignment}
        productId={workspace.id}
        sizing={sizing}
        onOpenChange={setShowGuideAssignment}
        onApplied={() => load()}
      />
    </AdminPage>
  );
}
