import type { StorefrontProductDto } from '@maevelle/contracts';

export function productHref(handle: string, variantId?: string) {
  const pathname = `/products/${encodeURIComponent(handle)}`;
  return variantId ? `${pathname}?${new URLSearchParams({ variant: variantId })}` : pathname;
}

export function resolveInitialVariant(
  product: StorefrontProductDto,
  requested: string | string[] | undefined,
) {
  if (
    typeof requested !== 'string' ||
    !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu.test(requested)
  )
    return;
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
