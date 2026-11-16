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
