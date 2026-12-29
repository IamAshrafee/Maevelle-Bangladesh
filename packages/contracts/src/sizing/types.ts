export type SizingUnit = 'inch' | 'cm' | 'mm' | 'm';

export type MeasurementBasis = 'GARMENT' | 'BODY' | 'PRODUCT';

export type GuideStatus = 'ACTIVE' | 'ARCHIVED';

export type GuidePublicationState = 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED_CHANGES';

export type GuideVersionStatus = 'DRAFT' | 'PUBLISHED';

export type GuideSectionMode = 'PER_SIZE' | 'FIXED';

export type GuideColumnType = 'MEASURE' | 'LABEL';

export type ProductSizeGuideMode = 'INHERIT' | 'CUSTOM' | 'NONE';

export type ProductFitFeedback = 'RUNS_SMALL' | 'TRUE_TO_SIZE' | 'RUNS_LARGE';

export interface GuideCellValue {
  readonly exact?: string;
  readonly min?: string;
  readonly max?: string;
  readonly text?: string;
  readonly isApproximate?: boolean;
}

export interface GuideColumn {
  readonly id: string;
  readonly name: string;
  readonly type: GuideColumnType;
  readonly unit?: SizingUnit;
  readonly howToMeasure?: string;
}

export interface GuideRow {
  readonly id: string;
  readonly label: string;
  readonly aliases?: readonly string[];
  readonly cells: Record<string, GuideCellValue>;
}

export interface GuideSection {
  readonly id: string;
  readonly title: string;
  readonly mode: GuideSectionMode;
  readonly note?: string;
  readonly columns: readonly GuideColumn[];
  readonly rows: readonly GuideRow[];
}

export interface SizeGuideContent {
  readonly sections: readonly GuideSection[];
}

export interface SizeGuideVersionSummaryDto {
  readonly id: string;
  readonly versionNumber: number;
  readonly status: GuideVersionStatus;
  readonly lockVersion: number;
  readonly fitNotes: string | null;
  readonly instructions: string | null;
  readonly sectionCount: number;
  readonly rowCount: number;
  readonly publishedAt: string | null;
  readonly publishedByName: string | null;
  readonly createdAt: string;
}

export interface SizeGuideVersionDetailDto {
  readonly id: string;
  readonly versionNumber: number;
  readonly status: GuideVersionStatus;
  readonly lockVersion: number;
  readonly fitNotes: string | null;
  readonly instructions: string | null;
  readonly content: SizeGuideContent;
  readonly publishedAt: string | null;
  readonly publishedByName: string | null;
  readonly createdAt: string;
}

export interface SizeGuideSummaryV2Dto {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly status: GuideStatus;
  readonly measurementBasis: MeasurementBasis;
  readonly defaultUnit: SizingUnit;
  readonly diagramMediaId: string | null;
  readonly diagramImageUrl: string | null;
  readonly publicationState: GuidePublicationState;
  readonly sectionCount: number;
  readonly sizeSummary: string;
  readonly productCount: number;
  readonly categoryCount: number;
  readonly updatedAt: string;
}

export interface SizeGuideListV2Dto {
  readonly items: readonly SizeGuideSummaryV2Dto[];
  readonly pagination: {
    readonly page: number;
    readonly pageSize: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}

export interface SizeGuideDetailV2Dto {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly status: GuideStatus;
  readonly measurementBasis: MeasurementBasis;
  readonly defaultUnit: SizingUnit;
  readonly diagramMediaId: string | null;
  readonly diagramImageUrl: string | null;
  readonly publicationState: GuidePublicationState;
  readonly version: number;
  readonly currentPublishedVersion: SizeGuideVersionDetailDto | null;
  readonly draftVersion: SizeGuideVersionDetailDto | null;
  readonly history: readonly SizeGuideVersionSummaryDto[];
  readonly directProductCount: number;
  readonly inheritedProductCount: number;
  readonly categoryCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SizeGuideUsageDto {
  readonly categories: readonly {
    readonly id: string;
    readonly name: string;
    readonly path: string;
    readonly expectsSizeGuide: boolean;
  }[];
  readonly products: readonly {
    readonly id: string;
    readonly title: string;
    readonly handle: string;
    readonly source: 'CUSTOM' | 'INHERITED';
    readonly categoryName: string | null;
  }[];
  readonly pagination: {
    readonly page: number;
    readonly pageSize: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}

export interface SizeGuidePublishConflictDto {
  readonly productId: string;
  readonly productTitle: string;
  readonly missingSizes: readonly string[];
  readonly ambiguousSizes: readonly string[];
}

export interface SizeGuidePublishPreviewV2Dto {
  readonly guideId: string;
  readonly draftVersionId: string;
  readonly draftLockVersion: number;
  readonly draftVersionNumber: number;
  readonly currentPublishedVersionNumber: number | null;
  readonly affectedCategories: number;
  readonly affectedProducts: number;
  readonly addedRows: number;
  readonly removedRows: number;
  readonly changedSections: number;
  readonly guidanceChanged: boolean;
  readonly validationErrors: readonly string[];
  readonly conflicts: readonly SizeGuidePublishConflictDto[];
  readonly totalConflictProducts: number;
}

export interface SizeGuideArchiveImpactDto {
  readonly guideId: string;
  readonly guideName: string;
  readonly categoryCount: number;
  readonly directProductCount: number;
  readonly inheritedProductCount: number;
  readonly categories: readonly { readonly id: string; readonly name: string }[];
  readonly products: readonly { readonly id: string; readonly title: string }[];
}

export interface CategorySizingDefaultRowDto {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly parentCategoryId: string | null;
  readonly depth: number;
  readonly expectsSizeGuide: boolean;
  readonly defaultSizeGuideId: string | null;
  readonly defaultSizeGuideName: string | null;
  readonly defaultSizeGuideStatus: GuideStatus | null;
  readonly defaultSizeGuidePublished: boolean;
  readonly effectiveGuideId: string | null;
  readonly effectiveGuideName: string | null;
  readonly inheritedFromCategoryId: string | null;
  readonly inheritedFromCategoryName: string | null;
  readonly productCount: number;
}

export type SizingAttentionIssueCode =
  | 'MISSING_GUIDE'
  | 'UNMATCHED_SIZE'
  | 'AMBIGUOUS_MATCH'
  | 'UNPUBLISHED_CHANGES'
  | 'EMPTY_SECTION';

export interface SizingAttentionItemV2Dto {
  readonly id: string;
  readonly code: SizingAttentionIssueCode;
  readonly severity: 'BLOCKING' | 'WARNING';
  readonly resourceType: 'PRODUCT' | 'GUIDE' | 'CATEGORY';
  readonly resourceId: string;
  readonly resourceLabel: string;
  readonly message: string;
  readonly actionLabel: string;
  readonly actionHref: string;
  readonly updatedAt: string;
}

export interface SizingAttentionListV2Dto {
  readonly items: readonly SizingAttentionItemV2Dto[];
  readonly totalItems: number;
  readonly pagination: {
    readonly page: number;
    readonly pageSize: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}

export interface ProductSizeMatchItemDto {
  readonly optionValueId: string;
  readonly label: string;
  readonly status: 'MATCHED' | 'MISSING_IN_GUIDE' | 'AMBIGUOUS';
  readonly matchedRowIds: readonly string[];
  readonly matchedRowLabels: readonly string[];
}

export interface ProductSizeGuideSummaryDto {
  readonly productId: string;
  readonly sizeGuideMode: ProductSizeGuideMode;
  readonly sizeGuideId: string | null;
  readonly sizeOptionAxisId: string | null;
  readonly detectedSizeAxisId: string | null;
  readonly detectedSizeAxisName: string | null;
  readonly availableAxes: readonly {
    readonly id: string;
    readonly name: string;
    readonly valueCount: number;
  }[];
  readonly fitFeedback: ProductFitFeedback | null;
  readonly modelNote: string | null;
  readonly effectiveSource: 'CUSTOM' | 'CATEGORY' | 'NONE';
  readonly effectiveCategoryId: string | null;
  readonly effectiveCategoryName: string | null;
  readonly effectiveGuideId: string | null;
  readonly effectiveGuideName: string | null;
  readonly effectiveGuidePublished: boolean;
  readonly expectsSizeGuide: boolean;
  readonly totalSizes: number;
  readonly matchedSizes: number;
  readonly missingSizes: readonly string[];
  readonly ambiguousSizes: readonly string[];
  readonly matches: readonly ProductSizeMatchItemDto[];
}

export interface PublicGuideRowV2Dto {
  readonly id: string;
  readonly label: string;
  readonly productOptionValueId: string | null;
  readonly matchStatus: 'MATCHED' | 'UNCARRIED' | 'FIXED';
  readonly cells: Record<string, GuideCellValue>;
}

export interface PublicGuideSectionV2Dto {
  readonly id: string;
  readonly title: string;
  readonly mode: GuideSectionMode;
  readonly note: string | null;
  readonly columns: readonly GuideColumn[];
  readonly rows: readonly PublicGuideRowV2Dto[];
}

export interface PublicSizeGuideV2Dto {
  readonly id: string;
  readonly name: string;
  readonly versionNumber: number;
  readonly measurementBasis: MeasurementBasis;
  readonly defaultUnit: SizingUnit;
  readonly diagramImageUrl: string | null;
  readonly fitNotes: string | null;
  readonly instructions: string | null;
  readonly productFitFeedback: ProductFitFeedback | null;
  readonly productModelNote: string | null;
  readonly matchedOptionAxisId: string | null;
  readonly sections: readonly PublicGuideSectionV2Dto[];
}

export interface CreateSizeGuideV2Input {
  readonly name: string;
  readonly description?: string | null;
  readonly measurementBasis: MeasurementBasis;
  readonly defaultUnit: SizingUnit;
  readonly templateId?: string | null;
  readonly diagramMediaId?: string | null;
  readonly fitNotes?: string | null;
  readonly instructions?: string | null;
  readonly content?: SizeGuideContent;
  readonly idempotencyKey?: string;
}

export interface UpdateSizeGuideV2Input {
  readonly name?: string;
  readonly description?: string | null;
  readonly measurementBasis?: MeasurementBasis;
  readonly defaultUnit?: SizingUnit;
  readonly diagramMediaId?: string | null;
  readonly expectedHeadVersion?: number;
  readonly expectedDraftLockVersion?: number;
  readonly fitNotes?: string | null;
  readonly instructions?: string | null;
  readonly content?: SizeGuideContent;
}

export interface UpdateProductSizeGuideInput {
  readonly sizeGuideMode: ProductSizeGuideMode;
  readonly sizeGuideId?: string | null;
  readonly sizeOptionAxisId?: string | null;
  readonly fitFeedback?: ProductFitFeedback | null;
  readonly modelNote?: string | null;
}

export interface UpdateCategorySizingDefaultInput {
  readonly expectsSizeGuide?: boolean;
  readonly defaultSizeGuideId?: string | null;
}
