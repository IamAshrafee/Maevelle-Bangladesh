import type {
  InventoryValuationCorrectionDto,
  InventoryValuationCorrectionInputDto,
  InventoryValuationCorrectionPreviewDto,
} from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';

import { CostingDomainError } from './costing.js';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from './platform.js';
import { requestIntegrityRun } from './integrity.js';
import { valuationAccess, valuationDigest } from './post-inventory-valuation.js';

type Request = {
  organizationId: string;
  actorId: string;
  valuationId: string;
  correction: InventoryValuationCorrectionInputDto;
};

function normalize(correction: InventoryValuationCorrectionInputDto) {
  const { correctedTotal } = correction;
  const evidenceReference = correction.evidenceReference.trim();
  const reason = correction.reason.trim();
  if (
    !/^\d{1,16}(\.\d{1,8})?$/.test(correctedTotal) ||
    !evidenceReference ||
    evidenceReference.length > 160 ||
    reason.length < 8 ||
    reason.length > 500
  )
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Enter a corrected total, evidence reference, and a reason of at least eight characters.',
    );
  return { correctedTotal, evidenceReference, reason };
}

function eligibleLocation(input: Request, locations: readonly string[] | null) {
  return sql`valuation.organization_id = ${input.organizationId} and valuation.id = ${input.valuationId}::uuid
    and (${locations}::uuid[] is null or (condition.location_id = any(${locations}::uuid[]) and addition.location_id = any(${locations}::uuid[])))`;
}

const valuationOrigin = sql`
  from costing.existing_stock_valuations valuation
  join inventory.inventory_level_conditions condition on condition.organization_id = valuation.organization_id and condition.id = valuation.stock_position_id
  join costing.unvalued_inventory_additions addition on addition.organization_id = valuation.organization_id and addition.id = valuation.unvalued_addition_id
`;

async function prepare(
  db: Kysely<DatabaseSchema>,
  input: Request,
  locations: readonly string[] | null,
) {
  const {
    rows: [row],
  } = await sql<{
    layerId: string;
    previousTotal: string;
    correctedTotal: string;
    currency: string;
    version: number;
    eligible: boolean;
    validTotal: boolean;
  }>`
    select layer.id as "layerId", (layer.base_purchase_cost + adjustments.delta)::text as "previousTotal",
      ${input.correction.correctedTotal}::numeric(24,8)::text as "correctedTotal", layer.currency_code as currency,
      adjustments.version, (position.remaining_quantity = layer.original_quantity) as eligible,
      (${input.correction.correctedTotal}::numeric > 0 and ${input.correction.correctedTotal}::numeric <> layer.base_purchase_cost + adjustments.delta) as "validTotal"
    ${valuationOrigin}
    join costing.cost_layers layer on layer.organization_id = valuation.organization_id and layer.existing_stock_valuation_id = valuation.id
    left join costing.cost_layer_positions position on position.organization_id = layer.organization_id and position.cost_layer_id = layer.id
      and position.location_id = condition.location_id and position.condition_code = condition.condition_code
    cross join lateral (select coalesce(sum(delta_total_cost), 0) as delta, count(*)::int as version
      from costing.cost_layer_adjustments where organization_id = layer.organization_id and cost_layer_id = layer.id) adjustments
    where ${eligibleLocation(input, locations)}
  `.execute(db);
  if (!row) throw new CostingDomainError('NOT_FOUND', 'The valuation was not found.');
  if (!row.eligible)
    throw new CostingDomainError(
      'CONFLICT',
      'Some units moved or were consumed. This correction needs a Finance review.',
    );
  if (!row.validTotal)
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Enter a positive total different from the posted value.',
    );
  const preview: InventoryValuationCorrectionPreviewDto = {
    revision: valuationDigest([input.organizationId, input.valuationId, input.correction, row]),
    previousTotal: row.previousTotal,
    correctedTotal: row.correctedTotal,
    currency: row.currency,
  };
  return { layerId: row.layerId, preview };
}

export async function previewExistingStockCorrection(db: Kysely<DatabaseSchema>, input: Request) {
  const { locations } = await valuationAccess(db, input, 'costing.valuation.correct');
  return (await prepare(db, { ...input, correction: normalize(input.correction) }, locations))
    .preview;
}

export async function postExistingStockCorrection(
  db: Kysely<DatabaseSchema>,
  input: Request & { revision: string; idempotencyKey: string },
): Promise<InventoryValuationCorrectionDto> {
  const correction = normalize(input.correction);
  return db.transaction().execute(async (tx) => {
    const { locations, membershipId } = await valuationAccess(
      tx,
      input,
      'costing.valuation.correct',
    );
    const record = await claimIdempotencyRecord(tx, {
      organizationId: input.organizationId,
      principalType: 'USER',
      principalId: input.actorId,
      operationType: 'costing.existing-stock.correct',
      idempotencyKey: input.idempotencyKey,
      requestFingerprint: valuationDigest([input.valuationId, correction, input.revision]),
    }).catch((error: unknown) => {
      if (error instanceof IdempotencyKeyReuseError)
        throw new CostingDomainError('CONFLICT', error.message);
      throw error;
    });
    const locked = await sql`select level.id ${valuationOrigin}
      join inventory.inventory_levels level on level.organization_id = condition.organization_id and level.inventory_item_id = condition.inventory_item_id and level.location_id = condition.location_id
      where ${eligibleLocation(input, locations)} for update of level`.execute(tx);
    if (!locked.rows.length)
      throw new CostingDomainError('NOT_FOUND', 'The valuation was not found.');
    if (!record.created) {
      const {
        rows: [replay],
      } = await sql<{
        response: InventoryValuationCorrectionDto;
      }>`select safe_response as response from platform.idempotency_records where id = ${record.id} and status='SUCCEEDED'`.execute(
        tx,
      );
      if (replay) return replay.response;
      throw new CostingDomainError('CONFLICT', 'The correction result is unavailable.');
    }
    const { layerId, preview } = await prepare(tx, { ...input, correction }, locations);
    if (preview.revision !== input.revision)
      throw new CostingDomainError(
        'CONFLICT',
        'The valuation changed. Review the correction again before posting.',
      );
    const {
      rows: [posted],
    } = await sql<{ id: string; postedAt: string }>`
      insert into costing.existing_stock_valuation_corrections (organization_id, valuation_id, previous_total, corrected_total, evidence_reference, reason, posted_by)
      values (${input.organizationId}, ${input.valuationId}, ${preview.previousTotal}::numeric, ${preview.correctedTotal}::numeric,
        ${correction.evidenceReference}, ${correction.reason}, ${input.actorId}) returning id, created_at::text as "postedAt"
    `.execute(tx);
    const response: InventoryValuationCorrectionDto = {
      ...posted!,
      previousTotal: preview.previousTotal,
      correctedTotal: preview.correctedTotal,
      currency: preview.currency,
      evidenceReference: correction.evidenceReference,
      reason: correction.reason,
    };
    await sql`insert into costing.cost_layer_adjustments (organization_id, cost_layer_id, existing_stock_correction_id, delta_total_cost, reason)
      values (${input.organizationId}, ${layerId}, ${response.id}, ${preview.correctedTotal}::numeric - ${preview.previousTotal}::numeric, 'ADJUSTMENT')`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      membershipId,
      action: 'costing.existing_stock.corrected',
      targetType: 'costing.existing_stock_valuation',
      targetId: input.valuationId,
      beforeDiff: { totalCost: preview.previousTotal },
      afterDiff: { totalCost: preview.correctedTotal, correctionId: response.id },
      reason: correction.reason,
    });
    await requestIntegrityRun(tx, {
      ...input,
      triggerType: 'VERIFICATION',
      checkIds: ['costing.core'],
      executionKey: `existing-stock:${input.valuationId}`,
    });
    await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'costing.existing_stock.corrected',1,'costing.existing_stock_valuation_correction',${response.id},1,
        ${JSON.stringify({ valuationId: input.valuationId, correctionId: response.id })}::jsonb,now())`.execute(
      tx,
    );
    await sql`update platform.idempotency_records set status='SUCCEEDED', result_entity_type='costing.existing_stock_valuation_correction',
      result_entity_id=${response.id}, safe_response=${JSON.stringify(response)}::jsonb, completed_at=now() where id=${record.id}`.execute(
      tx,
    );
    return response;
  });
}
