import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';

import { ProductReviews } from '@/components/product-reviews';
import { StorefrontQueryProvider } from '@/lib/query/provider';
import { ProductPageClient } from '@/components/product-page-client';
import { publicMediaPath } from '@/lib/media/url';
import { absoluteStorefrontUrl } from '@/lib/seo/url';
import { breadcrumbJsonLd, faqJsonLd, productJsonLd, safeJsonLd } from '@/lib/seo/structured-data';
import {
  loadPublicCategories,
  loadPublicProduct,
  loadPublicProductReviews,
  loadPublicSizeGuide,
  loadPublicStorefrontContext,
} from '@/lib/api/server/catalog';
import { buildProductBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { PdpRecommendations } from '@/features/pdp/pdp-recommendations';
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
    new URL(publicMediaPath(asset.id, 'pdp'), canonical).toString(),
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
  const [context, product, selectedParameters] = await Promise.all([
    loadPublicStorefrontContext(),
    loadPublicProduct(handle),
    searchParams,
  ]);
  if (!product) notFound();
  const initialVariant = resolveInitialVariant(product, selectedParameters.variant);
  if (product.handle !== handle) permanentRedirect(productHref(product.handle, initialVariant?.id));

  const [reviewsData, sizeGuide, categories] = await Promise.all([
    loadPublicProductReviews(product.id, context.organizationId),
    loadPublicSizeGuide(product.handle, context.organizationId),
    categoriesRequest,
  ]);

  const canonical = absoluteStorefrontUrl(`/products/${encodeURIComponent(product.handle)}`);

  const publishedReviewsForSeo = reviewsData?.page.reviews.map((r) => ({
    authorName: r.publicDisplayName,
    rating: r.rating,
    title: r.title,
    body: r.body,
    datePublished: r.submittedAt,
  }));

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
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(productJsonLd(product, canonical, publishedReviewsForSeo)),
        }}
      />
      {product.faqs.length > 0 ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd(product.faqs)) }}
        />
      ) : null}
      <script
        type="application/ld+json"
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
      <StorefrontQueryProvider key={`${context.organizationId}:${product.id}`}>
        <ProductReviews
          productId={product.id}
          organizationId={context.organizationId}
          seed={reviewsData}
          fallbackSummary={product.ratingSummary}
        />
      </StorefrontQueryProvider>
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
