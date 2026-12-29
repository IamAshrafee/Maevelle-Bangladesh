export type ShopperReturnReasonCode =
  | 'WRONG_SIZE'
  | 'DAMAGED_ON_ARRIVAL'
  | 'DEFECTIVE'
  | 'WRONG_ITEM_SENT'
  | 'QUALITY_NOT_EXPECTED'
  | 'CUSTOMER_CHANGED_MIND'
  | 'OTHER';

export type ShopperReturnResolution = 'EXCHANGE' | 'REFUND' | 'STORE_CREDIT';

export type ShopperReturnOriginChannel = 'ADMIN' | 'STOREFRONT_ACCOUNT';

export type ShopperReturnIneligibilityReason =
  | 'ORDER_CANCELLED'
  | 'NOT_DELIVERED'
  | 'WINDOW_EXPIRED'
  | 'ALREADY_REQUESTED';

export interface ShopperReturnExchangeOptionDto {
  readonly variantId: string;
  readonly sku: string;
  readonly label: string;
  readonly inStock: boolean;
}

export interface ShopperReturnEligibilityLineDto {
  readonly orderLineId: string;
  readonly productId: string | null;
  readonly productHandle: string | null;
  readonly currentVariantId: string | null;
  readonly title: string;
  readonly variantLabel: string | null;
  readonly thumbnailUrl: string | null;
  readonly deliveredQuantity: number;
  readonly reservedQuantity: number;
  readonly eligibleQuantity: number;
  readonly exchangeOptions: readonly ShopperReturnExchangeOptionDto[];
}

export interface ShopperReturnEligibilityDto {
  readonly eligible: boolean;
  readonly windowDays: number;
  readonly windowEndsAt: string | null;
  readonly reason: ShopperReturnIneligibilityReason | null;
  readonly lines: readonly ShopperReturnEligibilityLineDto[];
}

export interface ShopperCreateReturnLineInput {
  readonly orderLineId: string;
  readonly quantity: number;
  readonly requestedVariantId?: string | null;
}

export interface ShopperCreateReturnRequestDto {
  readonly orderId: string;
  readonly reasonCode: ShopperReturnReasonCode;
  readonly preferredResolution: ShopperReturnResolution;
  readonly customerNote?: string | null;
  readonly lines: readonly ShopperCreateReturnLineInput[];
}

export interface ShopperCreateReturnResponseDto {
  readonly id: string;
  readonly returnNumber: string;
}
