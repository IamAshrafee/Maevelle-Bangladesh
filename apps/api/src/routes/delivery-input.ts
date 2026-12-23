import type { FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import { CheckoutRequestError } from './checkout-errors.js';

export const uuid = Type.String({ format: 'uuid' });
export const revision = Type.String({ pattern: '^[1-9][0-9]{0,18}$', maxLength: 19 });
const nullableText = (maxLength: number) =>
  Type.Optional(Type.Union([Type.String({ maxLength }), Type.Null()]));
export const contact = {
  recipientName: Type.String({ minLength: 1, maxLength: 120 }),
  mobile: Type.String({ minLength: 1, maxLength: 40 }),
  email: nullableText(160),
  geographyNodeId: uuid,
  addressLine1: Type.String({ minLength: 1, maxLength: 500 }),
  addressLine2: nullableText(300),
  instructions: nullableText(500),
};
export const params = Type.Object({ id: uuid }, { additionalProperties: false });
export const offset = Type.Optional(
  Type.String({ pattern: '^(0|[1-9][0-9]{0,3}|10000)$', maxLength: 5 }),
);

/** Preserve intent before Fastify can coerce primitives or strip extra fields. */
export function strict(
  request: FastifyRequest,
  allowed: readonly string[],
  nested?: 'address' | 'delivery',
) {
  const check = (body: unknown, keys: readonly string[], stringsOnly = false) => {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.entries(body).some(
        ([key, value]) =>
          !keys.includes(key) ||
          (stringsOnly &&
            !(
              typeof value === 'string' ||
              (['label', 'email', 'addressLine2', 'instructions'].includes(key) && value === null) ||
              (key === 'isDefault' && typeof value === 'boolean')
            )),
      )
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
        ? [...Object.keys(contact).filter((key) => key !== 'email'), 'label', 'isDefault']
        : Object.keys(contact),
      true,
    );
}
