import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { documentNonceHeader } from '@maevelle/contracts';
import { Suspense } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';

import { ProductPageClient } from '@/components/product-page-client';
import { publicMediaPath } from '@/lib/media/url';
import { absoluteStorefrontUrl } from '@/lib/seo/url';
import { breadcrumbJsonLd, faqJsonLd, productJsonLd, safeJsonLd } from '@/lib/seo/structured-data';
import {
  loadPublicCategories,
  loadPublicProduct,
  loadPublicSizeGuide,
  loadPublicStorefrontContext,
} from '@/lib/api/server/catalog';
import { buildProductBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { PdpRecommendations } from '@/features/pdp/pdp-recommendations';
import { PdpReviewsFallback, PdpReviewsSection } from '@/features/pdp/pdp-reviews-section';
import { PdpViewTracker } from '@/features/pdp/pdp-view-tracker';
import { productHref, resolveInitialVariant } from '@/features/pdp/variant-selection';

type ProductRoute = {
  readonly params: Promise<{ handle: string }>;
  readonly searchParams: Promise<{ variant?: string | string[] }>;
};

export async function generateMetadata({ params }: ProductRoute): Promise<Metadata> {
  const { handle } = await params;
  const product = await loadPublicProduct(handle);
  const canonical = absoluteStorefrontUrl(
    `/products/${encodeURIComponent(product?.handle ?? handle)}`,
  );
  if (!product)
    return {
      title: 'Product unavailable',
      alternates: { canonical },
      robots: { index: false, follow: true },
    };
  const title = product.seoTitle?.trim() || product.title;
  const description =
    product.seoDescription?.trim() ||
    product.description?.trim() ||
    `Shop ${product.title} from Maevelle Bangladesh.`;
  const images = product.media.map((asset) =>
    new URL(publicMediaPath(asset.id, 'pdp', asset.renditionVersions?.pdp), canonical).toString(),
  );
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      title,
      description,
      url: canonical,
      ...(images.length > 0 ? { images } : {}),
    },
  };
}

export default async function ProductPage({ params, searchParams }: ProductRoute) {
  const { handle } = await params;
  const categoriesRequest = loadPublicCategories().catch(() => []);
  const [context, product, selectedParameters, requestHeaders] = await Promise.all([
    loadPublicStorefrontContext(),
    loadPublicProduct(handle),
    searchParams,
    headers(),
  ]);
  if (!product) notFound();
  const initialVariant = resolveInitialVariant(product, selectedParameters.variant);
  if (product.handle !== handle) permanentRedirect(productHref(product.handle, initialVariant?.id));

  // Size guide and categories run in parallel; reviews stream inside their own Suspense island
  // so slower review queries never block first-frame hero, price, options, or Add to Bag.
  const [sizeGuide, categories] = await Promise.all([
    loadPublicSizeGuide(product.handle, context.organizationId),
    categoriesRequest,
  ]);

  const canonical = absoluteStorefrontUrl(`/products/${encodeURIComponent(product.handle)}`);

  const breadcrumbItems = buildProductBreadcrumbs(product, categories);
  const viewVariant =
    initialVariant ??
    product.variants.find((variant) => variant.available && variant.price) ??
    product.variants.find((variant) => variant.price);

  const breadcrumb = breadcrumbJsonLd(
    breadcrumbItems.map((item) => ({
      name: item.label,
      url: item.href ? absoluteStorefrontUrl(item.href) : canonical,
    })),
  );

  return (
    <>
      <script
        type="application/ld+json"
        nonce={requestHeaders.get(documentNonceHeader) ?? undefined}
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(productJsonLd(product, canonical)),
        }}
      />
      {product.faqs.length > 0 ? (
        <script
          type="application/ld+json"
          nonce={requestHeaders.get(documentNonceHeader) ?? undefined}
          dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd(product.faqs)) }}
        />
      ) : null}
      <script
        type="application/ld+json"
        nonce={requestHeaders.get(documentNonceHeader) ?? undefined}
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      <ProductPageClient
        key={`${product.id}:${initialVariant?.id ?? ''}`}
        initialProduct={product}
        initialVariantId={initialVariant?.id}
        initialGuide={sizeGuide}
        currency={context.currency}
        breadcrumbs={breadcrumbItems}
      />
      {viewVariant && (
        <PdpViewTracker
          item={{
            productId: product.id,
            skuId: viewVariant.id,
            sku: viewVariant.sku,
            itemName: product.title,
            ...(viewVariant.price
              ? { price: viewVariant.price.amount, currency: viewVariant.price.currency }
              : {}),
          }}
        />
      )}
      <Suspense fallback={<PdpReviewsFallback summary={product.ratingSummary} />}>
        <PdpReviewsSection
          productId={product.id}
          organizationId={context.organizationId}
          fallbackSummary={product.ratingSummary}
        />
      </Suspense>
      <Suspense fallback={null}>
        <PdpRecommendations
          handle={product.handle}
          organizationId={context.organizationId}
          currency={context.currency}
        />
      </Suspense>
    </>
  );
}
