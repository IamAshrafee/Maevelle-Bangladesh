export interface StorefrontCategoryDto {
  readonly id: string;
  readonly name: string;
  readonly handle: string;
  readonly path: string;
  readonly parentId: string | null;
  readonly depth: number;
}

export type StorefrontSearchSortDto = 'RELEVANCE' | 'NEWEST' | 'PRICE_ASC' | 'PRICE_DESC';
export type StorefrontAvailabilityFilterDto = 'IN_STOCK' | 'OUT_OF_STOCK';

export interface StorefrontSearchItemDto {
  readonly id: string;
  readonly handle: string;
  readonly title: string;
  readonly description: string | null;
  readonly minimumPrice: string | null;
  readonly currency: string | null;
  readonly available: boolean;
  readonly rank: number;
  readonly primaryMediaAssetId: string | null;
  readonly secondaryMediaAssetId: string | null;
  readonly averageRating: string | null;
  readonly reviewCount: number;
}

export interface StorefrontSearchResultDto {
  readonly items: readonly StorefrontSearchItemDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly filters: {
    readonly minimumPrice: string | null;
    readonly maximumPrice: string | null;
    readonly availability: readonly StorefrontAvailabilityFilterDto[];
  };
}

export const storefrontDiscoveryLimits = {
  defaultPageSize: 24,
  pageSize: 48,
  page: 500,
  queryLength: 120,
  facetGroups: 8,
  facetSelections: 32,
  facetValueLength: 120,
  pathLength: 2048,
} as const;

export interface StorefrontSearchSuggestionDto {
  readonly id: string;
  readonly handle: string;
  readonly title: string;
}

export const storefrontSuggestionLimit = 6;

export function normalizeStorefrontSearchTerm(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

export type StorefrontDiscoverySortDto = StorefrontSearchSortDto | 'RECOMMENDED';

export interface StorefrontCategoryResolutionDto {
  readonly category: StorefrontCategoryDto;
  readonly ancestors: readonly StorefrontCategoryDto[];
  readonly children: readonly StorefrontCategoryDto[];
  readonly redirectedFrom: string | null;
}

export interface StorefrontDiscoveryCardDto extends StorefrontSearchItemDto {
  readonly representative: {
    readonly variantId: string;
    readonly optionValueIds: readonly string[];
    readonly matchingOptions?: readonly { name: string; value: string }[];
  };
  readonly primaryMediaAlt?: string | null;
  readonly primaryMediaVersions?: Readonly<Partial<Record<'thumbnail' | 'card' | 'pdp' | 'zoom', string>>>;
  readonly secondaryMediaVersions?: Readonly<Partial<Record<'thumbnail' | 'card' | 'pdp' | 'zoom', string>>>;
  readonly pricing: {
    readonly amount: string;
    readonly compareAtAmount: string | null;
    readonly rangeMinimum: string;
    readonly rangeMaximum: string;
    readonly currency: string;
    readonly onSale: boolean;
  } | null;
}

export interface StorefrontDiscoverySelectionDto {
  readonly key: string;
  readonly values: readonly string[];
}

export interface StorefrontDiscoveryFacetDto {
  readonly key: string;
  readonly label: string;
  readonly options: readonly { value: string; label: string; count: number }[];
}

export interface StorefrontDiscoveryResultDto extends StorefrontSearchResultDto {
  readonly items: readonly StorefrontDiscoveryCardDto[];
  readonly filters: StorefrontSearchResultDto['filters'] & {
    readonly availabilityCounts: Readonly<Record<StorefrontAvailabilityFilterDto, number>>;
  };
  readonly category: StorefrontCategoryResolutionDto | null;
  readonly pagination: {
    readonly totalPages: number;
    readonly nextPage: number | null;
    readonly previousPage: number | null;
    readonly outOfRange: boolean;
  };
  readonly applied: {
    readonly query: string | null;
    readonly sort: StorefrontDiscoverySortDto;
    readonly minimumPrice: string | null;
    readonly maximumPrice: string | null;
    readonly availability: StorefrontAvailabilityFilterDto | null;
    readonly facets: readonly StorefrontDiscoverySelectionDto[];
  };
  readonly facets: readonly StorefrontDiscoveryFacetDto[];
}
