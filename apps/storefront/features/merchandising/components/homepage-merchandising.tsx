import Link from 'next/link';
import { Suspense } from 'react';

import { storefrontDiscoveryLimits, type PublicHomepageSectionDto } from '@maevelle/contracts';
import { ProductGrid } from '@/features/catalog/components/product-grid';
import { listPublicCollections, loadReconciledHomepage } from '@/lib/api/server/merchandising';

function sectionEyebrow(source: PublicHomepageSectionDto['source']) {
  switch (source.type) {
    case 'AUTOMATIC':
      return source.source === 'NEW_ARRIVALS'
        ? 'Just in'
        : source.source === 'SALE'
          ? 'Special offers'
          : 'Merchandising';
    case 'COLLECTION':
      return 'Curated edit';
    case 'FEATURED':
      return 'Featured selection';
  }
}

function sectionViewAll(source: PublicHomepageSectionDto['source']): string | null {
  switch (source.type) {
    case 'AUTOMATIC':
      if (source.source === 'NEW_ARRIVALS') {
        return '/new-arrivals';
      }
      if (source.source === 'SALE') {
        return '/sale';
      }
      return null;
    case 'COLLECTION':
      return '/collections';
    case 'FEATURED':
      return '/shop';
  }
}

function ViewAll({ href }: { readonly href: string }) {
  return (
    <Link href={href}>
      View all <span aria-hidden="true">&rarr;</span>
    </Link>
  );
}

async function CollectionViewAll({
  collectionId,
  collections,
}: {
  readonly collectionId: string;
  readonly collections: Promise<ReadonlyMap<string, string>>;
}) {
  const handle = (await collections).get(collectionId);
  return <ViewAll href={handle ? `/collections/${encodeURIComponent(handle)}` : '/collections'} />;
}

export async function HomepageMerchandising() {
  const reconciled = await loadReconciledHomepage().catch(() => null);

  if (!reconciled) {
    return null;
  }

  // Fallback layout: backward-compatible New Arrivals section.
  if (reconciled.fallback) {
    const products = reconciled.sections[0]?.products ?? [];
    return (
      <section className="home-section shell wide">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Just in</p>
            <h2>New arrivals</h2>
          </div>
          <ViewAll href="/shop?sort=NEWEST" />
        </div>
        {products.length ? (
          <ProductGrid
            items={products}
            tracking={{
              gridId: 'home-product-grid-fallback',
              listId: 'home:fallback-new-arrivals',
              listName: 'New Arrivals',
              viewKey: 'fallback',
            }}
          />
        ) : (
          <p className="text-body-md text-on-surface-variant">No new arrivals to show.</p>
        )}
      </section>
    );
  }

  const visibleSections = reconciled.sections.filter(({ products }) => products.length > 0);
  const hasCollectionSource = visibleSections.some(
    ({ section }) => section.source.type === 'COLLECTION',
  );
  const collections = hasCollectionSource
    ? listPublicCollections(1, storefrontDiscoveryLimits.pageSize)
        .then(({ items }) => new Map(items.map(({ id, handle }) => [id, handle])))
        .catch(() => new Map<string, string>())
    : null;

  return (
    <>
      {visibleSections.map(({ section, products }, sectionIndex) => {
        const viewAll = sectionViewAll(section.source);

        return (
          <section key={section.id} className="home-section shell wide">
            <div className="section-heading">
              <div>
                <p className="eyebrow">{sectionEyebrow(section.source)}</p>
                <h2>{section.title}</h2>
                {section.description && (
                  <p className="section-intro mt-1 text-body-md text-on-surface-variant">
                    {section.description}
                  </p>
                )}
              </div>
              {section.source.type === 'COLLECTION' && collections ? (
                <Suspense fallback={<ViewAll href="/collections" />}>
                  <CollectionViewAll
                    collectionId={section.source.collectionId}
                    collections={collections}
                  />
                </Suspense>
              ) : (
                viewAll && <ViewAll href={viewAll} />
              )}
            </div>
            <ProductGrid
              items={products}
              eagerFirstImage={sectionIndex === 0}
              tracking={{
                gridId: `home-product-grid-${section.id}`,
                listId: `home:${section.id}`,
                listName: section.title,
                viewKey: JSON.stringify([reconciled.publication?.version, section.source]),
              }}
            />
          </section>
        );
      })}
    </>
  );
}
