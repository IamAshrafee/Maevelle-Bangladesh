import {
  merchandisingLimits,
  type AutomaticMerchandisingSource,
  type HomepageSectionInput,
  type HomepageSourceInput,
} from '@maevelle/contracts';

export const automaticSourceLabel: Record<AutomaticMerchandisingSource, string> = {
  NEW_ARRIVALS: 'New Arrivals',
  SALE: 'Sale',
};

export const sourceLabels = {
  COLLECTION: 'Published collection',
  AUTOMATIC: 'Automatic source',
  FEATURED: 'Featured products',
} as const;

export function newSection(
  id: string,
  automatic: AutomaticMerchandisingSource | undefined,
): HomepageSectionInput {
  return {
    id,
    title: '',
    description: null,
    enabled: true,
    productLimit: 8,
    source: automatic
      ? { type: 'AUTOMATIC', source: automatic }
      : { type: 'FEATURED', productIds: [] },
  };
}

export function selectSource(
  type: HomepageSourceInput['type'],
  automatic: AutomaticMerchandisingSource | undefined,
): HomepageSourceInput {
  if (type === 'COLLECTION') return { type, collectionId: '' };
  if (type === 'AUTOMATIC' && automatic) return { type, source: automatic };
  return { type: 'FEATURED', productIds: [] };
}

export function sourceText(
  source: HomepageSourceInput,
  names: Readonly<Record<string, string>> = {},
) {
  if (source.type === 'AUTOMATIC') return automaticSourceLabel[source.source];
  if (source.type === 'COLLECTION') return names[source.collectionId] ?? 'Collection';
  return `${source.productIds.length} featured products`;
}

type Field = 'title' | 'description' | 'productLimit' | 'source';
export type SectionErrors = Partial<Record<Field, string>>;

export function validateSections(
  sections: readonly HomepageSectionInput[],
  automatic: readonly AutomaticMerchandisingSource[],
) {
  const errors: Record<string, SectionErrors> = {};
  for (const section of sections) {
    const fields: SectionErrors = {};
    if (!section.title.trim() || section.title.trim().length > merchandisingLimits.title)
      fields.title = 'Enter a title of up to 160 characters.';
    if ((section.description?.length ?? 0) > merchandisingLimits.description)
      fields.description = 'Use up to 1,000 characters.';
    if (
      !Number.isInteger(section.productLimit) ||
      section.productLimit < 1 ||
      section.productLimit > merchandisingLimits.sectionProducts
    ) {
      fields.productLimit = 'Enter a product limit from 1 to 24.';
    }
    if (section.source.type === 'COLLECTION' && !section.source.collectionId)
      fields.source = 'Choose a collection.';
    if (section.source.type === 'AUTOMATIC' && !automatic.includes(section.source.source))
      fields.source = 'Choose a supported automatic source.';
    if (
      section.source.type === 'FEATURED' &&
      section.source.productIds.length > merchandisingLimits.featuredProducts
    )
      fields.source = 'Choose no more than 50 products.';
    if (Object.keys(fields).length) errors[section.id] = fields;
  }
  return errors;
}
