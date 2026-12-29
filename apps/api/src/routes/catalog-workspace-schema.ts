import { Type, type TSchema } from 'typebox';

import { productSizeGuideAssignmentSchema } from './sizing-v2.js';

export const workspaceUuid = Type.String({ format: 'uuid' });
const text = Type.String();
const code = Type.String({ maxLength: 180 });
const ref = Type.String({ minLength: 1, maxLength: 256 });
const position = Type.Integer({ minimum: 0 });
const amount = Type.String({ pattern: '^\\d+(?:\\.\\d{1,6})?$' });
const policy = Type.Union([Type.Literal('DENY'), Type.Literal('CONTINUE')]);
const optionalNullable = <T extends TSchema>(type: T) =>
  Type.Optional(Type.Union([type, Type.Null()]));
const optionalIds = Type.Optional(Type.Array(workspaceUuid));

const shipping = {
  weight: optionalNullable(
    Type.Object({
      value: amount,
      unit: Type.Union([
        Type.Literal('G'),
        Type.Literal('KG'),
        Type.Literal('OZ'),
        Type.Literal('LB'),
      ]),
    }),
  ),
  dimensions: optionalNullable(
    Type.Object({
      length: amount,
      width: amount,
      height: amount,
      unit: Type.Union([Type.Literal('MM'), Type.Literal('CM'), Type.Literal('IN')]),
    }),
  ),
};
const optionFields = {
  id: Type.Optional(workspaceUuid),
  clientRef: Type.Optional(ref),
  code: Type.Optional(code),
  position: Type.Optional(position),
};
const option = Type.Object({
  ...optionFields,
  name: ref,
  isVisual: Type.Optional(Type.Boolean()),
  values: Type.Array(
    Type.Object({
      ...optionFields,
      displayValue: ref,
      colorId: optionalNullable(workspaceUuid),
      sizeDefinitionId: optionalNullable(workspaceUuid),
      isPrimary: Type.Optional(Type.Boolean()),
    }),
  ),
});
const variant = Type.Object({
  ...shipping,
  id: Type.Optional(workspaceUuid),
  clientRef: Type.Optional(ref),
  sku: Type.String({ maxLength: 120 }),
  title: optionalNullable(code),
  barcode: optionalNullable(Type.String({ maxLength: 120 })),
  barcodeSymbology: optionalNullable(
    Type.Union([Type.Literal('EAN13'), Type.Literal('CODE128'), Type.Literal('UPCA')]),
  ),
  inventoryPolicy: optionalNullable(policy),
  reorderPoint: optionalNullable(Type.Number({ minimum: 0 })),
  status: Type.Optional(Type.Union([Type.Literal('ACTIVE'), Type.Literal('ARCHIVED')])),
  optionValueIds: Type.Optional(Type.Array(ref)),
  optionSelections: Type.Optional(Type.Array(Type.Object({ axisName: ref, valueDisplay: ref }))),
  priceAmount: optionalNullable(amount),
  compareAtAmount: optionalNullable(amount),
  estimatedCostAmount: optionalNullable(amount),
  currency: Type.Optional(Type.String({ pattern: '^[A-Z]{3}$' })),
  initialStock: Type.Optional(
    Type.Array(
      Type.Object({
        locationId: workspaceUuid,
        quantity: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      }),
    ),
  ),
  primaryColorId: optionalNullable(workspaceUuid),
  associatedColorIds: optionalIds,
});
const seo = { seoTitle: optionalNullable(text), seoDescription: optionalNullable(text) };

export const workspaceWriteBody = Type.Object(
  {
    ...seo,
    title: Type.String({ minLength: 1, maxLength: 180, pattern: '\\S' }),
    handle: Type.String({ minLength: 1, maxLength: 180, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' }),
    productTypeId: workspaceUuid,
    version: Type.Optional(Type.Integer({ minimum: 1 })),
    targetStatus: Type.Optional(Type.Union([Type.Literal('DRAFT'), Type.Literal('ACTIVE')])),
    description: optionalNullable(text),
    categoryIds: optionalIds,
    primaryCategoryId: optionalNullable(workspaceUuid),
    tagIds: optionalIds,
    occasionIds: optionalIds,
    collectionIds: optionalIds,
    sizeSystemId: optionalNullable(workspaceUuid),
    sizeGuideId: optionalNullable(workspaceUuid),
    sizingGuideSource: Type.Optional(
      Type.Union([Type.Literal('CATEGORY'), Type.Literal('DIRECT'), Type.Literal('NONE')]),
    ),
    noGuideReason: optionalNullable(text),
    sizing: Type.Optional(productSizeGuideAssignmentSchema),
    inventoryPolicy: Type.Optional(policy),
    shippingProfile: Type.Optional(
      Type.Union([Type.Literal('STANDARD'), Type.Literal('FRAGILE'), Type.Literal('HEAVY')]),
    ),
    shipping: optionalNullable(Type.Object(shipping)),
    attributes: Type.Optional(
      Type.Array(
        Type.Object({
          attributeDefinitionId: workspaceUuid,
          value: Type.Unknown(),
        }),
      ),
    ),
    variants: Type.Optional(Type.Array(variant)),
    options: Type.Optional(Type.Array(option)),
    media: Type.Optional(
      Type.Array(
        Type.Object({
          id: Type.Optional(workspaceUuid),
          assetId: workspaceUuid,
          optionValueId: optionalNullable(workspaceUuid),
          optionValueRef: optionalNullable(ref),
          variantId: optionalNullable(workspaceUuid),
          variantRef: optionalNullable(ref),
          role: Type.Union([
            Type.Literal('GALLERY'),
            Type.Literal('THUMBNAIL'),
            Type.Literal('COLOR_GALLERY'),
            Type.Literal('SIZE_DIAGRAM'),
          ]),
          altTextOverride: optionalNullable(text),
          position: Type.Optional(position),
          isPrimary: Type.Optional(Type.Boolean()),
        }),
      ),
    ),
    content: Type.Optional(
      Type.Object({
        ...seo,
        informationGroups: Type.Optional(
          Type.Array(
            Type.Object({
              title: text,
              items: Type.Array(Type.Object({ label: text, value: text })),
            }),
          ),
        ),
        faqs: Type.Optional(Type.Array(Type.Object({ question: text, answer: text }))),
      }),
    ),
  },
  { additionalProperties: false },
);

export const workspaceWriteHeaders = Type.Object(
  {
    'idempotency-key': Type.Optional(workspaceUuid),
  },
  { additionalProperties: true },
);
