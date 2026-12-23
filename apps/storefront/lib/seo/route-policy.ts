export type StorefrontRouteKind =
  | 'HOME'
  | 'SHOP'
  | 'CATEGORY_INDEX'
  | 'CATEGORY'
  | 'COLLECTION_INDEX'
  | 'COLLECTION'
  | 'NEW_ARRIVALS'
  | 'SALE'
  | 'PRODUCT'
  | 'SEARCH'
  | 'CART'
  | 'WISHLIST'
  | 'SHARED_WISHLIST'
  | 'SHOPPER_ACCOUNT'
  | 'CHECKOUT'
  | 'ORDER_CONFIRMATION'
  | 'ORDER_TRACKING'
  | 'REVIEW_SUBMISSION'
  | 'DESIGN_SYSTEM'
  | 'POLICY';

export interface StorefrontSeoPolicy {
  readonly index: boolean;
  readonly follow: boolean;
  readonly includeInSitemap: boolean;
  readonly canonical: 'SELF' | 'PARENT_PRODUCT' | 'NONE';
  readonly structuredData: readonly ('BREADCRUMB' | 'PRODUCT' | 'FAQ')[];
}

export const storefrontSeoPolicy: Readonly<Record<StorefrontRouteKind, StorefrontSeoPolicy>> = {
  HOME: {
    index: false,
    follow: true,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  SHOP: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: ['BREADCRUMB'],
  },
  CATEGORY_INDEX: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: ['BREADCRUMB'],
  },
  CATEGORY: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: ['BREADCRUMB'],
  },
  COLLECTION_INDEX: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: ['BREADCRUMB'],
  },
  COLLECTION: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: ['BREADCRUMB'],
  },
  NEW_ARRIVALS: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: ['BREADCRUMB'],
  },
  SALE: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: ['BREADCRUMB'],
  },
  PRODUCT: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'PARENT_PRODUCT',
    structuredData: ['BREADCRUMB', 'PRODUCT', 'FAQ'],
  },
  SEARCH: {
    index: false,
    follow: true,
    includeInSitemap: false,
    canonical: 'SELF',
    structuredData: [],
  },
  CART: {
    index: false,
    follow: true,
    includeInSitemap: false,
    canonical: 'SELF',
    structuredData: [],
  },
  WISHLIST: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  SHARED_WISHLIST: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  SHOPPER_ACCOUNT: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  CHECKOUT: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  ORDER_CONFIRMATION: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  ORDER_TRACKING: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  REVIEW_SUBMISSION: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  DESIGN_SYSTEM: {
    index: false,
    follow: false,
    includeInSitemap: false,
    canonical: 'NONE',
    structuredData: [],
  },
  POLICY: {
    index: true,
    follow: true,
    includeInSitemap: true,
    canonical: 'SELF',
    structuredData: [],
  },
};
