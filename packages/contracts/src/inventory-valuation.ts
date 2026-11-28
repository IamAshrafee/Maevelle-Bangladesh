export interface InventoryValuationPositionDto {
  readonly positionId: string;
  readonly inventoryItemId: string;
  readonly sku: string;
  readonly productTitle: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly condition: string;
  readonly onHandQuantity: string;
  readonly valuedQuantity: string;
  readonly unvaluedQuantity: string;
  readonly excessValuedQuantity: string;
}

export interface InventoryValuationQueueDto {
  readonly items: readonly InventoryValuationPositionDto[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalCount: number;
}

export interface InventoryValuationSourceDto {
  readonly id: string;
  readonly transactionId: string;
  readonly transactionNumber: string | null;
  readonly reasonCode: string;
  readonly occurredAt: string;
  readonly originalQuantity: string;
  readonly tracedOnHandQuantity: string | null;
  readonly originalLocationName: string;
}

export interface InventoryValuationDetailDto {
  readonly position: InventoryValuationPositionDto;
  readonly sources: readonly InventoryValuationSourceDto[];
  readonly sourceCount: number;
  readonly tracedPendingQuantity: string;
  readonly unattributedPendingQuantity: string;
  readonly postings: readonly PostedInventoryValuationDto[];
  readonly historicalSources: readonly HistoricalStockCostSourceDto[];
  readonly historicalReviews: readonly HistoricalStockCostReviewDto[];
}

export interface HistoricalStockCostSourceDto {
  readonly sourceId: string;
  readonly transactionId: string;
  readonly soldQuantity: string;
  readonly writtenOffQuantity: string;
  readonly pendingSourceQuantity?: string;
}

export interface HistoricalStockCostReviewDto {
  readonly id: string;
  readonly sourceId: string | null;
  readonly valuationId: string | null;
  readonly historicalPostingId?: string | null;
  readonly status: 'OPEN' | 'ACCOUNTING_RECORDED' | 'DISMISSED';
  readonly proposedTotal: string;
  readonly currency: string;
  readonly evidenceReference: string;
  readonly reason: string;
  readonly accountingReference: string | null;
  readonly accountingPeriod: string | null;
  readonly decisionNote: string | null;
  readonly postingId?: string | null;
  readonly evidenceSnapshot:
    | {
        readonly soldQuantity: string;
        readonly writtenOffQuantity: string;
        readonly sourceQuantity?: string;
      }
    | { readonly originalQuantity: string; readonly originalTotal: string };
}

export interface HistoricalCostPostingInputDto {
  readonly reportingPeriod: string;
  readonly treatment: 'CURRENT_PERIOD_EVIDENCE' | 'PRIOR_PERIOD_CORRECTION';
  readonly decisionNote: string;
  readonly confirmZeroValue?: boolean;
}

export interface HistoricalCostPostingPreviewDto {
  readonly revision: string;
  readonly kind: 'VALUE_SOURCE' | 'CORRECT_VALUATION';
  readonly quantity: string;
  readonly previousTotal: string;
  readonly proposedTotal: string;
  readonly change: string;
  readonly currency: string;
  readonly effects: readonly {
    readonly category: 'ON_HAND' | 'IN_TRANSIT' | 'DISPATCHED' | 'DELIVERED' | 'WRITTEN_OFF';
    readonly quantity: string;
    readonly amount: string;
  }[];
}

export interface HistoricalCostPostingDto extends HistoricalCostPostingPreviewDto {
  readonly id: string;
  readonly reportingPeriod: string;
  readonly treatment: HistoricalCostPostingInputDto['treatment'];
  readonly postedAt: string;
  readonly verificationRunId: string;
}

export interface CostingJournalDto {
  readonly items: readonly {
    readonly id: string;
    readonly positionId: string;
    readonly sku: string;
    readonly reference: string;
    readonly period: string;
    readonly occurredAt: string;
    readonly currency: string;
    readonly amount: string;
    readonly description: string;
    readonly verificationStatus: string | null;
    readonly verificationTarget?: {
      readonly kind: 'HISTORICAL' | 'VALUATION';
      readonly id: string;
    } | null;
    readonly effects: HistoricalCostPostingPreviewDto['effects'];
  }[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalCount: number;
}

export type InventoryValuationEvidenceType =
  'SUPPLIER_INVOICE' | 'OPENING_STOCK_SCHEDULE' | 'DOCUMENTED_ACQUISITION_COST';

export interface InventoryValuationInputDto {
  readonly sourceId: string;
  readonly quantity: string;
  readonly amount: string;
  readonly amountKind: 'UNIT' | 'TOTAL';
  readonly evidenceType: InventoryValuationEvidenceType;
  readonly evidenceReference: string;
  readonly evidenceDate: string;
}

export interface InventoryValuationPreviewDto {
  readonly revision: string;
  readonly quantity: string;
  readonly totalCost: string;
  readonly currency: string;
  readonly onHandQuantity: string;
  readonly remainingUnvaluedQuantity: string;
}

export interface PostedInventoryValuationDto {
  readonly id: string;
  readonly quantity: string;
  readonly totalCost: string;
  readonly currency: string;
  readonly evidenceReference: string;
  readonly postedAt: string;
  readonly verificationStatus: string;
  readonly corrections?: readonly InventoryValuationCorrectionDto[];
  readonly correctionEligible?: boolean;
}

export type InventoryValuationPostingOutcomeDto =
  | { readonly status: 'POSTED'; readonly valuation: PostedInventoryValuationDto }
  | { readonly status: 'ABANDONED' | 'UNKNOWN' };

export interface InventoryValuationCorrectionInputDto {
  readonly correctedTotal: string;
  readonly evidenceReference: string;
  readonly reason: string;
}

export interface InventoryValuationCorrectionPreviewDto {
  readonly revision: string;
  readonly previousTotal: string;
  readonly correctedTotal: string;
  readonly currency: string;
}

export interface InventoryValuationCorrectionDto extends Omit<
  InventoryValuationCorrectionPreviewDto,
  'revision'
> {
  readonly id: string;
  readonly reason: string;
  readonly postedAt: string;
  readonly evidenceReference: string;
}
