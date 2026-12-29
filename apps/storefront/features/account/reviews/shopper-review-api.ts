import type {
  ShopperOrderLineReviewStateDto,
  ShopperPendingReviewItemDto,
  ShopperProductPurchaseContextDto,
  ShopperReviewAccessResponseDto,
  ShopperReviewModerationStatus,
} from '@maevelle/contracts';
import { requestWithDeadline } from '@/lib/api/client/deadline';

const base = '/api/storefront/v1/account';

export function listPendingReviews(
  partition: string,
  signal: AbortSignal,
  limit = 3,
): Promise<readonly ShopperPendingReviewItemDto[]> {
  return requestWithDeadline<readonly ShopperPendingReviewItemDto[]>(
    `${base}/reviews/pending?limit=${limit}`,
    {
      cache: 'no-store',
      signal,
      headers: { 'x-shopper-partition': partition },
    },
  );
}

export function getOrderReviewState(
  partition: string,
  orderId: string,
  signal: AbortSignal,
): Promise<readonly ShopperOrderLineReviewStateDto[]> {
  return requestWithDeadline<readonly ShopperOrderLineReviewStateDto[]>(
    `${base}/orders/${encodeURIComponent(orderId)}/review-state`,
    {
      cache: 'no-store',
      signal,
      headers: { 'x-shopper-partition': partition },
    },
  );
}

export function getProductPurchaseContext(
  partition: string,
  productId: string,
  signal: AbortSignal,
): Promise<ShopperProductPurchaseContextDto> {
  return requestWithDeadline<ShopperProductPurchaseContextDto>(
    `${base}/products/${encodeURIComponent(productId)}/purchase-context`,
    {
      cache: 'no-store',
      signal,
      headers: { 'x-shopper-partition': partition },
    },
  );
}

export function requestShopperReviewAccess(
  partition: string,
  orderLineId: string,
): Promise<ShopperReviewAccessResponseDto> {
  return requestWithDeadline<ShopperReviewAccessResponseDto>(`${base}/reviews/access`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'content-type': 'application/json',
      'x-shopper-partition': partition,
    },
    body: JSON.stringify({ orderLineId }),
  });
}

export function buildReviewSubmitHref(access: ShopperReviewAccessResponseDto): string {
  const params = new URLSearchParams({
    organizationId: access.organizationId,
    token: access.accessToken,
  });
  return `/reviews/submit?${params.toString()}`;
}

export function reviewModerationLabel(status: ShopperReviewModerationStatus | null): string {
  if (status === 'APPROVED') return 'Published';
  if (status === 'PENDING') return 'Pending review';
  if (status === 'REJECTED') return 'Not published';
  return 'Reviewed';
}
