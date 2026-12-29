import type { FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import { CheckoutRequestError } from './checkout-errors.js';

export const uuid = Type.String({ format: 'uuid' });
export const revision = Type.String({ pattern: '^[1-9][0-9]{0,18}$', maxLength: 19 });
const nullableText = (maxLength: number) =>
  Type.Optional(Type.Union([Type.String({ maxLength }), Type.Null()]));
const billingAddressSchema = Type.Object(
  {
    recipientName: Type.String({ minLength: 1, maxLength: 120 }),
    mobile: Type.String({ minLength: 1, maxLength: 40 }),
    geographyNodeId: Type.Optional(Type.Union([uuid, Type.Null()])),
    addressLine1: Type.String({ minLength: 1, maxLength: 500 }),
    addressLine2: nullableText(300),
  },
  { additionalProperties: false },
);
export const recipientKindSchema = Type.Optional(
  Type.Union([Type.Literal('PERSONAL'), Type.Literal('RECIPIENT')]),
);
export const contact = {
  recipientName: Type.String({ minLength: 1, maxLength: 120 }),
  mobile: Type.String({ minLength: 1, maxLength: 40 }),
  email: nullableText(160),
  geographyNodeId: uuid,
  addressLine1: Type.String({ minLength: 1, maxLength: 500 }),
  addressLine2: nullableText(300),
  instructions: nullableText(500),
  isGift: Type.Optional(Type.Boolean()),
  giftMessage: nullableText(300),
  hidePricesOnParcel: Type.Optional(Type.Boolean()),
  billingSameAsDelivery: Type.Optional(Type.Boolean()),
  billingAddress: Type.Optional(Type.Union([billingAddressSchema, Type.Null()])),
};
export const params = Type.Object({ id: uuid }, { additionalProperties: false });
export const offset = Type.Optional(
  Type.String({ pattern: '^(0|[1-9][0-9]{0,3}|10000)$', maxLength: 5 }),
);

const booleanContactKeys = new Set([
  'isDefault',
  'isGift',
  'hidePricesOnParcel',
  'billingSameAsDelivery',
]);
const nullableContactKeys = new Set([
  'label',
  'email',
  'addressLine2',
  'instructions',
  'giftMessage',
  'billingAddress',
  'geographyNodeId',
]);

function checkBillingObject(value: unknown) {
  if (value === null || value === undefined) return;
  const billingKeys = ['recipientName', 'mobile', 'geographyNodeId', 'addressLine1', 'addressLine2'];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CheckoutRequestError('INVALID_REQUEST', 400, 'Invalid billing address fields.');
  }
  for (const [key, fieldValue] of Object.entries(value as Record<string, unknown>)) {
    if (!billingKeys.includes(key)) {
      throw new CheckoutRequestError('INVALID_REQUEST', 400, 'Invalid billing address fields.');
    }
    const valid =
      typeof fieldValue === 'string' ||
      ((key === 'geographyNodeId' || key === 'addressLine2') && fieldValue === null);
    if (!valid) {
      throw new CheckoutRequestError('INVALID_REQUEST', 400, 'Invalid billing address fields.');
    }
  }
}

/** Preserve intent before Fastify can coerce primitives or strip extra fields. */
export function strict(
  request: FastifyRequest,
  allowed: readonly string[],
  nested?: 'address' | 'delivery',
) {
  const check = (body: unknown, keys: readonly string[], checkContactTypes = false) => {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.entries(body).some(([key, value]) => {
        if (!keys.includes(key)) return true;
        if (!checkContactTypes) return false;
        if (key === 'billingAddress') {
          checkBillingObject(value);
          return false;
        }
        if (booleanContactKeys.has(key)) return typeof value !== 'boolean';
        if (nullableContactKeys.has(key) && value === null) return false;
        return typeof value !== 'string';
      })
    )
      throw new CheckoutRequestError('INVALID_REQUEST', 400, 'Invalid delivery request fields.');
  };
  check(request.body, allowed);
  const body = request.body as Record<string, unknown>;
  for (const [key, value] of Object.entries(body))
    if (key !== nested && typeof value !== 'string')
      throw new CheckoutRequestError('INVALID_REQUEST', 400, 'Expected a string field.');
  if (nested && nested in body)
    check(
      body[nested],
      nested === 'address'
        ? [
            ...Object.keys(contact).filter(
              (key) =>
                ![
                  'email',
                  'isGift',
                  'giftMessage',
                  'hidePricesOnParcel',
                  'billingSameAsDelivery',
                  'billingAddress',
                ].includes(key),
            ),
            'label',
            'isDefault',
            'recipientKind',
          ]
        : Object.keys(contact),
      true,
    );
}
