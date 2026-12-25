import type { StorefrontProductDto } from '@maevelle/contracts';
import {
  extractAttributionParams,
  formatNormalizedHref,
  mergeSearchParams,
} from '@/lib/navigation/url-state';

const VARIANT_UUID_PATTERN = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;

export function productHref(handle: string, variantId?: string) {
  const pathname = `/products/${encodeURIComponent(handle)}`;
  return variantId
    ? `${pathname}?${new URLSearchParams({ variant: variantId.toLowerCase() })}`
    : pathname;
}

export function resolveInitialVariant(
  product: StorefrontProductDto,
  requested: string | string[] | undefined,
) {
  if (typeof requested !== 'string' || !VARIANT_UUID_PATTERN.test(requested)) return;
  const variant = product.variants.find((item) => item.id === requested.toLowerCase());
  if (!variant || variant.optionValueIds.length !== product.options.length) return;
  if (
    !product.options.every(
      (axis) =>
        axis.values.filter((value) => variant.optionValueIds.includes(value.id)).length === 1,
    )
  )
    return;
  return variant;
}

export function matchVariantForOptions(
  product: StorefrontProductDto,
  selected: Readonly<Record<string, string>>,
) {
  if (product.options.length === 0) return undefined;
  const allSelected = product.options.every((axis) => Boolean(selected[axis.id]));
  if (!allSelected) return undefined;
  return product.variants.find((variant) =>
    product.options.every((axis) => variant.optionValueIds.includes(selected[axis.id]!)),
  );
}

/**
 * Builds the canonical, shareable PDP URL reflecting the selected variant while
 * stripping malformed/unknown parameters and preserving attribution params and `#hash`.
 */
export function buildPdpVariantUrl(
  pathname: string,
  currentSearch: string,
  variantId: string | undefined,
  hash = '',
): string {
  const primary = new URLSearchParams();
  if (variantId && VARIANT_UUID_PATTERN.test(variantId)) {
    primary.set('variant', variantId.toLowerCase());
  }
  const attribution = extractAttributionParams(currentSearch);
  return formatNormalizedHref(pathname, mergeSearchParams(primary, attribution), hash);
}

export function initialVariantOptions(
  product: StorefrontProductDto,
  variantId: string | undefined,
) {
  const variant = resolveInitialVariant(product, variantId);
  return Object.fromEntries(
    product.options.flatMap((axis) => {
      const value = axis.values.find((item) => variant?.optionValueIds.includes(item.id));
      return value ? [[axis.id, value.id]] : [];
    }),
  );
}
