import type {
  ShopperCreateReturnRequestDto,
  ShopperCreateReturnResponseDto,
  ShopperReturnEligibilityDto,
  ShopperReturnReasonCode,
  ShopperReturnResolution,
} from '@maevelle/contracts';
import { requestWithDeadline } from '@/lib/api/client/deadline';

const base = '/api/storefront/v1/account';

export const returnReasonOptions: readonly {
  readonly value: ShopperReturnReasonCode;
  readonly label: string;
}[] = [
  { value: 'WRONG_SIZE', label: 'Wrong size / fit issue' },
  { value: 'DAMAGED_ON_ARRIVAL', label: 'Damaged on arrival' },
  { value: 'DEFECTIVE', label: 'Defective item' },
  { value: 'WRONG_ITEM_SENT', label: 'Wrong item received' },
  { value: 'QUALITY_NOT_EXPECTED', label: 'Quality not as expected' },
  { value: 'CUSTOMER_CHANGED_MIND', label: 'Changed my mind' },
  { value: 'OTHER', label: 'Other reason' },
];

export const returnResolutionOptions: readonly {
  readonly value: ShopperReturnResolution;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    value: 'EXCHANGE',
    label: 'Exchange for another size / option',
    description: 'Fastest option when your preferred size is in stock.',
  },
  {
    value: 'REFUND',
    label: 'Refund',
    description: 'Reviewed after the item arrives and passes inspection.',
  },
  {
    value: 'STORE_CREDIT',
    label: 'Store credit',
    description: 'Use toward your next Maevelle order.',
  },
];

export function formatResolutionLabel(value?: ShopperReturnResolution | string | null): string {
  if (value === 'EXCHANGE') return 'Exchange';
  if (value === 'STORE_CREDIT') return 'Store credit';
  if (value === 'REFUND') return 'Refund';
  return '';
}

export function getShopperReturnEligibility(
  partition: string,
  orderId: string,
  signal: AbortSignal,
): Promise<ShopperReturnEligibilityDto> {
  return requestWithDeadline<ShopperReturnEligibilityDto>(
    `${base}/orders/${encodeURIComponent(orderId)}/return-eligibility`,
    {
      cache: 'no-store',
      signal,
      headers: { 'x-shopper-partition': partition },
    },
  );
}

export function submitShopperReturnRequest(
  partition: string,
  payload: ShopperCreateReturnRequestDto,
  idempotencyKey: string,
): Promise<ShopperCreateReturnResponseDto> {
  return requestWithDeadline<ShopperCreateReturnResponseDto>(`${base}/returns`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'content-type': 'application/json',
      'x-shopper-partition': partition,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
}

export function cancelShopperReturnRequest(
  partition: string,
  returnCaseId: string,
  expectedVersion: number,
  reason?: string,
): Promise<{ id: string; status: 'CANCELLED' }> {
  return requestWithDeadline<{ id: string; status: 'CANCELLED' }>(
    `${base}/returns/${encodeURIComponent(returnCaseId)}/cancel`,
    {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'x-shopper-partition': partition,
      },
      body: JSON.stringify({
        expectedVersion,
        ...(reason?.trim() ? { reason: reason.trim() } : {}),
      }),
    },
  );
}
