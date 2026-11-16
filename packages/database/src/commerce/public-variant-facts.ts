import { sql, type RawBuilder } from 'kysely';

/** Select the current authoritative price for each variant in a caller-supplied scope. */
export function effectiveVariantPricesSql(input: {
  organizationId: RawBuilder<unknown>;
  variantScope: RawBuilder<unknown>;
  currency: RawBuilder<unknown>;
  at: RawBuilder<unknown>;
}) {
  return sql`
    select distinct on (variant_id) id, variant_id, amount, compare_at_amount, currency_code, version
    from pricing.price_definitions
    where organization_id = ${input.organizationId}
      and ${input.variantScope}
      and currency_code = ${input.currency}
      and status = 'ACTIVE'
      and effective_from <= ${input.at}
      and (effective_to is null or effective_to > ${input.at})
    order by variant_id, effective_from desc, id desc
  `;
}

/** Same sellable stock and reservation semantics used by the Cart. */
export function sellableVariantStockSql(
  organizationId: RawBuilder<unknown>,
  variantScope: RawBuilder<unknown>,
) {
  return sql`
    select item.variant_id, sum(level.sellable_quantity - level.reserved_quantity) available_to_sell
    from inventory.inventory_items item
    join inventory.inventory_levels level
      on level.inventory_item_id = item.id and level.organization_id = item.organization_id
    join warehouse.locations location on location.id = level.location_id
      and location.organization_id = level.organization_id and location.status = 'ACTIVE'
    join warehouse.location_capabilities capability on capability.location_id = location.id
      and capability.organization_id = location.organization_id and capability.capability_code = 'STOCK_HOLDING'
    where item.organization_id = ${organizationId} and item.status = 'ACTIVE' and ${variantScope}
    group by item.variant_id
  `;
}
