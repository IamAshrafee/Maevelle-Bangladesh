import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import { storefrontVariantEligibility } from '../catalog-variant-integrity.js';
import { sellableVariantStockSql } from '../commerce/public-variant-facts.js';
import { CartDomainError } from './errors.js';
export async function availableToSell(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  variantId: string,
): Promise<string> {
  return (await availableToSellByVariant(db, organizationId, [variantId])).get(variantId) ?? '0';
}

/** Inventory remains authoritative; Cart reads availability without reserving it. */
export async function availableToSellByVariant(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  variantIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (!variantIds.length) return new Map();
  if (variantIds.length > 100)
    throw new CartDomainError('LIMIT_EXCEEDED', 'Stock evaluation is limited to 100 variants.');
  const result = await sql<{ variant_id: string; available_to_sell: string }>`
    select variant_id, available_to_sell::text
    from (${sellableVariantStockSql(
      sql`${organizationId}`,
      sql`item.variant_id = any(${[...variantIds]}::uuid[])`,
    )}) stock
  `.execute(db);
  return new Map(result.rows.map((row) => [row.variant_id, row.available_to_sell]));
}

/** Return purchase ceilings for the public product's variants in one live stock read. */
export async function cartQuantityLimitsForProduct(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<ReadonlyMap<string, number>> {
  const result = await sql<{ variant_id: string; quantity_limit: number }>`
    select variant_id, least(99, greatest(0, floor(available_to_sell)))::integer as quantity_limit
    from (${sellableVariantStockSql(
      sql`${organizationId}`,
      sql`item.variant_id in (
        select id from catalog.product_variants
        where organization_id = ${organizationId} and product_id = ${productId} and status = 'ACTIVE'
      )`,
    )}) stock
  `.execute(db);
  return new Map(result.rows.map((row) => [row.variant_id, row.quantity_limit]));
}

export async function assertSellableVariant(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  variantId: string,
  productId?: string,
): Promise<void> {
  const configured = await storefrontVariantEligibility(db, organizationId, variantId, productId);
  if (configured === null)
    throw new CartDomainError('UNAVAILABLE', 'This Variant is not currently available.');
  if (!configured)
    throw new CartDomainError('INVALID_CONFIGURATION', 'Select a current product configuration.');
}
