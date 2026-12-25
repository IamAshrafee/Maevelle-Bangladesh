import type { ProductRatingSummaryDto } from '@maevelle/contracts';
import { ProductReviews } from '@/components/product-reviews';
import { ProductRatingSummary } from '@/components/reviews/product-rating-summary';
import { loadPublicProductReviews } from '@/lib/api/server/catalog';
import { StorefrontQueryProvider } from '@/lib/query/provider';

/**
 * Independent Tier-3 Server Component for PDP reviews so review latency
 * never blocks streaming the primary hero, pricing, options, or Add to Bag CTA.
 */
export async function PdpReviewsSection({
  productId,
  organizationId,
  fallbackSummary,
}: {
  readonly productId: string;
  readonly organizationId: string;
  readonly fallbackSummary?: ProductRatingSummaryDto | null | undefined;
}) {
  const reviewsData = await loadPublicProductReviews(productId, organizationId);

  return (
    <StorefrontQueryProvider>
      <ProductReviews
        productId={productId}
        organizationId={organizationId}
        seed={reviewsData}
        fallbackSummary={fallbackSummary}
      />
    </StorefrontQueryProvider>
  );
}

/**
 * Fixed-geometry fallback shown while the reviews RSC streams in.
 * Renders the already-known product rating summary immediately so nothing jumps.
 */
export function PdpReviewsFallback({
  summary,
}: {
  readonly summary?: ProductRatingSummaryDto | null | undefined;
}) {
  return (
    <section
      id="reviews"
      className="scroll-mt-32 bg-surface px-4 pt-8 pb-32 sm:px-6 lg:pt-16 lg:pb-16"
      aria-labelledby="product-reviews-heading"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-3 lg:gap-8 lg:border-t lg:border-border lg:pt-12">
        <h2
          id="product-reviews-heading"
          className="text-headline-md font-semibold lg:text-center lg:text-headline-lg"
        >
          Customer Reviews
        </h2>
        <div className="min-h-[12rem]">
          {summary ? <ProductRatingSummary summary={summary} /> : null}
        </div>
      </div>
    </section>
  );
}
