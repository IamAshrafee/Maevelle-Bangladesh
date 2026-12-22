import 'server-only';

import { cache } from 'react';

import type {
  CollectionDiscoveryDto,
  MerchandisingPageDto,
  MerchandisingPublicationDto,
  PublicCollectionDto,
  PublicCollectionResolutionDto,
  PublicHomepageMerchandisingDto,
  PublicHomepageProductsDto,
  PublicHomepageSectionDto,
  StorefrontDiscoveryCardDto,
  StorefrontDiscoveryResultDto,
} from '@maevelle/contracts';

import { catalogParameters, type CatalogQuery } from '@/features/catalog/search-params';
import { requestStorefrontApi, StorefrontApiError } from '@/lib/api/server/http';

const publicMerchandisingCache = {
  cache: 'force-cache' as const,
  next: { revalidate: 60, tags: ['storefront:merchandising'] },
};

export const listPublicCollections = cache(
  async (page = 1, pageSize = 24): Promise<MerchandisingPageDto<PublicCollectionDto>> => {
    const parameters = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    return requestStorefrontApi<MerchandisingPageDto<PublicCollectionDto>>(
      `/storefront/v1/collections?${parameters}`,
      publicMerchandisingCache,
    );
  },
);

export const resolvePublicCollection = cache(
  async (handle: string): Promise<PublicCollectionResolutionDto | null> => {
    try {
      return await requestStorefrontApi<PublicCollectionResolutionDto>(
        `/storefront/v1/collections/${encodeURIComponent(handle)}`,
        publicMerchandisingCache,
      );
    } catch (error) {
      if (error instanceof StorefrontApiError && error.status === 404) return null;
      throw error;
    }
  },
);

export async function searchPublicCollection(
  handle: string,
  query: CatalogQuery,
): Promise<CollectionDiscoveryDto | null> {
  const parameters = catalogParameters(query);
  try {
    return await requestStorefrontApi<CollectionDiscoveryDto>(
      `/storefront/v1/collections/${encodeURIComponent(handle)}/products?${parameters}`,
      publicMerchandisingCache,
    );
  } catch (error) {
    if (error instanceof StorefrontApiError && error.status === 404) return null;
    throw error;
  }
}

export async function searchAutomaticSource(
  source: 'new-arrivals' | 'sale',
  query: CatalogQuery,
): Promise<StorefrontDiscoveryResultDto> {
  const parameters = catalogParameters(query);
  return requestStorefrontApi<StorefrontDiscoveryResultDto>(
    `/storefront/v1/merchandising/sources/${encodeURIComponent(source)}?${parameters}`,
    publicMerchandisingCache,
  );
}

export async function loadPublicHomepageLayout(): Promise<PublicHomepageMerchandisingDto> {
  return requestStorefrontApi<PublicHomepageMerchandisingDto>(
    '/storefront/v1/merchandising/homepage',
    publicMerchandisingCache,
  );
}

export async function loadPublicHomepageSectionProducts(
  sectionId: string,
): Promise<PublicHomepageProductsDto | null> {
  try {
    return await requestStorefrontApi<PublicHomepageProductsDto>(
      `/storefront/v1/merchandising/homepage/sections/${encodeURIComponent(sectionId)}/products`,
      publicMerchandisingCache,
    );
  } catch (error) {
    if (error instanceof StorefrontApiError && error.status === 404) return null;
    throw error;
  }
}

export interface ReconciledHomepageSection {
  readonly section: PublicHomepageSectionDto;
  readonly products: readonly StorefrontDiscoveryCardDto[];
}

export interface ReconciledHomepage {
  readonly fallback: boolean;
  readonly publication: MerchandisingPublicationDto | null;
  readonly sections: readonly ReconciledHomepageSection[];
}

const homepageSectionConcurrency = 3;

async function readHomepageRevision(
  previousResults: Map<string, PublicHomepageProductsDto>,
  retrying: boolean,
): Promise<ReconciledHomepage | null> {
  const layout = await loadPublicHomepageLayout();
  const version = layout.publication?.version;
  const sections: ReconciledHomepageSection[] = [];
  let nextIndex = 0;
  let revisionChanged = false;

  async function loadSections() {
    while (!revisionChanged && nextIndex < layout.sections.length) {
      const index = nextIndex++;
      const section = layout.sections[index]!;
      const previous = previousResults.get(section.id);
      const data =
        previous && previous.publication?.version === version
          ? previous
          : await loadPublicHomepageSectionProducts(section.id);

      if (data) previousResults.set(section.id, data);
      // A collection can be withdrawn independently of the homepage revision.
      if (!data && retrying && !layout.fallback) continue;
      if (!data || data.publication?.version !== version) {
        revisionChanged = true;
        return;
      }

      sections[index] = { section, products: data.items };
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(homepageSectionConcurrency, layout.sections.length) },
      loadSections,
    ),
  );
  if (revisionChanged) return null;
  return {
    fallback: layout.fallback,
    publication: layout.publication,
    sections: sections.filter(Boolean),
  };
}

export async function loadReconciledHomepage(): Promise<ReconciledHomepage> {
  // Keep products local to this render. A retry can reuse responses already on the new revision.
  const sectionResults = new Map<string, PublicHomepageProductsDto>();
  const result =
    (await readHomepageRevision(sectionResults, false)) ??
    (await readHomepageRevision(sectionResults, true));
  if (!result) throw new Error('Homepage publication changed during reconciliation.');
  return result;
}
