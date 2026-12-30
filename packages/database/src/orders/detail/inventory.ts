import { sql, type Kysely } from 'kysely';

import type { OrderWorkspaceLineReservation } from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';

export async function loadOrderInventoryReservations(
  db: Kysely<DatabaseSchema>,
  input: {
    readonly organizationId: string;
    readonly orderId: string;
    readonly includeLevels: boolean;
  },
): Promise<ReadonlyMap<string, readonly OrderWorkspaceLineReservation[]>> {
  const result = await sql<{
    order_line_id: string;
    reservation_id: string;
    location_id: string;
    location_name: string;
    quantity: string;
    status: OrderWorkspaceLineReservation['status'];
    expires_at: Date | null;
    sellable_quantity: string | null;
    reserved_quantity: string | null;
  }>`
    select
      oir.order_line_id,
      r.id as reservation_id,
      r.location_id,
      loc.name as location_name,
      r.quantity::text,
      r.status,
      r.expires_at,
      lvl.sellable_quantity::text as sellable_quantity,
      lvl.reserved_quantity::text as reserved_quantity
    from orders.order_inventory_reservations oir
    join inventory.inventory_reservations r
      on r.organization_id = oir.organization_id and r.id = oir.reservation_id
    join warehouse.locations loc
      on loc.organization_id = r.organization_id and loc.id = r.location_id
    left join inventory.inventory_levels lvl
      on lvl.organization_id = r.organization_id
      and lvl.inventory_item_id = r.inventory_item_id
      and lvl.location_id = r.location_id
    where oir.organization_id = ${input.organizationId} and oir.order_id = ${input.orderId}
    order by r.created_at asc
  `.execute(db);

  const grouped = new Map<string, OrderWorkspaceLineReservation[]>();
  for (const row of result.rows) {
    const sellable = row.sellable_quantity !== null ? Number(row.sellable_quantity) : null;
    const reserved = row.reserved_quantity !== null ? Number(row.reserved_quantity) : null;
    const available =
      input.includeLevels && sellable !== null && reserved !== null
        ? Math.max(0, sellable - reserved).toString()
        : null;
    const entry: OrderWorkspaceLineReservation = {
      reservationId: row.reservation_id,
      locationId: row.location_id,
      locationName: row.location_name,
      quantity: row.quantity,
      status: row.status,
      expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
      availableAtLocation: available,
      onHandAtLocation: input.includeLevels ? row.sellable_quantity : null,
      reservedAtLocation: input.includeLevels ? row.reserved_quantity : null,
    };
    const list = grouped.get(row.order_line_id) ?? [];
    list.push(entry);
    grouped.set(row.order_line_id, list);
  }
  return grouped;
}
