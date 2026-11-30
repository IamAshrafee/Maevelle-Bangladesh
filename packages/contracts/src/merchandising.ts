import type {
  StorefrontDiscoveryCardDto,
  StorefrontDiscoveryResultDto,
} from './storefront-discovery.js';

export const merchandisingLimits = {
  collectionProducts: 500,
  featuredProducts: 50,
  homepageSections: 12,
  sectionProducts: 24,
  handle: 160,
  title: 160,
  description: 1000,
} as const;

export const automaticMerchandisingSources = ['NEW_ARRIVALS', 'SALE'] as const;
export type AutomaticMerchandisingSource = (typeof automaticMerchandisingSources)[number];

export interface MerchandisingVersionInput {
  readonly version: number;
}

export interface MerchandisingPublicationDto {
  readonly version: number;
  readonly publishedAt: string;
}

export interface MerchandisingDraftDto {
  readonly version: number;
  readonly publication: MerchandisingPublicationDto | null;
}

export interface CollectionMetadataInput {
  readonly name: string;
  readonly handle: string;
  readonly description?: string | null;
  readonly position?: number;
  readonly status?: 'ACTIVE' | 'INACTIVE';
}

export interface CollectionMetadataPatch
  extends Partial<CollectionMetadataInput>, MerchandisingVersionInput {}

export interface MerchandisingProductsInput extends MerchandisingVersionInput {
  readonly productIds: readonly string[];
}

export interface CollectionSummaryDto extends MerchandisingDraftDto {
  readonly id: string;
  readonly name: string;
  readonly handle: string;
  readonly description: string | null;
  readonly position: number;
  readonly status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  readonly productCount: number;
  readonly updatedAt: string;
}

export interface CollectionDetailDto extends CollectionSummaryDto {
  readonly items: readonly { productId: string; position: number; title: string }[];
  readonly membershipPagination: MerchandisingPageDto<never>['pagination'];
}

export interface PublicCollectionDto {
  readonly id: string;
  readonly handle: string;
  readonly name: string;
  readonly description: string | null;
  readonly position: number;
  readonly publication: MerchandisingPublicationDto;
}

export interface PublicCollectionResolutionDto {
  readonly collection: PublicCollectionDto;
  readonly redirectedFrom: string | null;
}

export interface CollectionDiscoveryDto extends StorefrontDiscoveryResultDto {
  readonly collection: PublicCollectionResolutionDto;
}

export interface MerchandisingPageDto<T> {
  readonly items: readonly T[];
  readonly pagination: {
    readonly page: number;
    readonly pageSize: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}

export interface FeaturedRankingDto extends MerchandisingDraftDto {
  readonly categoryId: string | null;
  readonly productIds: readonly string[];
}

export type HomepageSourceInput =
  | { readonly type: 'COLLECTION'; readonly collectionId: string }
  | { readonly type: 'AUTOMATIC'; readonly source: AutomaticMerchandisingSource }
  | { readonly type: 'FEATURED'; readonly productIds: readonly string[] };

export interface HomepageSectionInput {
  readonly id: string;
  readonly title: string;
  readonly description?: string | null;
  readonly enabled: boolean;
  readonly productLimit: number;
  readonly source: HomepageSourceInput;
}

export interface HomepageMerchandisingInput extends MerchandisingVersionInput {
  readonly sections: readonly HomepageSectionInput[];
}

export interface HomepageMerchandisingDto extends MerchandisingDraftDto {
  readonly sections: readonly HomepageSectionInput[];
  readonly automaticSources: typeof automaticMerchandisingSources;
}

export interface PublicHomepageSectionDto {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly productLimit: number;
  readonly source:
    Exclude<HomepageSourceInput, { type: 'FEATURED' }> | { readonly type: 'FEATURED' };
}

export interface PublicHomepageMerchandisingDto {
  readonly publication: MerchandisingPublicationDto | null;
  readonly fallback: boolean;
  readonly sections: readonly PublicHomepageSectionDto[];
}

export interface PublicHomepageProductsDto {
  readonly sectionId: string;
  readonly publication: MerchandisingPublicationDto | null;
  readonly items: readonly StorefrontDiscoveryCardDto[];
}

export type ShopPreviewProductDto = Pick<
  StorefrontDiscoveryCardDto,
  'id' | 'title' | 'primaryMediaAssetId' | 'pricing' | 'available'
>;

export interface ShopRankingComparisonDto extends MerchandisingDraftDto {
  readonly issues: MerchandisingPreviewDto['issues'];
  readonly live: readonly ShopPreviewProductDto[];
  readonly draft: readonly ShopPreviewProductDto[];
}

export interface MerchandisingPreviewDto extends MerchandisingDraftDto {
  readonly sectionId?: string;
  readonly issues: readonly {
    field: string;
    code: 'INELIGIBLE_PRODUCT' | 'UNPUBLISHED_COLLECTION' | 'HIDDEN_CATEGORY';
    id: string;
  }[];
  readonly products: StorefrontDiscoveryResultDto;
}
