export type ReturnCaseType = 'CUSTOMER_RETURN' | 'RTO';

export type ReturnCaseStatus = 'OPEN' | 'RESOLVED' | 'CANCELLED';

export type ReturnAuthStatus =
  'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'PARTIALLY_APPROVED' | 'REJECTED';

export type ReturnTransportStatus =
  'NOT_STARTED' | 'EXPECTED' | 'IN_TRANSIT' | 'ARRIVED' | 'LOST' | 'CANCELLED';

export type ReturnReceiptStatus =
  'NOT_RECEIVED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'DISCREPANCY';

export type ReturnInspectionStatus =
  'NOT_REQUIRED' | 'PENDING' | 'PARTIALLY_INSPECTED' | 'COMPLETED';

export type ReturnCommercialResolutionStatus =
  'PENDING' | 'NO_REFUND_REQUIRED' | 'REFUND_PENDING' | 'REFUND_COMPLETED' | 'OTHER_RESOLUTION';

export type ReturnReasonCode =
  | 'CUSTOMER_CHANGED_MIND'
  | 'WRONG_ITEM_SENT'
  | 'WRONG_SIZE'
  | 'DAMAGED_ON_ARRIVAL'
  | 'DEFECTIVE'
  | 'QUALITY_NOT_EXPECTED'
  | 'DELIVERY_REFUSED'
  | 'CUSTOMER_UNAVAILABLE'
  | 'ADDRESS_ISSUE'
  | 'COURIER_FAILURE'
  | 'ORDER_CANCELLED_IN_TRANSIT'
  | 'OTHER';

export type ReturnOperationalQueue =
  'ALL' | 'AWAITING_AUTH' | 'IN_TRANSIT' | 'AWAITING_RECEIPT' | 'AWAITING_INSPECTION' | 'RESOLVED';

export interface ReturnCaseListItem {
  readonly id: string;
  readonly return_number: string;
  readonly case_type: ReturnCaseType;
  readonly case_status: ReturnCaseStatus;
  readonly authorization_status: ReturnAuthStatus;
  readonly transport_status: ReturnTransportStatus;
  readonly receipt_status: ReturnReceiptStatus;
  readonly inspection_status: ReturnInspectionStatus;
  readonly commercial_resolution_status: ReturnCommercialResolutionStatus;
  readonly version: string;
  readonly created_at: string;
  readonly order_id: string;
  readonly order_number: string;
  readonly order_display_reference?: string | null;
  readonly customer_name: string | null;
  readonly customer_phone: string | null;
  readonly reason_code: string;
  readonly origin_channel?: 'ADMIN' | 'STOREFRONT_ACCOUNT';
  readonly preferred_resolution?: 'EXCHANGE' | 'REFUND' | 'STORE_CREDIT';
}

export interface ReturnInspectionDto {
  readonly id: string;
  readonly return_receipt_line_id: string;
  readonly quantity: string;
  readonly outcome: 'SELLABLE' | 'DAMAGED' | 'QUARANTINE' | 'REJECTED_RETURN';
  readonly notes: string | null;
  readonly inspected_at: string;
  readonly sku?: string | null | undefined;
  readonly product_title?: string | null | undefined;
}

export interface ReturnCaseDetailItem extends ReturnCaseListItem {
  readonly reason_text: string | null;
  readonly customer_note?: string | null | undefined;
  readonly customer_email?: string | null | undefined;
  readonly authorized_at: string | null;
  readonly resolved_at: string | null;
  readonly cancelled_at: string | null;
  readonly rejection_reason: string | null;
  readonly cancellation_reason: string | null;
  readonly delivery_id: string | null;
  readonly lines: readonly {
    readonly id: string;
    readonly order_line_id: string;
    readonly fulfillment_line_id: string | null;
    readonly delivery_line_id: string | null;
    readonly requested_quantity: string;
    readonly authorized_quantity: string;
    readonly received_quantity: string;
    readonly unit_price?: string | null | undefined;
    readonly sku: string;
    readonly product_title: string;
    readonly requested_variant_id?: string | null | undefined;
    readonly requested_variant_label?: string | null | undefined;
  }[];
  readonly receipts: readonly {
    readonly id: string;
    readonly receipt_number: string;
    readonly status: string;
    readonly posted_at: string;
    readonly location_name?: string | null | undefined;
  }[];
  readonly receiptLines: readonly {
    readonly id: string;
    readonly receipt_number: string;
    readonly version: string;
    readonly sku: string;
    readonly product_title?: string | null | undefined;
    readonly quantity: string;
    readonly inspected_quantity: string;
    readonly condition_code: string;
  }[];
  readonly inspections?: readonly ReturnInspectionDto[];
  readonly reverseShipments: readonly {
    readonly id: string;
    readonly shipment_number: string;
    readonly provider_code: string;
    readonly status: string;
    readonly tracking_reference: string | null;
    readonly external_consignment_id?: string | null | undefined;
    readonly shipped_at?: string | null | undefined;
    readonly arrived_at?: string | null | undefined;
    readonly created_at: string;
  }[];
  readonly refunds: readonly {
    readonly id: string;
    readonly refund_id: string;
    readonly created_at: string;
    readonly refund_number?: string | null | undefined;
    readonly amount?: string | null | undefined;
    readonly currency_code?: string | null | undefined;
    readonly refund_status?: string | null | undefined;
  }[];
  readonly cogsRecovery?: {
    readonly total_cost: string;
    readonly currency_code: string;
  } | null;
}

export interface ReturnsSummaryDto {
  readonly totalCustomerReturns: number;
  readonly totalRto: number;
  readonly openCases: number;
  readonly awaitingAuth: number;
  readonly inTransit: number;
  readonly awaitingReceipt: number;
  readonly awaitingInspection: number;
  readonly resolvedCases: number;
}

export function formatReturnReason(code: string): string {
  switch (code) {
    case 'CUSTOMER_CHANGED_MIND':
      return 'Customer Changed Mind';
    case 'WRONG_ITEM_SENT':
      return 'Wrong Item Sent';
    case 'WRONG_SIZE':
      return 'Wrong Size / Fit Issue';
    case 'DAMAGED_ON_ARRIVAL':
      return 'Damaged on Arrival';
    case 'DEFECTIVE':
      return 'Defective / Quality Problem';
    case 'QUALITY_NOT_EXPECTED':
      return 'Quality Below Expectation';
    case 'DELIVERY_REFUSED':
      return 'Customer Refused at Doorstep';
    case 'CUSTOMER_UNAVAILABLE':
      return 'Customer Phone Unreachable';
    case 'ADDRESS_ISSUE':
      return 'Incorrect Delivery Address';
    case 'COURIER_FAILURE':
      return 'Courier Delivery Failure';
    case 'ORDER_CANCELLED_IN_TRANSIT':
      return 'Cancelled While in Transit';
    case 'OTHER':
      return 'Other Reason';
    default:
      return code.replace(/_/g, ' ');
  }
}

export function getReturnReasonDescription(code: string): string {
  switch (code) {
    case 'CUSTOMER_CHANGED_MIND':
      return 'Buyer decided they no longer need or want the ordered item.';
    case 'WRONG_ITEM_SENT':
      return 'Fulfillment error: mismatched variant, color, or different product dispatched.';
    case 'WRONG_SIZE':
      return 'Product sizing or measurement did not fit customer expectation.';
    case 'DAMAGED_ON_ARRIVAL':
      return 'Item packaging or product suffered physical impact damage in courier transit.';
    case 'DEFECTIVE':
      return 'Factory flaw, stitching error, zipper malfunction, or electronic fault.';
    case 'QUALITY_NOT_EXPECTED':
      return 'Material feel or fabric weight differed from online catalog preview.';
    case 'DELIVERY_REFUSED':
      return 'Customer explicitly declined package acceptance upon courier doorstep arrival.';
    case 'CUSTOMER_UNAVAILABLE':
      return 'Courier attempted multiple calls and visits but customer could not be reached.';
    case 'ADDRESS_ISSUE':
      return 'Road, sector, or house number could not be located in delivery zone.';
    case 'COURIER_FAILURE':
      return 'Logistics provider delay, lost parcel, or dispatch capacity breakdown.';
    case 'ORDER_CANCELLED_IN_TRANSIT':
      return 'Buyer cancelled order via customer support while parcel was with courier.';
    default:
      return 'Customer or courier recorded return reason.';
  }
}
