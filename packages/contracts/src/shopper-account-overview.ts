import type { ShopperOrderSummary } from './shopper-orders.js';

export interface ShopperAccountOverview {
  readonly shopper: {
    readonly displayName: string;
    readonly email: string;
  };
  readonly ordersCount: number;
  readonly activeOrdersCount: number;
  readonly addressesCount: number;
  readonly latestOrder: ShopperOrderSummary | null;
  readonly paymentAction: {
    readonly orderId: string;
    readonly orderNumber: string;
    readonly displayReference?: string | null;
    readonly outstanding: string;
    readonly currency: string;
    readonly deadline: string;
  } | null;
  readonly addresses: {
    readonly hasAddresses: boolean;
    readonly defaultAddress: { readonly label: string | null } | null;
  };
}
