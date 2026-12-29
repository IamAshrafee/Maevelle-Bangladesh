import type {
  CatalogCategoryChoiceDto,
  CatalogColorDto,
  CatalogProductTypeDefinitionDto,
  CatalogVocabularyItemDto,
  SizeGuideSummaryDto,
  WarehouseLocationDto,
} from '@maevelle/contracts';
import type { VariantAcquisitionCost } from './utils/pricing';

export interface SizingReferenceData {
  readonly systems: readonly {
    readonly id: string;
    readonly sizingDomainId: string;
    readonly name: string;
    readonly status: 'ACTIVE' | 'ARCHIVED';
  }[];
  readonly sizeDefinitions: readonly {
    readonly id: string;
    readonly sizeSystemId: string;
    readonly code: string;
    readonly label: string;
    readonly sortOrder: number;
  }[];
}

export interface OptionValueState {
  readonly id: string; // clientRef or existing id
  readonly label: string;
  readonly isPrimary?: boolean;
  readonly colorId?: string | null;
  readonly colorHex?: string | null;
  readonly sizeDefinitionId?: string | null;
}

export interface OptionAxisState {
  readonly id: string; // clientRef or existing id
  readonly name: string;
  readonly isVisual: boolean;
  readonly values: readonly OptionValueState[];
}

export interface VariantStockEntry {
  locationId: string;
  locationName?: string;
  quantity: string;
}

export interface VariantMatrixRow {
  readonly id: string; // clientRef
  enabled: boolean;
  title: string;
  optionSelections: readonly {
    readonly axisName: string;
    readonly valueDisplay: string;
    readonly valueRef?: string;
  }[];
  sku: string;
  barcode: string;
  priceAmount: string;
  compareAtAmount: string;
  costAmount: string; // backward compat
  estimatedCostAmount: string;
  /** Receipt-backed supply cost. Display-only: Catalog must not overwrite Costing history. */
  latestAcquisitionCost?: VariantAcquisitionCost | null;
  initialStock: VariantStockEntry[];
  primaryColorId: string | null;
  weightValue: string;
  weightUnit: 'G' | 'KG' | 'OZ' | 'LB';
  lengthValue: string;
  widthValue: string;
  heightValue: string;
  dimensionUnit: 'MM' | 'CM' | 'IN';
}

export interface StagedMediaItem {
  readonly id: string;
  readonly file?: File | undefined;
  previewUrl: string;
  assetId?: string | undefined;
  isPrimary: boolean;
  role?: 'GALLERY' | 'THUMBNAIL' | 'COLOR_GALLERY' | 'SIZE_DIAGRAM' | undefined;
  variantId?: string | null | undefined;
  optionValueId?: string | null | undefined;
  variantRef?: string | null | undefined;
  optionValueRef?: string | null | undefined;
  position?: number | undefined;
  altText: string;
  isUploading: boolean;
  pendingImport?: boolean;
  uploadProgress?: number | undefined;
  processingStage?: 'UPLOADING' | 'PROCESSING' | undefined;
  error?: string | undefined;
}

export interface MediaCardScopeOption {
  readonly id: string;
  readonly label: string;
  readonly groupLabel?: string | undefined;
  readonly type: 'GENERAL' | 'COLOR' | 'VARIANT';
  readonly optionValueId?: string | undefined;
  readonly optionValueRef?: string | undefined;
  readonly variantId?: string | undefined;
  readonly variantRef?: string | undefined;
  readonly isPrimary?: boolean | undefined;
  readonly colorHex?: string | null | undefined;
}

export interface ShippingPreset {
  readonly label: string;
  readonly description: string;
  readonly weightValue: string;
  readonly weightUnit: 'G' | 'KG';
  readonly length: string;
  readonly width: string;
  readonly height: string;
  readonly dimensionUnit: 'CM';
}

export interface FaqEntry {
  readonly id: string;
  question: string;
  answer: string;
}

export interface InfoHighlightEntry {
  readonly id: string;
  label: string;
  value: string;
}

export interface InformationGroupEntry {
  readonly id: string;
  title: string;
  items: InfoHighlightEntry[];
}

export interface ReadinessChecklistItem {
  readonly id: string;
  readonly label: string;
  readonly isComplete: boolean;
}

export type ProductGuideOption = Pick<
  SizeGuideSummaryDto,
  'id' | 'name' | 'status' | 'sizingDomainId' | 'sizeSystemId' | 'hasPublishedRevision'
>;

export interface ProductCreatorReferences {
  readonly types: readonly CatalogProductTypeDefinitionDto[];
  readonly categories: readonly CatalogCategoryChoiceDto[];
  readonly colors: readonly CatalogColorDto[];
  readonly tags: readonly CatalogVocabularyItemDto[];
  readonly occasions: readonly CatalogVocabularyItemDto[];
  readonly collections: readonly CatalogVocabularyItemDto[];
  readonly sizingData: SizingReferenceData;
  readonly sizeGuides: readonly ProductGuideOption[];
  readonly locations: readonly WarehouseLocationDto[];
}

export interface ReferenceLoadingStates {
  readonly types: boolean;
  readonly categories: boolean;
  readonly colors: boolean;
  readonly sizing: boolean;
  readonly sizeGuides: boolean;
  readonly locations: boolean;
  readonly workspace: boolean;
}

export interface ReferenceErrors {
  readonly types?: string | null;
  readonly categories?: string | null;
  readonly colors?: string | null;
  readonly sizing?: string | null;
  readonly sizeGuides?: string | null;
  readonly locations?: string | null;
  readonly workspace?: string | null;
}

export interface ProductCreatorDraft {
  readonly timestamp: number;
  readonly requestId?: string;
  readonly baseVersion?: number;
  readonly handleLocked?: boolean;
  readonly sizeGuideSettings?: import('@maevelle/contracts/sizing').UpdateProductSizeGuideInput;
  readonly mediaItems?: readonly StagedMediaItem[];
  readonly title: string;
  readonly handle: string;
  readonly productTypeId: string;
  readonly description: string;
  readonly selectedCategoryIds: readonly string[];
  readonly primaryCategoryId: string;
  readonly selectedTagIds: readonly string[];
  readonly selectedOccasionIds: readonly string[];
  readonly selectedCollectionIds: readonly string[];
  readonly sizeSystemId: string;
  readonly sizeGuideId: string;
  readonly sizingGuideSource: 'CATEGORY' | 'DIRECT' | 'NONE';
  readonly noGuideReason: string;
  readonly attributeValues: Record<string, string | boolean | null>;
  readonly variantMode: 'simple' | 'variants';
  readonly priceAmount: string;
  readonly compareAtAmount: string;
  readonly costAmount: string;
  readonly estimatedCostAmount: string;
  readonly initialStock: VariantStockEntry[];
  readonly sku: string;
  readonly barcode: string;
  readonly optionAxes: readonly OptionAxisState[];
  readonly matrixRows: readonly VariantMatrixRow[];
  readonly weightValue: string;
  readonly weightUnit: 'G' | 'KG';
  readonly lengthValue: string;
  readonly widthValue: string;
  readonly heightValue: string;
  readonly dimensionUnit: 'CM' | 'MM' | 'IN';
  readonly seoTitle: string;
  readonly seoDescription: string;
  readonly informationGroups?: readonly InformationGroupEntry[];
  /** Backward-compatible local draft field from the flat highlights editor. */
  readonly highlights?: readonly InfoHighlightEntry[];
  readonly faqs: readonly FaqEntry[];
}
