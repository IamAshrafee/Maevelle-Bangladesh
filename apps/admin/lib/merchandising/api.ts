import type {
  CatalogCategoryChoiceDto,
  CatalogProductWorklistDto,
  CatalogProductWorkspaceDto,
  CollectionDetailDto,
  CollectionMetadataInput,
  CollectionMetadataPatch,
  CollectionSummaryDto,
  FeaturedRankingDto,
  HomepageMerchandisingDto,
  HomepageMerchandisingInput,
  MerchandisingPageDto,
  MerchandisingPreviewDto,
  MerchandisingProductsInput,
  ShopRankingComparisonDto,
} from '@maevelle/contracts';
import { catalogData } from '@/lib/catalog/api';
import { loadCompleteMembership } from './membership';

export type ReleaseAction = 'publish' | 'unpublish' | 'archive';
type Query = Record<string, string | number | undefined>;

function withQuery(path: string, query: Query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.size ? `${path}?${params}` : path;
}

const prefix = '/admin/catalog/merchandising';

export function merchandisingApi(organizationId: string) {
  function get<T>(path: string, signal?: AbortSignal) {
    return catalogData<T>(path, {
      headers: { 'x-organization-id': organizationId },
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
        : AbortSignal.timeout(15_000),
    });
  }
  function write<T>(path: string, method: 'POST' | 'PATCH' | 'PUT', body: object) {
    return catalogData<T>(prefix + path, {
      method,
      body: JSON.stringify(body),
      headers: { 'x-organization-id': organizationId },
      signal: AbortSignal.timeout(20_000),
    });
  }
  const collectionPath = (id: string) => `/collections/${encodeURIComponent(id)}`;
  const rankingPath = (categoryId?: string, suffix = '') =>
    withQuery(`/ranking${suffix}`, { categoryId });

  return {
    collections(query: Query, signal?: AbortSignal) {
      return get<MerchandisingPageDto<CollectionSummaryDto>>(
        withQuery(prefix + '/collections', query),
        signal,
      );
    },
    collectionDetail(id: string, signal?: AbortSignal) {
      return get<CollectionDetailDto>(prefix + collectionPath(id), signal);
    },
    collection(id: string, signal?: AbortSignal) {
      return loadCompleteMembership((memberPage) =>
        get<CollectionDetailDto>(withQuery(prefix + collectionPath(id), { memberPage }), signal),
      );
    },
    createCollection(body: CollectionMetadataInput) {
      return write<CollectionDetailDto>('/collections', 'POST', body);
    },
    updateCollection(id: string, body: CollectionMetadataPatch) {
      return write<CollectionDetailDto>(collectionPath(id), 'PATCH', body);
    },
    saveMembers(id: string, body: MerchandisingProductsInput) {
      return write<CollectionDetailDto>(collectionPath(id) + '/products', 'PUT', body);
    },
    releaseCollection(id: string, action: ReleaseAction, version: number) {
      return write<CollectionDetailDto>(collectionPath(id) + '/' + action, 'POST', { version });
    },
    previewCollection(id: string, page: number, signal: AbortSignal) {
      return get<MerchandisingPreviewDto>(
        withQuery(prefix + collectionPath(id) + '/preview', { page, pageSize: 12 }),
        signal,
      );
    },
    productSearch(query: Query, signal: AbortSignal) {
      return get<CatalogProductWorklistDto>(
        withQuery('/admin/catalog/product-work-items', {
          ...query,
          pageSize: 12,
          sort: 'TITLE_ASC',
        }),
        signal,
      );
    },
    product(id: string, signal: AbortSignal) {
      return get<CatalogProductWorkspaceDto>(
        `/admin/catalog/products/${encodeURIComponent(id)}`,
        signal,
      );
    },
    categories(signal: AbortSignal) {
      return get<readonly CatalogCategoryChoiceDto[]>('/admin/catalog/categories', signal);
    },
    ranking(categoryId?: string, signal?: AbortSignal) {
      return get<FeaturedRankingDto>(prefix + rankingPath(categoryId), signal);
    },
    saveRanking(categoryId: string | undefined, body: MerchandisingProductsInput) {
      return write<FeaturedRankingDto>(rankingPath(categoryId), 'PUT', body);
    },
    releaseRanking(
      categoryId: string | undefined,
      action: Exclude<ReleaseAction, 'archive'>,
      version: number,
    ) {
      return write<FeaturedRankingDto>(rankingPath(categoryId, '/' + action), 'POST', { version });
    },
    previewRanking(categoryId: string | undefined, page: number, signal: AbortSignal) {
      return get<MerchandisingPreviewDto>(
        withQuery(prefix + '/ranking/preview', { categoryId, page, pageSize: 12 }),
        signal,
      );
    },
    compareShopRanking(signal: AbortSignal) {
      return get<ShopRankingComparisonDto>(prefix + '/ranking/shop-comparison', signal);
    },
    homepage(signal?: AbortSignal) {
      return get<HomepageMerchandisingDto>(prefix + '/homepage', signal);
    },
    saveHomepage(body: HomepageMerchandisingInput) {
      return write<HomepageMerchandisingDto>('/homepage', 'PUT', body);
    },
    releaseHomepage(action: Exclude<ReleaseAction, 'archive'>, version: number) {
      return write<HomepageMerchandisingDto>('/homepage/' + action, 'POST', { version });
    },
    previewSection(id: string, signal: AbortSignal) {
      return get<MerchandisingPreviewDto>(
        prefix + `/homepage/sections/${encodeURIComponent(id)}/preview`,
        signal,
      );
    },
  };
}
export type MerchandisingApi = ReturnType<typeof merchandisingApi>;
