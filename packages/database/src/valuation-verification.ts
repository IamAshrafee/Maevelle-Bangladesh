import { sql, type Kysely } from 'kysely';

import { CostingDomainError } from './costing.js';
import type { DatabaseSchema } from './index.js';
import { requestIntegrityRun } from './integrity.js';
import { valuationAccess } from './post-inventory-valuation.js';

export const joinLatestValuationVerification = sql`
  join lateral (
    select run.id, run.status from platform.integrity_runs run
    where run.organization_id = valuation.organization_id
      and run.trigger_type = 'VERIFICATION' and run.execution_key = ('existing-stock:' || valuation.id::text)
    order by run.created_at desc, run.id desc limit 1
  ) run on true
`;

export async function retryStockValuationVerification(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; valuationId: string },
) {
  return db.transaction().execute(async (tx) => {
    const { locations } = await valuationAccess(tx, input);
    const executionKey = `existing-stock:${input.valuationId}`;
    await sql`select pg_advisory_xact_lock(hashtextextended(${`${input.organizationId}:${executionKey}`}, 0))`.execute(
      tx,
    );
    const {
      rows: [latest],
    } = await sql<{ id: string; status: string }>`
      select run.id, run.status from costing.existing_stock_valuations valuation
      join inventory.inventory_level_conditions level on level.organization_id = valuation.organization_id and level.id = valuation.stock_position_id
      join costing.unvalued_inventory_additions addition on addition.organization_id = valuation.organization_id and addition.id = valuation.unvalued_addition_id
      ${joinLatestValuationVerification}
      where valuation.organization_id = ${input.organizationId} and valuation.id = ${input.valuationId}::uuid
        and (${locations}::uuid[] is null or (level.location_id = any(${locations}::uuid[]) and addition.location_id = any(${locations}::uuid[])))
    `.execute(tx);
    if (!latest)
      throw new CostingDomainError('NOT_FOUND', 'The valuation verification was not found.');
    if (!['FAILED', 'INTERRUPTED', 'PARTIAL'].includes(latest.status)) return latest;
    return requestIntegrityRun(tx, {
      ...input,
      triggerType: 'VERIFICATION',
      module: 'Costing',
      checkIds: ['costing.core'],
      executionKey,
    });
  });
}
