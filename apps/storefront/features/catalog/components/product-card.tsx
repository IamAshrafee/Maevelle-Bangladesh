import { compareMoneyAmounts, type StorefrontDiscoveryCardDto } from '@maevelle/contracts';

import { ProductCard as CommerceProductCard } from '@/components/commerce/product-card';
import { publicMediaPath } from '@/lib/media/url';
import { productHref } from '@/features/pdp/variant-selection';

export function ProductCard({
  item,
  eagerImage,
}: {
  readonly item: StorefrontDiscoveryCardDto;
  readonly eagerImage: boolean;
}) {
  const imageUrl = item.primaryMediaAssetId
    ? publicMediaPath(item.primaryMediaAssetId, 'card', item.primaryMediaVersions?.card)
    : '';
  const secondaryImageUrl = item.secondaryMediaAssetId
    ? publicMediaPath(item.secondaryMediaAssetId, 'card', item.secondaryMediaVersions?.card)
    : undefined;
  const secondaryImageSourceSet =
    item.secondaryMediaAssetId && secondaryImageUrl
      ? `${publicMediaPath(item.secondaryMediaAssetId, 'thumbnail', item.secondaryMediaVersions?.thumbnail)} 320w, ${secondaryImageUrl} 640w`
      : undefined;

  const rating =
    item.averageRating && item.reviewCount > 0
      ? {
          score: Number(item.averageRating),
          count: item.reviewCount,
        }
      : undefined;

  return (
    <CommerceProductCard
      href={productHref(
        item.handle,
        item.representative.optionValueIds.length ? item.representative.variantId : undefined,
      )}
      id={item.id}
      imageAlt={item.primaryMediaAlt ?? undefined}
      imageUrl={imageUrl}
      imageSourceSet={
        item.primaryMediaAssetId
          ? `${publicMediaPath(item.primaryMediaAssetId, 'thumbnail', item.primaryMediaVersions?.thumbnail)} 320w, ${imageUrl} 640w`
          : undefined
      }
      imageSizes="(min-width: 80rem) 300px, (min-width: 48rem) 31vw, 46vw"
      eagerImage={eagerImage}
      isSoldOut={!item.available}
      soldOutLabel={item.pricing ? 'Sold out' : 'Unavailable'}
      price={item.pricing?.amount ?? null}
      currency={item.pricing?.currency}
      originalPrice={item.pricing?.compareAtAmount ?? undefined}
      badge={item.pricing?.onSale ? 'Sale' : undefined}
      badgeType="sale"
      pricePrefix={
        item.pricing &&
        compareMoneyAmounts(item.pricing.rangeMinimum, item.pricing.rangeMaximum) < 0
          ? 'From'
          : undefined
      }
      rating={rating}
      secondaryImageUrl={secondaryImageUrl}
      secondaryImageSourceSet={secondaryImageSourceSet}
      title={item.title}
      variantLabel={item.representative.matchingOptions
        ?.map(({ name, value }) => `${name} ${value}`)
        .join(' · ')}
    />
  );
}
