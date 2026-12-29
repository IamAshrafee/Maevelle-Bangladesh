import { describe, expect, it } from 'vitest';

import { CatalogDomainError } from '@maevelle/database/catalog';

import { sendCatalogDomainError } from './catalog-support.js';

describe('Catalog domain error transport', () => {
  it.each([
    ['products_organization_id_handle_key', 'handle', /storefront slug/],
    ['product_variants_organization_id_sku_normalized_key', 'sku', /already uses this SKU/],
    ['product_variants_barcode_unique', 'barcode', /already uses this barcode/],
    ['product_variants_product_id_option_signature_key', 'variants', /same option combination/],
    ['products_display_reference_unique', undefined, /catalog record/],
  ])(
    'maps %s to an actionable conflict without disclosing database details',
    (constraint, field, message) => {
      const send = (body: unknown) => body;
      const reply = {
        code(statusCode: number) {
          expect(statusCode).toBe(409);
          return { send };
        },
      };
      expect(
        sendCatalogDomainError(reply, {
          code: '23505',
          constraint,
          detail: 'Private database error detail',
        }),
      ).toEqual({
        error: {
          code: 'CONFLICT',
          message: expect.stringMatching(message),
          ...(field ? { details: { field } } : {}),
        },
      });
    },
  );

  it('preserves structured published Variant recovery details in a conflict response', () => {
    let statusCode = 0;
    let payload: unknown;
    const reply = {
      code(code: number) {
        statusCode = code;
        return {
          send(body: unknown) {
            payload = body;
            return body;
          },
        };
      },
    };
    const details = {
      recoveryAction: 'UNPUBLISH_AND_RECONFIGURE',
      affectedVariantCount: 1,
      affectedVariants: [{ id: crypto.randomUUID(), sku: 'DRESS-SMALL', title: 'Small' }],
    };

    sendCatalogDomainError(
      reply,
      new CatalogDomainError(
        'OPTION_STRUCTURE_IN_USE',
        'The option value is used by an active Variant.',
        details,
      ),
    );

    expect(statusCode).toBe(409);
    expect(payload).toEqual({
      error: {
        code: 'OPTION_STRUCTURE_IN_USE',
        message: 'The option value is used by an active Variant.',
        details,
      },
    });
  });
});
