import { createHash, randomUUID } from 'node:crypto';

import type {
  InventoryValuationInputDto,
  InventoryValuationPreviewDto,
  InventoryValuationPostingOutcomeDto,
  PostedInventoryValuationDto,
} from '@maevelle/contracts';
import { sql, type Kysely, type Transaction } from 'kysely';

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
import { joinLatestValuationVerification } from './valuation-verification.js';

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
    | 'costing.valuation.review'
    | 'costing.valuation.review.post' = 'costing.valuation.post',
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

const postingOperation = 'costing.existing-stock.post';
type PostingLookup = Pick<Request, 'organizationId' | 'actorId' | 'positionId'> & {
  idempotencyKey: string;
};

async function readPostingOutcome(
  db: Kysely<DatabaseSchema>,
  input: PostingLookup,
  locations: readonly string[] | null,
): Promise<InventoryValuationPostingOutcomeDto> {
  const {
    rows: [found],
  } = await sql<{ valuation: PostedInventoryValuationDto | null }>`
    select result.valuation from platform.idempotency_records command
    left join lateral (
      select command.safe_response || jsonb_build_object('verificationStatus', run.status) as valuation
      from costing.existing_stock_valuations valuation
      join inventory.inventory_level_conditions level on level.organization_id = valuation.organization_id and level.id = valuation.stock_position_id
      join costing.unvalued_inventory_additions addition on addition.organization_id = valuation.organization_id and addition.id = valuation.unvalued_addition_id
      ${joinLatestValuationVerification}
      where command.status = 'SUCCEEDED' and valuation.organization_id = command.organization_id
        and valuation.id = command.result_entity_id and valuation.stock_position_id = ${input.positionId}::uuid
        and (${locations}::uuid[] is null or (level.location_id = any(${locations}::uuid[]) and addition.location_id = any(${locations}::uuid[])))
    ) result on true
    where command.organization_id = ${input.organizationId} and command.principal_type = 'USER' and command.principal_id = ${input.actorId}
      and command.operation_type = ${postingOperation} and command.idempotency_key = ${input.idempotencyKey}
      and (result.valuation is not null or (command.status = 'FAILED_FINAL' and command.result_entity_type = 'inventory.stock_position'
        and command.result_entity_id = ${input.positionId}::uuid))
  `.execute(db);
  if (!found) return { status: 'UNKNOWN' };
  return found.valuation
    ? { status: 'POSTED', valuation: found.valuation }
    : { status: 'ABANDONED' };
}

export async function recoverStockValuationPosting(
  db: Kysely<DatabaseSchema>,
  input: PostingLookup,
  abandon = false,
) {
  return db.transaction().execute(async (tx) => {
    const { locations, membershipId } = await valuationAccess(tx, input);
    const position = await sql`select id from inventory.inventory_level_conditions
      where organization_id = ${input.organizationId} and id = ${input.positionId}::uuid
        and (${locations}::uuid[] is null or location_id = any(${locations}::uuid[]))`.execute(tx);
    if (!position.rows.length)
      throw new CostingDomainError('NOT_FOUND', 'Stock position was not found.');
    if (abandon) {
      // The same unique key serializes this fence with an in-flight post. A committed post wins.
      const fenced = await sql`insert into platform.idempotency_records
        (organization_id, principal_type, principal_id, operation_type, idempotency_key, request_fingerprint, status, result_entity_type, result_entity_id, completed_at)
        values (${input.organizationId}, 'USER', ${input.actorId}, ${postingOperation}, ${input.idempotencyKey},
          ${valuationDigest(['abandoned', input.positionId])}, 'FAILED_FINAL', 'inventory.stock_position', ${input.positionId}, now())
        on conflict do nothing returning id`.execute(tx);
      if (fenced.rows.length)
        await appendAuditEvent(tx, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          actorType: 'USER',
          membershipId,
          action: 'costing.existing_stock.unconfirmed_post_abandoned',
          targetType: 'inventory.stock_position',
          targetId: input.positionId,
        });
    }
    return readPostingOutcome(tx, input, locations);
  });
}

export async function postExistingStockValuation(
  db: Kysely<DatabaseSchema>,
  input: Request & { revision: string; idempotencyKey: string },
): Promise<PostedInventoryValuationDto> {
  const valuation = normalize(input.valuation);
  return db.transaction().execute(async (tx) => {
    const access = await valuationAccess(tx, input);
    return postValuationInTransaction(
      tx,
      { ...input, valuation },
      { ...access, actorType: 'USER' },
    );
  });
}

async function postValuationInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: Request & { revision: string; idempotencyKey: string },
  access: {
    locations: readonly string[] | null;
    membershipId?: string;
    actorType: 'USER' | 'SYSTEM';
  },
): Promise<PostedInventoryValuationDto> {
  const valuation = normalize(input.valuation);
  const { locations, membershipId } = access;
  const record = await claimIdempotencyRecord(tx, {
    organizationId: input.organizationId,
    principalType: access.actorType,
    principalId: input.actorId,
    operationType: postingOperation,
    idempotencyKey: input.idempotencyKey,
    requestFingerprint: valuationDigest([input.positionId, valuation, input.revision]),
  }).catch((error: unknown) => {
    if (error instanceof IdempotencyKeyReuseError)
      throw new CostingDomainError('CONFLICT', error.message);
    throw error;
  });
  if (!record.created) {
    if (access.actorType === 'SYSTEM') {
      const {
        rows: [stored],
      } = await sql<{
        response: PostedInventoryValuationDto;
      }>`select safe_response as response from platform.idempotency_records where id=${record.id} and status='SUCCEEDED'`.execute(
        tx,
      );
      if (stored) return stored.response;
    }
    const replay = await readPostingOutcome(tx, input, locations);
    if (replay.status === 'POSTED') return replay.valuation;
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
    actorType: access.actorType,
    ...(membershipId ? { membershipId } : {}),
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
}

/** Internal fixture operation. No transport exposes system-authorized seeding. */
export async function postSyntheticOpeningStockCostInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    transactionId: string;
    unitCost: string;
    sku: string;
  },
) {
  if (!/^\d{1,15}(\.\d{1,4})?$/.test(input.unitCost) || !/[1-9]/.test(input.unitCost))
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Synthetic fixture cost must be explicit and positive.',
    );
  const {
    rows: [source],
  } = await sql<{
    sourceId: string;
    positionId: string;
    quantity: string;
  }>`select addition.id as "sourceId",level.id as "positionId",addition.quantity::text
    from costing.unvalued_inventory_additions addition
    join inventory.inventory_transactions txn on txn.organization_id=addition.organization_id and txn.id=addition.inventory_transaction_id
    join inventory.inventory_level_conditions level
      on level.organization_id=addition.organization_id and level.inventory_item_id=addition.inventory_item_id and level.location_id=addition.location_id and level.condition_code=addition.condition_code
    where addition.organization_id=${input.organizationId} and addition.inventory_transaction_id=${input.transactionId} and addition.reason_code='OPENING_BALANCE' and txn.reason_text like 'Seed inventory for %'`.execute(
    tx,
  );
  if (!source)
    throw new CostingDomainError('NOT_FOUND', 'The synthetic opening source was not found.');
  const reference = `Synthetic development fixture: ${input.sku}`;
  const {
    rows: [existing],
  } = await sql<{
    record: PostedInventoryValuationDto;
  }>`select jsonb_build_object('id',v.id,'quantity',v.quantity::text,'totalCost',v.total_cost::text,'currency',v.currency_code,
    'evidenceReference',v.evidence_reference,'postedAt',v.created_at,'verificationStatus',run.status) as record
    from costing.existing_stock_valuations v join platform.integrity_runs run on run.id=v.verification_run_id
    where v.organization_id=${input.organizationId} and v.unvalued_addition_id=${source.sourceId}
      and v.quantity=${source.quantity}::numeric and v.total_cost=${source.quantity}::numeric*${input.unitCost}::numeric and v.evidence_reference=${reference}`.execute(
    tx,
  );
  if (existing) return existing.record;
  const valuation: InventoryValuationInputDto = {
    sourceId: source.sourceId,
    quantity: source.quantity,
    amount: input.unitCost,
    amountKind: 'UNIT',
    evidenceType: 'OPENING_STOCK_SCHEDULE',
    evidenceReference: reference,
    evidenceDate: '2026-01-01',
  };
  const request = { ...input, positionId: source.positionId, valuation };
  const { preview } = await prepare(tx, request, null);
  return postValuationInTransaction(
    tx,
    { ...request, revision: preview.revision, idempotencyKey: `seed-opening:${source.sourceId}` },
    { locations: null, actorType: 'SYSTEM' },
  );
}

export async function postSyntheticOpeningStockCost(
  db: Kysely<DatabaseSchema>,
  input: Parameters<typeof postSyntheticOpeningStockCostInTransaction>[1],
) {
  if (db.isTransaction)
    return postSyntheticOpeningStockCostInTransaction(db as Transaction<DatabaseSchema>, input);
  return db.transaction().execute((tx) => postSyntheticOpeningStockCostInTransaction(tx, input));
}
