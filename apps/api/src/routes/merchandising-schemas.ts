import { Type } from 'typebox';
import { merchandisingLimits, storefrontDiscoveryLimits } from '@maevelle/contracts';

export const merchandisingId = Type.String({
  pattern: '^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$',
});

export const collectionHandle = Type.String({
  maxLength: merchandisingLimits.handle,
  pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
});

const text = (maxLength: number) =>
  Type.String({ minLength: 1, maxLength, pattern: '^[^\\u0000-\\u001f\\u007f]+$' });
const description = Type.Union([
  Type.String({ maxLength: merchandisingLimits.description, pattern: '^[^\\u0000]*$' }),
  Type.Null(),
]);
const version = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER - 1 });
export const publicationBody = Type.Object({ version }, { additionalProperties: false });
export const collectionStatus = Type.Union([Type.Literal('ACTIVE'), Type.Literal('INACTIVE')]);

const metadata = {
  name: text(merchandisingLimits.title),
  handle: collectionHandle,
  description: Type.Optional(description),
  position: Type.Optional(Type.Integer({ minimum: 0, maximum: 2147483647 })),
  status: Type.Optional(collectionStatus),
};
export const collectionBody = Type.Object(metadata, { additionalProperties: false });
export const collectionPatch = Type.Object(
  {
    ...metadata,
    name: Type.Optional(metadata.name),
    handle: Type.Optional(metadata.handle),
    version,
  },
  { additionalProperties: false, minProperties: 2 },
);

const productIds = (maxItems: number) =>
  Type.Array(merchandisingId, { maxItems, uniqueItems: true });

export const productsBody = (maxItems: number) =>
  Type.Object(
    {
      version,
      productIds: productIds(maxItems),
    },
    { additionalProperties: false },
  );

export const homepageBody = Type.Object(
  {
    version,
    sections: Type.Array(
      Type.Object(
        {
          id: merchandisingId,
          title: text(merchandisingLimits.title),
          description: Type.Optional(description),
          enabled: Type.Boolean(),
          productLimit: Type.Integer({ minimum: 1, maximum: merchandisingLimits.sectionProducts }),
          source: Type.Union([
            Type.Object({ type: Type.Literal('COLLECTION'), collectionId: merchandisingId }),
            Type.Object({
              type: Type.Literal('AUTOMATIC'),
              source: Type.Union([Type.Literal('NEW_ARRIVALS'), Type.Literal('SALE')]),
            }),
            Type.Object({
              type: Type.Literal('FEATURED'),
              productIds: productIds(merchandisingLimits.featuredProducts),
            }),
          ]),
        },
        { additionalProperties: false },
      ),
      { maxItems: merchandisingLimits.homepageSections },
    ),
  },
  { additionalProperties: false },
);

export const merchandisingPage = {
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: storefrontDiscoveryLimits.page })),
  pageSize: Type.Optional(
    Type.Integer({ minimum: 1, maximum: storefrontDiscoveryLimits.pageSize }),
  ),
};
