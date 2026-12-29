import type { DatabaseClient } from '@maevelle/database';
import { CatalogDomainError } from '@maevelle/database/catalog';
import { findActiveAdminContext } from '@maevelle/database/platform';

import type { createAuth } from '../auth/auth.js';

export type CatalogAuth = ReturnType<typeof createAuth>;

function toHeaders(headers: Record<string, string | string[] | undefined>): Headers {
  return new Headers(
    Object.entries(headers).flatMap(([name, value]) =>
      typeof value === 'string' ? [[name, value]] : [],
    ),
  );
}

export async function requireCatalogCapability(
  database: DatabaseClient,
  auth: CatalogAuth,
  headers: Record<string, string | string[] | undefined>,
  capability: string,
) {
  const session = await auth.api.getSession({ headers: toHeaders(headers) }).catch(() => null);
  if (!session?.user?.id) return undefined;
  const context = await findActiveAdminContext(database.db, session.user.id, {
    requiredCapability: capability,
    ...(typeof headers['x-organization-id'] === 'string'
      ? { organizationId: headers['x-organization-id'] }
      : {}),
  });
  return context ? { ...context, actorId: session.user.id } : undefined;
}

function catalogUniqueConflict(constraint: unknown) {
  switch (constraint) {
    case 'products_organization_id_handle_key':
      return {
        message:
          'A product already uses this storefront slug. Open the existing product or choose a different slug.',
        details: { field: 'handle' },
      };
    case 'categories_organization_id_handle_key':
    case 'collections_organization_id_handle_key':
    case 'occasions_organization_id_handle_key':
    case 'tags_organization_id_handle_key':
      return { message: 'That slug is already in use.' };
    case 'product_variants_organization_id_sku_normalized_key':
      return {
        message:
          'A variant already uses this SKU. Enter a unique SKU for each variant in Variants & Stock.',
        details: { field: 'sku' },
      };
    case 'product_variants_barcode_unique':
      return {
        message:
          'A variant already uses this barcode. Edit or remove the duplicate barcode in Variants & Stock.',
        details: { field: 'barcode' },
      };
    case 'product_variants_product_id_option_signature_key':
      return {
        message:
          'Two variants use the same option combination. Keep one variant per combination in Variants & Stock.',
        details: { field: 'variants' },
      };
    case 'product_option_axes_product_id_code_key':
    case 'product_option_values_option_axis_id_code_key':
      return {
        message:
          'Option names and values must be unique within their lists. Check the options in Variants & Stock.',
        details: { field: 'variants' },
      };
    default:
      return { message: 'A catalog record with these details already exists.' };
  }
}

export function sendCatalogDomainError(
  reply: { code(statusCode: number): { send(body: unknown): unknown } },
  error: unknown,
) {
  if (!(error instanceof CatalogDomainError)) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      const conflict = catalogUniqueConflict('constraint' in error ? error.constraint : undefined);
      return reply.code(409).send({ error: { code: 'CONFLICT', ...conflict } });
    }
    throw error;
  }
  const statusCode =
    error.code === 'NOT_FOUND'
      ? 404
      : error.code === 'STALE_VERSION' ||
          error.code === 'CONFLICT' ||
          error.code === 'OPTION_STRUCTURE_IN_USE' ||
          error.code === 'PUBLISHED_VARIANT_INTEGRITY' ||
          error.code === 'COLOR_IN_USE'
        ? 409
        : 422;
  return reply.code(statusCode).send({
    error: {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
  });
}
