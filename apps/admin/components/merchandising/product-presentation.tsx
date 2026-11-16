'use client';

import { ImageIcon } from 'lucide-react';
import type { CatalogProductWorkItemDto, CatalogProductWorkspaceDto } from '@maevelle/contracts';
import { StatusBadge } from '@/components/status-badge';
import { productMediaUrl } from '@/lib/catalog/api';
import { getAdminMediaUrl } from '@/lib/media/api';

export type ProductLabel = {
  id: string;
  title: string;
  mediaUrl?: string;
  state?: string;
  sku?: string;
  availability?: string;
};

export function pickerLabel(product: CatalogProductWorkItemDto): ProductLabel {
  return {
    id: product.id,
    title: product.title,
    state:
      product.publicationStatus === 'PUBLISHED'
        ? 'Published'
        : product.status === 'ARCHIVED'
          ? 'Archived'
          : 'Unpublished',
    ...(product.skuPreview ? { sku: product.skuPreview } : {}),
    ...(product.primaryMediaId
      ? { mediaUrl: getAdminMediaUrl(product.primaryMediaId, { rendition: 'thumbnail' }) }
      : {}),
    availability:
      product.operationalSignals.availableVariantCount > 0
        ? 'Stock available'
        : 'No sellable stock',
  };
}

export function workspaceLabel(product: CatalogProductWorkspaceDto): ProductLabel {
  const primary = product.media.find((item) => item.isPrimary) ?? product.media[0];
  return {
    id: product.id,
    title: product.title,
    state:
      product.publicationStatus === 'PUBLISHED'
        ? 'Published'
        : product.status === 'ARCHIVED'
          ? 'Archived'
          : 'Unpublished',
    ...(product.skuPreview ? { sku: product.skuPreview } : {}),
    ...(primary?.assetId
      ? { mediaUrl: getAdminMediaUrl(primary.assetId, { rendition: 'thumbnail' }) }
      : {}),
  };
}

export const previewMedia = (assetId: string) => productMediaUrl(assetId, 'PUBLIC');

export function ProductPicture({ src }: { src?: string | undefined }) {
  return (
    <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted">
      <ImageIcon aria-hidden="true" className="size-4 text-muted-foreground" />
      {src ? (
        // The authenticated media route serves the selected thumbnail rendition.
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          width={44}
          height={44}
          className="absolute inset-0 size-full object-cover"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      ) : null}
    </span>
  );
}

export function ProductIdentity({
  product,
  id,
}: {
  product?: ProductLabel | undefined;
  id: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <ProductPicture src={product?.mediaUrl} />
      <div className="min-w-0">
        <strong className="block break-words text-sm font-medium">
          {product?.title ?? 'Product details unavailable'}
        </strong>
        {product?.sku || !product ? (
          <p className="break-all font-mono text-xs tabular-nums text-muted-foreground">
            {product?.sku ?? id}
          </p>
        ) : null}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
          {product?.state ? <StatusBadge status={product.state} /> : null}
          {product?.availability ? (
            <span className="text-xs text-muted-foreground">{product.availability}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
