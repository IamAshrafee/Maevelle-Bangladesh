export type ShopperReviewModerationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ShopperPendingReviewItemDto {
  readonly orderLineId: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly displayReference: string | null;
  readonly placedAt: string;
  readonly deliveredAt: string | null;
  readonly productId: string;
  readonly productHandle: string | null;
  readonly productTitle: string;
  readonly variantLabel: string | null;
  readonly thumbnailUrl: string | null;
}

export interface ShopperOrderLineReviewStateDto {
  readonly orderLineId: string;
  readonly productId: string;
  readonly isDeliveredOrDispatched: boolean;
  readonly isEligible: boolean;
  readonly reviewSubmitted: boolean;
  readonly reviewId: string | null;
  readonly reviewRating: number | null;
  readonly reviewStatus: ShopperReviewModerationStatus | null;
}

export interface ShopperProductPurchaseContextDto {
  readonly hasPurchased: boolean;
  readonly latestOrder: {
    readonly id: string;
    readonly number: string;
    readonly displayReference: string | null;
    readonly placedAt: string;
    readonly orderLineId: string;
    readonly isDeliveredOrDispatched: boolean;
  } | null;
  readonly canReview: boolean;
  readonly existingReviewId: string | null;
  readonly reviewStatus: ShopperReviewModerationStatus | null;
}

export interface ShopperReviewAccessResponseDto {
  readonly organizationId: string;
  readonly accessToken: string;
  readonly expiresAt: string;
}
