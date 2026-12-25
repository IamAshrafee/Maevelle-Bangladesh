/**
 * Builds a privacy-safe deep link to the Storefront Track Order page with only
 * the order number prefilled. Phone numbers and other personal details must
 * never be placed in notification URLs.
 */
export function buildOrderTrackingUrl(
  storefrontBaseUrl: string,
  orderNumber?: string | null,
): string {
  const base = storefrontBaseUrl.trim().replace(/\/+$/, '');
  const cleanOrderNumber = orderNumber?.trim().replace(/^#/, '') ?? '';
  const path = `${base}/orders/track`;
  if (!cleanOrderNumber) return path;
  try {
    const url = new URL(path);
    url.searchParams.set('orderNumber', cleanOrderNumber);
    return url.toString();
  } catch {
    return `${path}?orderNumber=${encodeURIComponent(cleanOrderNumber)}`;
  }
}
