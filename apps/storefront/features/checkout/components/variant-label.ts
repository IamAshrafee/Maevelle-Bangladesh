import type { StorefrontProductDto } from '@maevelle/contracts';

/** Resolves selected option values (e.g. "Black · M") from public catalog data. */
export function resolveVariantOptionLabel(
  product: StorefrontProductDto | undefined,
  variantId: string,
): string | null {
  if (!product) return null;
  const variant = product.variants.find((item) => item.id === variantId);
  if (!variant || !variant.optionValueIds.length) return null;
  const labels: string[] = [];
  for (const option of product.options) {
    const match = option.values.find((value) => variant.optionValueIds.includes(value.id));
    if (match?.label) labels.push(match.label);
  }
  return labels.length > 0 ? labels.join(' · ') : null;
}
