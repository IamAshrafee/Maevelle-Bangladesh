import { createHash, randomUUID } from 'node:crypto';

import type {
  InventoryValuationInputDto,
  InventoryValuationPreviewDto,
  PostedInventoryValuationDto,
} from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';

import { CostingDomainError } from './costing.js';
import type { DatabaseSchema } from './index.js';
import { requestIntegrityRun } from './integrity.js';
import { joinValuationCoverage } from './inventory-valuation.js';
import {
  appendAuditEvent,
  claimIdempotencyRecord,
  findActiveAdminContext,
  IdempotencyKeyReuseError,
} from './platform.js';

type Request = {
  organizationId: string;
  actorId: string;
  positionId: string;
  valuation: InventoryValuationInputDto;
};

export function valuationDigest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function normalize(input: InventoryValuationInputDto): InventoryValuationInputDto {
  const { sourceId, quantity, amount, amountKind, evidenceType, evidenceDate } = input;
  const evidenceReference = input.evidenceReference.trim();
  if (
    !/^\d{1,14}(\.\d{1,6})?$/.test(quantity) ||
    !/^\d{1,15}(\.\d{1,4})?$/.test(amount) ||
    !['UNIT', 'TOTAL'].includes(amountKind) ||
    !['SUPPLIER_INVOICE', 'OPENING_STOCK_SCHEDULE', 'DOCUMENTED_ACQUISITION_COST'].includes(
      evidenceType,
    ) ||
    !evidenceReference ||
    evidenceReference.length > 160
  )
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Enter a valid quantity, cost, and evidence reference.',
    );
  const date = new Date(`${evidenceDate}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(evidenceDate) ||
    !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== evidenceDate ||
    evidenceDate.startsWith('0000')
  )
    throw new CostingDomainError('VALIDATION_FAILED', 'Enter a valid evidence date.');
  return { sourceId, quantity, amount, amountKind, evidenceType, evidenceReference, evidenceDate };
}

export async function valuationAccess(
  db: Kysely<DatabaseSchema>,
  input: Pick<Request, 'organizationId' | 'actorId'>,
  capability:
    | 'costing.valuation.post'
    | 'costing.valuation.correct'
    | 'costing.valuation.review' = 'costing.valuation.post',
) {
  const active = await findActiveAdminContext(db, input.actorId, {
    organizationId: input.organizationId,
    requiredCapability: capability,
  });
  if (!active?.capabilities.includes('costing.view'))
    throw new CostingDomainError('NOT_FOUND', 'Stock valuation is unavailable.');
  const scope = (capability: string) =>
    active.scopes
      .filter((scope) => scope.capabilityCode === capability && scope.scopeType === 'LOCATION')
      .map((scope) => scope.scopeId);
  const view = scope('costing.view');
  const post = scope(capability);
  if (active.membershipType === 'OWNER')
    return { locations: null, membershipId: active.membershipId };
  const locations =
    view.length && post.length
      ? view.filter((id) => post.includes(id))
      : view.length
        ? view
        : post.length
          ? post
          : null;
  return { locations, membershipId: active.membershipId };
}

async function prepare(
  db: Kysely<DatabaseSchema>,
  input: Request,
  locations: readonly string[] | null,
) {
  const valuation = input.valuation;
  const {
    rows: [current],
  } = await sql<{
    pendingId: string;
    pendingVersion: number;
    levelVersion: string;
    inventoryItemId: string;
    locationId: string;
    condition: string;
    sourceDate: string;
    pendingQuantity: string;
    eligible: boolean;
    validCost: boolean;
    quantity: string;
    totalCost: string;
    onHandQuantity: string;
    remainingUnvaluedQuantity: string;
    currency: string;
  }>`
    select pending.id as "pendingId", pending.version as "pendingVersion", level.version::text as "levelVersion",
      level.inventory_item_id as "inventoryItemId", level.location_id as "locationId", level.condition_code as condition,
      source.occurred_at::text as "sourceDate", pending.remaining_quantity::text as "pendingQuantity",
      (${valuation.quantity}::numeric > 0 and ${valuation.quantity}::numeric <= pending.remaining_quantity
        and traced.quantity <= level.quantity - coverage.quantity
        and (item.tracking_mode = 'STANDARD' or trunc(${valuation.quantity}::numeric) = ${valuation.quantity}::numeric)) as eligible,
      (price.total > 0 and price.total < 10000000000000000 and ${valuation.evidenceDate}::date <= (now() at time zone org.timezone)::date) as "validCost",
      ${valuation.quantity}::numeric(20,6)::text as quantity, price.total::text as "totalCost",
      level.quantity::text as "onHandQuantity", (level.quantity - coverage.quantity - ${valuation.quantity}::numeric)::text as "remainingUnvaluedQuantity",
      org.default_currency as currency
    from inventory.inventory_level_conditions level
    join inventory.inventory_items item on item.organization_id = level.organization_id and item.id = level.inventory_item_id
    join platform.organizations org on org.id = level.organization_id
    join costing.unvalued_inventory_additions addition on addition.organization_id = level.organization_id
      and addition.id = ${valuation.sourceId}::uuid and addition.inventory_item_id = level.inventory_item_id
    join costing.pending_cost_positions pending on pending.organization_id = level.organization_id
      and pending.unvalued_addition_id = addition.id and pending.location_id = level.location_id and pending.condition_code = level.condition_code
    join inventory.inventory_transactions source on source.organization_id = addition.organization_id and source.id = addition.inventory_transaction_id
    ${joinValuationCoverage}
    cross join lateral (select coalesce(sum(slice.remaining_quantity),0) as quantity
      from costing.pending_cost_positions slice join costing.unvalued_inventory_additions origin
        on origin.organization_id=slice.organization_id and origin.id=slice.unvalued_addition_id
      where slice.organization_id=level.organization_id and origin.inventory_item_id=level.inventory_item_id
        and slice.location_id=level.location_id and slice.condition_code=level.condition_code) traced
    cross join lateral (select round(case when ${valuation.amountKind} = 'UNIT' then ${valuation.amount}::numeric * ${valuation.quantity}::numeric else ${valuation.amount}::numeric end, 8) as total) price
    where level.organization_id = ${input.organizationId} and level.id = ${input.positionId}::uuid
      and (${locations}::uuid[] is null or (level.location_id = any(${locations}::uuid[]) and addition.location_id = any(${locations}::uuid[])))
  `.execute(db);
  if (!current) throw new CostingDomainError('NOT_FOUND', 'The traced stock source was not found.');
  if (!current.eligible)
    throw new CostingDomainError(
      'CONFLICT',
      'The source quantity is no longer eligible. Refresh the stock position and review again.',
    );
  if (!current.validCost)
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Use a positive cost within the supported range and an evidence date through today.',
    );
  const { quantity, totalCost, currency, onHandQuantity, remainingUnvaluedQuantity } = current;
  const revision = valuationDigest([input.organizationId, input.positionId, valuation, current]);
  const preview: InventoryValuationPreviewDto = {
    revision,
    quantity,
    totalCost,
    currency,
    onHandQuantity,
    remainingUnvaluedQuantity,
  };
  return { current, preview };
}

export async function previewExistingStockValuation(db: Kysely<DatabaseSchema>, input: Request) {
  const access = await valuationAccess(db, input);
  return (await prepare(db, { ...input, valuation: normalize(input.valuation) }, access.locations))
    .preview;
}

export async function postExistingStockValuation(
  db: Kysely<DatabaseSchema>,
  input: Request & { revision: string; idempotencyKey: string },
): Promise<PostedInventoryValuationDto> {
  const valuation = normalize(input.valuation);
  return db.transaction().execute(async (tx) => {
    const { locations, membershipId } = await valuationAccess(tx, input);
    const record = await claimIdempotencyRecord(tx, {
      organizationId: input.organizationId,
      principalType: 'USER',
      principalId: input.actorId,
      operationType: 'costing.existing-stock.post',
      idempotencyKey: input.idempotencyKey,
      requestFingerprint: valuationDigest([input.positionId, valuation, input.revision]),
    }).catch((error: unknown) => {
      if (error instanceof IdempotencyKeyReuseError)
        throw new CostingDomainError('CONFLICT', error.message);
      throw error;
    });
    if (!record.created) {
      const {
        rows: [replay],
      } = await sql<{ response: PostedInventoryValuationDto }>`
        select command.safe_response || jsonb_build_object('verificationStatus', run.status) as response
        from platform.idempotency_records command
        join costing.existing_stock_valuations valuation on valuation.organization_id = command.organization_id and valuation.id = command.result_entity_id
        join platform.integrity_runs run on run.organization_id = valuation.organization_id and run.id = valuation.verification_run_id
        join inventory.inventory_level_conditions level on level.organization_id = valuation.organization_id and level.id = valuation.stock_position_id
        join costing.unvalued_inventory_additions addition on addition.organization_id = valuation.organization_id and addition.id = valuation.unvalued_addition_id
        where command.id = ${record.id} and command.status = 'SUCCEEDED'
          and (${locations}::uuid[] is null or (level.location_id = any(${locations}::uuid[]) and addition.location_id = any(${locations}::uuid[])))
      `.execute(tx);
      if (replay) return replay.response;
      throw new CostingDomainError('NOT_FOUND', 'The valuation result is unavailable.');
    }
    // Inventory movement acquires this same aggregate row before changing condition or cost slices.
    const locked = await sql`
      select level.id from inventory.inventory_level_conditions condition
      join inventory.inventory_levels level using (organization_id, inventory_item_id, location_id)
      where condition.organization_id = ${input.organizationId} and condition.id = ${input.positionId}::uuid
        and (${locations}::uuid[] is null or level.location_id = any(${locations}::uuid[]))
      for update of level
    `.execute(tx);
    if (!locked.rows.length)
      throw new CostingDomainError('NOT_FOUND', 'Stock position was not found.');
    const { current, preview } = await prepare(tx, { ...input, valuation }, locations);
    if (preview.revision !== input.revision)
      throw new CostingDomainError(
        'CONFLICT',
        'Stock or valuation evidence changed. Review a new preview before posting.',
      );

    const id = randomUUID();
    const run = await requestIntegrityRun(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      triggerType: 'VERIFICATION',
      module: 'Costing',
      checkIds: ['costing.core'],
      executionKey: `existing-stock:${id}`,
    });
    const {
      rows: [posted],
    } = await sql<{ postedAt: string }>`
      insert into costing.existing_stock_valuations
        (id, organization_id, unvalued_addition_id, pending_position_id, stock_position_id, quantity, total_cost, currency_code,
         evidence_type, evidence_reference, evidence_date, posted_by, verification_run_id)
      values (${id}, ${input.organizationId}, ${valuation.sourceId}, ${current.pendingId}, ${input.positionId}, ${preview.quantity}::numeric,
        ${preview.totalCost}::numeric, ${preview.currency}, ${valuation.evidenceType}, ${valuation.evidenceReference}, ${valuation.evidenceDate}::date,
        ${input.actorId}, ${run.id}) returning created_at::text as "postedAt"
    `.execute(tx);
    await sql`
      with layer as (
        insert into costing.cost_layers (organization_id, existing_stock_valuation_id, inventory_item_id, location_id,
          condition_code, original_quantity, base_purchase_cost, currency_code, cost_state, received_at)
        values (${input.organizationId}, ${id}, ${current.inventoryItemId}, ${current.locationId}, ${current.condition},
          ${preview.quantity}::numeric, ${preview.totalCost}::numeric, ${preview.currency}, 'FINALIZED', ${current.sourceDate}::timestamptz)
        returning id
      ) insert into costing.cost_layer_positions (organization_id, cost_layer_id, location_id, condition_code, remaining_quantity)
      select ${input.organizationId}, id, ${current.locationId}, ${current.condition}, ${preview.quantity}::numeric from layer
    `.execute(tx);
    await sql`update costing.pending_cost_positions set remaining_quantity = remaining_quantity - ${preview.quantity}::numeric,
      version = version + 1, updated_at = now() where id = ${current.pendingId} and organization_id = ${input.organizationId}`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      membershipId,
      action: 'costing.existing_stock.valued',
      targetType: 'costing.existing_stock_valuation',
      targetId: id,
      afterDiff: {
        quantity: preview.quantity,
        totalCost: preview.totalCost,
        currency: preview.currency,
        stockPositionId: input.positionId,
      },
    });
    await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'costing.existing_stock.valued',1,'costing.existing_stock_valuation',${id},1,
        ${JSON.stringify({ id, positionId: input.positionId })}::jsonb,now())`.execute(tx);
    const response: PostedInventoryValuationDto = {
      id,
      quantity: preview.quantity,
      totalCost: preview.totalCost,
      currency: preview.currency,
      evidenceReference: valuation.evidenceReference,
      postedAt: posted!.postedAt,
      verificationStatus: run.status,
    };
    await sql`update platform.idempotency_records set status = 'SUCCEEDED', result_entity_type = 'costing.existing_stock_valuation',
      result_entity_id = ${id}, safe_response = ${JSON.stringify(response)}::jsonb, completed_at = now() where id = ${record.id}`.execute(
      tx,
    );
    return response;
  });
}
