import { sql, type Kysely, type Transaction } from 'kysely';

import type { DatabaseSchema } from './index.js';
import {
  findInventoryValuationDiscrepancies,
  findPendingCostQuantityDiscrepancies,
} from './inventory-valuation.js';
import { recordInventoryLossCost } from './inventory-loss-cost.js';
import { historicalSourceQuantities } from './historical-stock-cost.js';
import { appendAuditEvent } from './platform.js';

export { getInventoryValuationDetail, listInventoryValuationQueue } from './inventory-valuation.js';
export {
  postExistingStockCorrection,
  previewExistingStockCorrection,
} from './correct-inventory-valuation.js';
export {
  decideHistoricalStockCostReview,
  submitHistoricalStockCostReview,
} from './historical-stock-cost.js';
export {
  postExistingStockValuation,
  previewExistingStockValuation,
  recoverStockValuationPosting,
} from './post-inventory-valuation.js';
export { retryStockValuationVerification } from './valuation-verification.js';
export { postHistoricalCost, previewHistoricalCostPosting } from './historical-cost-posting.js';
export { listCostingJournal, retryHistoricalCostVerification } from './costing-journal.js';

type Executor = Kysely<DatabaseSchema> | Transaction<DatabaseSchema>;
export type AllocationMethod =
  | 'EQUAL'
  | 'QUANTITY'
  | 'PURCHASE_VALUE'
  | 'WEIGHT'
  | 'VOLUME'
  | 'CHARGEABLE_WEIGHT'
  | 'PERCENTAGE'
  | 'MANUAL'
  | 'DIRECT';

export class CostingDomainError extends Error {
  public constructor(
    public readonly code: 'NOT_FOUND' | 'VALIDATION_FAILED' | 'CONFLICT' | 'INVALID_TRANSITION',
    message: string,
  ) {
    super(message);
    this.name = 'CostingDomainError';
  }
}

const moneyScale = 10_000n;
const quantityScale = 1_000_000n;

function fixed(value: string, scale: bigint): bigint {
  const negative = value.trim().startsWith('-');
  const raw = negative ? value.trim().slice(1) : value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(raw))
    throw new CostingDomainError('VALIDATION_FAILED', 'A decimal value is invalid.');
  const [whole = '0', originalFraction = ''] = raw.split('.');
  const fraction = originalFraction.replace(/0+$/, '');
  const digits = scale.toString().length - 1;
  if (fraction.length > digits)
    throw new CostingDomainError('VALIDATION_FAILED', `Value exceeds ${digits} decimal places.`);
  const result = BigInt(whole) * scale + BigInt((fraction + '0'.repeat(digits)).slice(0, digits));
  return negative ? -result : result;
}
function decimal(value: bigint, scale: bigint): string {
  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  const places = scale.toString().length - 1;
  const whole = absolute / scale;
  const fraction = (absolute % scale).toString().padStart(places, '0');
  return `${sign}${whole}.${fraction}`;
}
function cents(value: string): bigint {
  return fixed(value, moneyScale);
}

export interface AllocationPreview {
  readonly targetId: string;
  readonly shipmentAllocationId: string;
  readonly amount: string;
}

/** Exact largest-remainder allocation at committed money precision. */
export function allocateDeterministically(
  amount: string,
  targets: readonly { id: string; shipmentAllocationId: string; basis: string }[],
): readonly AllocationPreview[] {
  const total = cents(amount);
  const sign = total < 0n ? -1n : 1n;
  const absolute = total < 0n ? -total : total;
  const rows = targets.map((target) => ({ ...target, basis: fixed(target.basis, quantityScale) }));
  const totalBasis = rows.reduce((sum, row) => sum + row.basis, 0n);
  if (totalBasis <= 0n)
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Allocation requires positive eligible basis values.',
    );
  const computed = rows.map((row) => {
    const numerator = absolute * row.basis;
    return { ...row, amount: numerator / totalBasis, remainder: numerator % totalBasis };
  });
  let remaining = absolute - computed.reduce((sum, row) => sum + row.amount, 0n);
  for (const row of [...computed].sort((a, b) =>
    b.remainder === a.remainder ? a.id.localeCompare(b.id) : b.remainder > a.remainder ? 1 : -1,
  )) {
    if (!remaining) break;
    row.amount += 1n;
    remaining -= 1n;
  }
  return computed
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((row) => ({
      targetId: row.id,
      shipmentAllocationId: row.shipmentAllocationId,
      amount: decimal(row.amount * sign, moneyScale),
    }));
}

function number(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
}

async function assertRevisionMutable(
  executor: Executor,
  organizationId: string,
  revisionId: string,
) {
  const result = await sql<{
    status: string;
    worksheet_id: string;
    shipment_id: string;
    base_currency_code: string;
    revision_kind: 'INITIAL' | 'ADJUSTMENT' | 'CREDIT';
    supersedes_revision_id: string | null;
  }>`
    select revision.status, revision.worksheet_id, worksheet.shipment_id, worksheet.base_currency_code, revision.revision_kind, revision.supersedes_revision_id
    from landed_cost.worksheet_revisions revision join landed_cost.worksheets worksheet on worksheet.id = revision.worksheet_id
    where revision.organization_id = ${organizationId} and revision.id = ${revisionId} for update
  `.execute(executor);
  const row = result.rows[0];
  if (!row) throw new CostingDomainError('NOT_FOUND', 'Landed Cost Revision was not found.');
  if (row.status !== 'DRAFT')
    throw new CostingDomainError('INVALID_TRANSITION', 'Only a draft revision can be changed.');
  return row;
}

/** Opens an immutable adjustment/credit revision without changing finalized evidence. */
export async function createLandedCostRevision(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    worksheetId: string;
    kind: 'ADJUSTMENT' | 'CREDIT';
  },
): Promise<{ revisionId: string }> {
  return db.transaction().execute(async (tx) => {
    const worksheet = await sql<{
      id: string;
      current_revision_id: string | null;
    }>`select id, current_revision_id from landed_cost.worksheets where organization_id = ${input.organizationId} and id = ${input.worksheetId} for update`.execute(
      tx,
    );
    const current = worksheet.rows[0];
    if (!current || !current.current_revision_id)
      throw new CostingDomainError('NOT_FOUND', 'Landed Cost Worksheet was not found.');
    const prior = await sql<{
      revision_number: string;
      status: string;
    }>`select revision_number::text, status from landed_cost.worksheet_revisions where organization_id = ${input.organizationId} and id = ${current.current_revision_id} for update`.execute(
      tx,
    );
    if (prior.rows[0]?.status !== 'FINALIZED')
      throw new CostingDomainError(
        'INVALID_TRANSITION',
        'A new revision requires the current revision to be finalized.',
      );
    const created = await sql<{
      id: string;
    }>`insert into landed_cost.worksheet_revisions (organization_id, worksheet_id, revision_number, revision_kind, supersedes_revision_id, created_by_actor_id) values (${input.organizationId}, ${input.worksheetId}, ${Number(prior.rows[0]!.revision_number) + 1}, ${input.kind}, ${current.current_revision_id}::uuid, ${input.actorId}) returning id`.execute(
      tx,
    );
    const revisionId = created.rows[0]!.id;
    await sql`insert into landed_cost.allocation_targets (organization_id, worksheet_revision_id, shipment_allocation_id, eligible_quantity, purchase_value, weight, volume, chargeable_weight, percentage, manual_amount) select organization_id, ${revisionId}::uuid, shipment_allocation_id, eligible_quantity, purchase_value, weight, volume, chargeable_weight, percentage, manual_amount from landed_cost.allocation_targets where worksheet_revision_id = ${current.current_revision_id}`.execute(
      tx,
    );
    await sql`update landed_cost.worksheets set current_revision_id = ${revisionId}::uuid, status = 'DRAFT', finalized_at = null, version = version + 1 where id = ${input.worksheetId}`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: `landed_cost.revision.${input.kind.toLowerCase()}.created`,
      targetType: 'landed_cost.revision',
      targetId: revisionId,
    });
    return { revisionId };
  });
}

/** Discards an open draft adjustment/credit revision and reverts the worksheet to the superseded finalized revision. */
export async function discardLandedCostDraftRevision(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    worksheetId: string;
    revisionId: string;
  },
): Promise<{ worksheetId: string; restoredRevisionId: string }> {
  return db.transaction().execute(async (tx) => {
    const worksheet = await sql<{
      id: string;
      current_revision_id: string | null;
    }>`select id, current_revision_id from landed_cost.worksheets where organization_id = ${input.organizationId} and id = ${input.worksheetId} for update`.execute(
      tx,
    );
    const current = worksheet.rows[0];
    if (!current) throw new CostingDomainError('NOT_FOUND', 'Landed Cost Worksheet was not found.');

    const revision = await sql<{
      id: string;
      status: string;
      supersedes_revision_id: string | null;
    }>`select id, status, supersedes_revision_id from landed_cost.worksheet_revisions where organization_id = ${input.organizationId} and id = ${input.revisionId} and worksheet_id = ${input.worksheetId} for update`.execute(
      tx,
    );
    const target = revision.rows[0];
    if (!target) throw new CostingDomainError('NOT_FOUND', 'Worksheet revision was not found.');

    if (target.status !== 'DRAFT') {
      throw new CostingDomainError('INVALID_TRANSITION', 'Only a draft revision can be discarded.');
    }
    if (!target.supersedes_revision_id) {
      throw new CostingDomainError(
        'INVALID_TRANSITION',
        'The initial worksheet revision cannot be discarded.',
      );
    }

    const prior = await sql<{
      id: string;
      status: string;
      finalized_at: string | null;
    }>`select id, status, finalized_at::text from landed_cost.worksheet_revisions where organization_id = ${input.organizationId} and id = ${target.supersedes_revision_id} for update`.execute(
      tx,
    );
    const priorRev = prior.rows[0];
    if (!priorRev) {
      throw new CostingDomainError('NOT_FOUND', 'Prior finalized revision was not found.');
    }

    // Delete child records for this draft revision
    await sql`delete from landed_cost.component_allocations where organization_id = ${input.organizationId} and cost_component_id in (select id from landed_cost.cost_components where worksheet_revision_id = ${input.revisionId}::uuid)`.execute(
      tx,
    );
    await sql`delete from landed_cost.cost_components where organization_id = ${input.organizationId} and worksheet_revision_id = ${input.revisionId}::uuid`.execute(
      tx,
    );
    await sql`delete from landed_cost.allocation_targets where organization_id = ${input.organizationId} and worksheet_revision_id = ${input.revisionId}::uuid`.execute(
      tx,
    );
    await sql`delete from landed_cost.acquisition_cost_results where organization_id = ${input.organizationId} and worksheet_revision_id = ${input.revisionId}::uuid`.execute(
      tx,
    );

    // Revert worksheet pointer and status
    await sql`update landed_cost.worksheets set current_revision_id = ${priorRev.id}::uuid, status = 'FINALIZED', finalized_at = ${priorRev.finalized_at}::timestamptz, version = version + 1 where id = ${input.worksheetId}`.execute(
      tx,
    );

    // Delete the draft revision itself
    await sql`delete from landed_cost.worksheet_revisions where organization_id = ${input.organizationId} and id = ${input.revisionId}::uuid`.execute(
      tx,
    );

    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'landed_cost.revision.discarded',
      targetType: 'landed_cost.worksheet',
      targetId: input.worksheetId,
    });

    return { worksheetId: input.worksheetId, restoredRevisionId: priorRev.id };
  });
}

export async function createLandedCostWorksheet(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    shipmentId: string;
    baseCurrencyCode?: string;
    notes?: string;
  },
): Promise<{ id: string; revisionId: string }> {
  return db.transaction().execute(async (tx) => {
    const shipment = await sql<{
      id: string;
      status: string;
      receiving_status: string;
    }>`select id, status, receiving_status from inbound_shipment.shipments where organization_id = ${input.organizationId} and id = ${input.shipmentId} for update`.execute(
      tx,
    );
    if (!shipment.rows[0])
      throw new CostingDomainError('NOT_FOUND', 'Inbound Shipment was not found.');
    if (shipment.rows[0].status !== 'ARRIVED' || shipment.rows[0].receiving_status !== 'RECEIVED')
      throw new CostingDomainError(
        'INVALID_TRANSITION',
        'Finish receiving the shipment before starting landed cost.',
      );
    const currency = await sql<{
      currency_code: string;
      count: string;
    }>`select min(purchase.currency_code) as currency_code, count(distinct purchase.currency_code)::text as count from inbound_shipment.purchase_line_allocations allocation join procurement.purchase_lines line on line.id = allocation.purchase_line_id join procurement.purchases purchase on purchase.id = line.purchase_id where allocation.organization_id = ${input.organizationId} and allocation.shipment_id = ${input.shipmentId}`.execute(
      tx,
    );
    const shipmentCurrency = currency.rows[0];
    if (!shipmentCurrency || shipmentCurrency.count !== '1')
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        'A landed-cost worksheet needs one purchase currency per shipment.',
      );
    if (input.baseCurrencyCode && input.baseCurrencyCode !== shipmentCurrency.currency_code)
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        'Worksheet currency must match the shipment purchase currency.',
      );
    const existing = await sql<{
      id: string;
    }>`select id from landed_cost.worksheets where organization_id = ${input.organizationId} and shipment_id = ${input.shipmentId}`.execute(
      tx,
    );
    if (existing.rows[0])
      throw new CostingDomainError(
        'CONFLICT',
        'This shipment already has a landed-cost worksheet. Open it instead of creating another.',
      );
    const worksheet = await sql<{
      id: string;
    }>`insert into landed_cost.worksheets (organization_id, shipment_id, worksheet_number, base_currency_code, notes, created_by_actor_id) values (${input.organizationId}, ${input.shipmentId}, ${number('LCW')}, ${shipmentCurrency.currency_code}, ${input.notes ?? null}, ${input.actorId}) returning id`.execute(
      tx,
    );
    const id = worksheet.rows[0]!.id;
    const revision = await sql<{
      id: string;
    }>`insert into landed_cost.worksheet_revisions (organization_id, worksheet_id, revision_number, created_by_actor_id) values (${input.organizationId}, ${id}, 1, ${input.actorId}) returning id`.execute(
      tx,
    );
    const revisionId = revision.rows[0]!.id;
    await sql`update landed_cost.worksheets set current_revision_id = ${revisionId}::uuid where id = ${id}`.execute(
      tx,
    );
    const targets = await sql<{
      id: string;
      received_quantity: string;
      net_unit_cost: string;
    }>`
      select allocation.id, sum(receipt_line.quantity)::text as received_quantity,
        (line.unit_price - coalesce((
          select sum(discount_allocation.allocated_amount)
          from procurement.purchase_adjustment_allocations discount_allocation
          join procurement.purchase_adjustments adjustment on adjustment.id = discount_allocation.adjustment_id
          where discount_allocation.organization_id = line.organization_id
            and discount_allocation.purchase_line_id = line.id
            and adjustment.adjustment_type = 'DISCOUNT'
        ), 0) / line.quantity)::numeric(24,8)::text as net_unit_cost
      from inbound_shipment.purchase_line_allocations allocation join procurement.purchase_lines line on line.id = allocation.purchase_line_id
      join receiving.inbound_receipt_lines receipt_line on receipt_line.shipment_allocation_id = allocation.id and receipt_line.organization_id = allocation.organization_id
      where allocation.organization_id = ${input.organizationId} and allocation.shipment_id = ${input.shipmentId}
      group by allocation.id, line.id order by allocation.id
    `.execute(tx);
    for (const target of targets.rows)
      await sql`insert into landed_cost.allocation_targets (organization_id, worksheet_revision_id, shipment_allocation_id, eligible_quantity, purchase_value) values (${input.organizationId}, ${revisionId}, ${target.id}, ${target.received_quantity}::numeric, (${target.received_quantity}::numeric * ${target.net_unit_cost}::numeric))`.execute(
        tx,
      );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'landed_cost.worksheet.created',
      targetType: 'landed_cost.worksheet',
      targetId: id,
    });
    return { id, revisionId };
  });
}

export async function addLandedCostComponent(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    revisionId: string;
    costType: string;
    scope: 'GLOBAL' | 'DIRECT';
    directShipmentAllocationId?: string;
    originalAmount: string;
    originalCurrencyCode: string;
    fxRate?: string;
    fxSource?: string;
    valueStatus: 'ESTIMATED' | 'ACTUAL' | 'CREDIT';
    allocationMethod: AllocationMethod;
    reference?: string;
    notes?: string;
    financeExpenseId?: string;
  },
): Promise<{ id: string }> {
  return db.transaction().execute(async (tx) => {
    const revision = await assertRevisionMutable(tx, input.organizationId, input.revisionId);
    if (input.financeExpenseId) {
      const expense = await sql<{
        currency_code: string;
        amount: string;
        status: string;
        source_domain: string | null;
        source_id: string | null;
      }>`select currency_code, amount::text, status, source_domain, source_id::text from finance.expenses where organization_id = ${input.organizationId} and id = ${input.financeExpenseId} for key share`.execute(
        tx,
      );
      const row = expense.rows[0];
      if (!row || row.status === 'CANCELLED')
        throw new CostingDomainError('NOT_FOUND', 'An active Finance expense was not found.');
      if (
        row.currency_code !== input.originalCurrencyCode ||
        cents(row.amount) !== cents(input.originalAmount)
      )
        throw new CostingDomainError(
          'VALIDATION_FAILED',
          'The linked Finance expense must use the same source currency and amount.',
        );
      if (
        row.source_domain !== 'inbound_shipment.shipment' ||
        row.source_id !== revision.shipment_id
      )
        throw new CostingDomainError(
          'VALIDATION_FAILED',
          'The linked Finance expense must belong to this inbound shipment.',
        );
    }
    const original = cents(input.originalAmount);
    if (!original || (original < 0n && input.valueStatus !== 'CREDIT'))
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        'Acquisition cost must be non-zero; only credits may be negative.',
      );
    if (input.scope === 'DIRECT' && !input.directShipmentAllocationId)
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        'Direct cost needs one Shipment Item target.',
      );
    if (input.scope === 'GLOBAL' && input.allocationMethod === 'DIRECT')
      throw new CostingDomainError('VALIDATION_FAILED', 'Direct allocation must use direct scope.');
    const needsFx = input.originalCurrencyCode !== revision.base_currency_code;
    if (needsFx && !input.fxRate)
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        'A manual FX snapshot is required for cross-currency cost.',
      );
    const rate = input.fxRate ? fixed(input.fxRate, 1_000_000_000_000n) : 1_000_000_000_000n;
    const converted = (original * rate) / 1_000_000_000_000n;
    const row = await sql<{
      id: string;
    }>`insert into landed_cost.cost_components (organization_id, worksheet_revision_id, cost_type, reference, finance_expense_id, scope, direct_shipment_allocation_id, original_amount, original_currency_code, fx_rate, fx_rate_recorded_at, fx_source, worksheet_amount, value_status, allocation_method, notes) values (${input.organizationId}, ${input.revisionId}, ${input.costType}, ${input.reference ?? null}, ${input.financeExpenseId ?? null}::uuid, ${input.scope}, ${input.directShipmentAllocationId ?? null}::uuid, ${decimal(original, moneyScale)}::numeric, ${input.originalCurrencyCode}, ${needsFx ? input.fxRate! : null}::numeric, ${needsFx ? sql`now()` : null}, ${input.fxSource ?? null}, ${decimal(converted, moneyScale)}::numeric, ${input.valueStatus}, ${input.scope === 'DIRECT' ? 'DIRECT' : input.allocationMethod}, ${input.notes ?? null}) returning id`.execute(
      tx,
    );
    return { id: row.rows[0]!.id };
  });
}

export async function deleteLandedCostComponent(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    componentId: string;
  },
): Promise<void> {
  return db.transaction().execute(async (tx) => {
    const comp = await sql<{ id: string; status: string }>`
      select c.id, r.status
      from landed_cost.cost_components c
      join landed_cost.worksheet_revisions r on r.id = c.worksheet_revision_id
      where c.organization_id = ${input.organizationId} and c.id = ${input.componentId}
      for update of c
    `.execute(tx);
    if (!comp.rows[0]) throw new CostingDomainError('NOT_FOUND', 'Cost component was not found.');
    if (comp.rows[0].status !== 'DRAFT')
      throw new CostingDomainError('INVALID_TRANSITION', 'Only draft components can be removed.');

    await sql`delete from landed_cost.component_allocations where organization_id = ${input.organizationId} and cost_component_id = ${input.componentId}`.execute(
      tx,
    );
    await sql`delete from landed_cost.cost_components where organization_id = ${input.organizationId} and id = ${input.componentId}`.execute(
      tx,
    );
  });
}

async function previewComponent(
  executor: Executor,
  organizationId: string,
  componentId: string,
): Promise<readonly AllocationPreview[]> {
  const component = await sql<{
    worksheet_amount: string;
    allocation_method: AllocationMethod;
    direct_shipment_allocation_id: string | null;
    revision_id: string;
  }>`select worksheet_amount::text, allocation_method, direct_shipment_allocation_id, worksheet_revision_id as revision_id from landed_cost.cost_components where organization_id = ${organizationId} and id = ${componentId}`.execute(
    executor,
  );
  const row = component.rows[0];
  if (!row) throw new CostingDomainError('NOT_FOUND', 'Cost component was not found.');
  const targets = await sql<{
    id: string;
    shipment_allocation_id: string;
    eligible_quantity: string;
    purchase_value: string | null;
    weight: string | null;
    volume: string | null;
    chargeable_weight: string | null;
    percentage: string | null;
    manual_amount: string | null;
  }>`select id, shipment_allocation_id, eligible_quantity::text, purchase_value::text, weight::text, volume::text, chargeable_weight::text, percentage::text, manual_amount::text from landed_cost.allocation_targets where organization_id = ${organizationId} and worksheet_revision_id = ${row.revision_id} order by id`.execute(
    executor,
  );
  const map: Record<AllocationMethod, keyof (typeof targets.rows)[number] | undefined> = {
    EQUAL: undefined,
    QUANTITY: 'eligible_quantity',
    PURCHASE_VALUE: 'purchase_value',
    WEIGHT: 'weight',
    VOLUME: 'volume',
    CHARGEABLE_WEIGHT: 'chargeable_weight',
    PERCENTAGE: 'percentage',
    MANUAL: 'manual_amount',
    DIRECT: undefined,
  };
  if (row.allocation_method === 'DIRECT') {
    const target = targets.rows.find(
      (item) => item.shipment_allocation_id === row.direct_shipment_allocation_id,
    );
    if (!target)
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        'Direct cost target is not part of this Shipment.',
      );
    return [
      {
        targetId: target.id,
        shipmentAllocationId: target.shipment_allocation_id,
        amount: row.worksheet_amount,
      },
    ];
  }
  const field = map[row.allocation_method];
  const allocationTargets = targets.rows.map((target) => {
    const basis = field ? target[field] : '1';
    if (basis === null || fixed(basis, quantityScale) <= 0n)
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        `${row.allocation_method} allocation requires complete positive target metadata.`,
      );
    return { id: target.id, shipmentAllocationId: target.shipment_allocation_id, basis };
  });
  if (row.allocation_method === 'PERCENTAGE') {
    const percent = allocationTargets.reduce(
      (sum, item) => sum + fixed(item.basis, quantityScale),
      0n,
    );
    if (percent !== 100n * quantityScale)
      throw new CostingDomainError('VALIDATION_FAILED', 'Percentages must total exactly 100.');
  }
  if (row.allocation_method === 'MANUAL') {
    const manualTotal = allocationTargets.reduce((sum, item) => sum + cents(item.basis), 0n);
    if (manualTotal !== cents(row.worksheet_amount))
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        'Manual allocations must total the component amount exactly.',
      );
    return allocationTargets.map((item) => ({
      targetId: item.id,
      shipmentAllocationId: item.shipmentAllocationId,
      amount: decimal(cents(item.basis), moneyScale),
    }));
  }
  return allocateDeterministically(row.worksheet_amount, allocationTargets);
}

export async function previewLandedCostWorksheet(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; revisionId: string },
): Promise<{ components: readonly { id: string; allocations: readonly AllocationPreview[] }[] }> {
  const revision = await sql<{ id: string }>`
    select id from landed_cost.worksheet_revisions
    where organization_id = ${input.organizationId} and id = ${input.revisionId}
  `.execute(db);
  if (!revision.rows[0])
    throw new CostingDomainError('NOT_FOUND', 'Landed Cost Revision was not found.');
  const components = await sql<{
    id: string;
  }>`select id from landed_cost.cost_components where organization_id = ${input.organizationId} and worksheet_revision_id = ${input.revisionId} order by id`.execute(
    db,
  );
  return {
    components: await Promise.all(
      components.rows.map(async (component) => ({
        id: component.id,
        allocations: await previewComponent(db, input.organizationId, component.id),
      })),
    ),
  };
}

/** Cost layers are created with receipt truth, even when final freight is not known yet. */
export async function createProvisionalCostLayersForInboundReceiptInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: { organizationId: string; receiptId: string; locationId: string },
): Promise<void> {
  const lines = await sql<{
    receipt_line_id: string;
    allocation_id: string;
    inventory_item_id: string;
    condition_code: string;
    quantity: string;
    net_unit_cost: string;
    currency_code: string;
    posted_at: string;
  }>`
    select receipt_line.id as receipt_line_id, receipt_line.shipment_allocation_id as allocation_id, item.id as inventory_item_id, receipt_line.condition_code, receipt_line.quantity::text,
      (purchase_line.unit_price - coalesce((
        select sum(discount_allocation.allocated_amount)
        from procurement.purchase_adjustment_allocations discount_allocation
        join procurement.purchase_adjustments adjustment on adjustment.id = discount_allocation.adjustment_id
        where discount_allocation.organization_id = purchase_line.organization_id
          and discount_allocation.purchase_line_id = purchase_line.id
          and adjustment.adjustment_type = 'DISCOUNT'
      ), 0) / purchase_line.quantity)::numeric(24,8)::text as net_unit_cost,
      purchase.currency_code, receipt.posted_at::text
    from receiving.inbound_receipt_lines receipt_line join receiving.inbound_receipts receipt on receipt.id = receipt_line.inbound_receipt_id
    join inbound_shipment.purchase_line_allocations allocation on allocation.id = receipt_line.shipment_allocation_id
    join procurement.purchase_lines purchase_line on purchase_line.id = allocation.purchase_line_id join procurement.purchases purchase on purchase.id = purchase_line.purchase_id
    join inventory.inventory_items item on item.organization_id = receipt_line.organization_id and item.variant_id = receipt_line.variant_id
    where receipt_line.organization_id = ${input.organizationId} and receipt_line.inbound_receipt_id = ${input.receiptId} order by receipt_line.id
  `.execute(tx);
  for (const line of lines.rows) {
    const inserted = await sql<{
      id: string;
    }>`insert into costing.cost_layers (organization_id, inbound_receipt_line_id, shipment_allocation_id, inventory_item_id, location_id, condition_code, original_quantity, base_purchase_cost, currency_code, received_at) values (${input.organizationId}, ${line.receipt_line_id}, ${line.allocation_id}, ${line.inventory_item_id}, ${input.locationId}, ${line.condition_code}, ${line.quantity}::numeric, (${line.quantity}::numeric * ${line.net_unit_cost}::numeric)::numeric(24,8), ${line.currency_code}, ${line.posted_at}::timestamptz) returning id`.execute(
      tx,
    );
    await sql`insert into costing.cost_layer_positions (organization_id, cost_layer_id, location_id, condition_code, remaining_quantity) values (${input.organizationId}, ${inserted.rows[0]!.id}, ${input.locationId}, ${line.condition_code}, ${line.quantity}::numeric)`.execute(
      tx,
    );
  }
}

export async function reverseProvisionalCostLayersForInboundReceiptInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: { organizationId: string; receiptId: string },
): Promise<void> {
  const layerIds = await sql<{ id: string }>`
    select layer.id
    from costing.cost_layers layer
    join receiving.inbound_receipt_lines line on line.id = layer.inbound_receipt_line_id
    where layer.organization_id = ${input.organizationId}
      and line.inbound_receipt_id = ${input.receiptId}
  `.execute(tx);
  for (const row of layerIds.rows) {
    await sql`
      update costing.cost_layer_positions
      set remaining_quantity = 0, updated_at = now()
      where organization_id = ${input.organizationId} and cost_layer_id = ${row.id}
    `.execute(tx);
  }
}

type CurrentCostPosition = {
  source_kind: 'ACQUISITION' | 'RETURN' | 'PENDING';
  position_id: string;
  source_layer_id: string;
  remaining: string;
  source_date: string;
};

type ValuedCostPosition = CurrentCostPosition & { source_kind: 'ACQUISITION' | 'RETURN' };

function lockPendingCostPositions(
  tx: Transaction<DatabaseSchema>,
  input: { organizationId: string; inventoryItemId: string; locationId: string; condition: string },
) {
  return sql<CurrentCostPosition>`
    select 'PENDING'::text as source_kind, position.id as position_id,
      addition.id as source_layer_id, position.remaining_quantity::text as remaining,
      source.occurred_at::text as source_date
    from costing.pending_cost_positions position
    join costing.unvalued_inventory_additions addition
      on addition.organization_id = position.organization_id and addition.id = position.unvalued_addition_id
    join inventory.inventory_transactions source
      on source.organization_id = addition.organization_id and source.id = addition.inventory_transaction_id
    where position.organization_id = ${input.organizationId}
      and addition.inventory_item_id = ${input.inventoryItemId}::uuid
      and position.location_id = ${input.locationId}::uuid
      and position.condition_code = ${input.condition} and position.remaining_quantity > 0
    order by source.occurred_at, addition.id
    for update of position
  `.execute(tx);
}

async function lockCurrentCostPositions(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    inventoryItemId: string;
    locationId: string;
    condition: string;
  },
): Promise<ValuedCostPosition[]> {
  const acquired = await sql<ValuedCostPosition>`
    select 'ACQUISITION'::text as source_kind, position.id as position_id,
      layer.id as source_layer_id, position.remaining_quantity::text as remaining,
      layer.received_at::text as source_date
    from costing.cost_layer_positions position
    join costing.cost_layers layer on layer.id = position.cost_layer_id
    where position.organization_id = ${input.organizationId}
      and layer.inventory_item_id = ${input.inventoryItemId}::uuid
      and position.location_id = ${input.locationId}::uuid
      and position.condition_code = ${input.condition}
      and position.remaining_quantity > 0
    order by layer.received_at, layer.id
    for update of position
  `.execute(tx);
  const returned = await sql<ValuedCostPosition>`
    select 'RETURN'::text as source_kind, position.id as position_id,
      layer.id as source_layer_id, position.remaining_quantity::text as remaining,
      layer.created_at::text as source_date
    from costing.return_cost_layer_positions position
    join costing.return_cost_layers layer on layer.id = position.return_cost_layer_id
    where position.organization_id = ${input.organizationId}
      and layer.inventory_item_id = ${input.inventoryItemId}::uuid
      and position.location_id = ${input.locationId}::uuid
      and position.condition_code = ${input.condition}
      and position.remaining_quantity > 0
    order by layer.created_at, layer.id
    for update of position
  `.execute(tx);
  return [...acquired.rows, ...returned.rows].sort(
    (left, right) =>
      left.source_date.localeCompare(right.source_date) ||
      left.source_layer_id.localeCompare(right.source_layer_id),
  );
}

async function debitCostPosition(
  tx: Transaction<DatabaseSchema>,
  position: CurrentCostPosition,
  quantity: string,
): Promise<void> {
  if (position.source_kind === 'ACQUISITION') {
    await sql`update costing.cost_layer_positions set remaining_quantity = remaining_quantity - ${quantity}::numeric, version = version + 1, updated_at = now() where id = ${position.position_id}`.execute(
      tx,
    );
  } else if (position.source_kind === 'RETURN') {
    await sql`update costing.return_cost_layer_positions set remaining_quantity = remaining_quantity - ${quantity}::numeric, version = version + 1, updated_at = now() where id = ${position.position_id}`.execute(
      tx,
    );
  } else {
    await sql`update costing.pending_cost_positions set remaining_quantity = remaining_quantity - ${quantity}::numeric, version = version + 1, updated_at = now() where id = ${position.position_id}`.execute(
      tx,
    );
  }
}

async function creditCostPosition(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    sourceKind: CurrentCostPosition['source_kind'];
    sourceLayerId: string;
    locationId: string;
    condition: string;
    quantity: string;
  },
): Promise<void> {
  if (input.sourceKind === 'ACQUISITION') {
    await sql`insert into costing.cost_layer_positions (organization_id, cost_layer_id, location_id, condition_code, remaining_quantity) values (${input.organizationId}, ${input.sourceLayerId}, ${input.locationId}, ${input.condition}, ${input.quantity}::numeric) on conflict (organization_id, cost_layer_id, location_id, condition_code) do update set remaining_quantity = costing.cost_layer_positions.remaining_quantity + excluded.remaining_quantity, version = costing.cost_layer_positions.version + 1, updated_at = now()`.execute(
      tx,
    );
  } else if (input.sourceKind === 'RETURN') {
    await sql`insert into costing.return_cost_layer_positions (organization_id, return_cost_layer_id, location_id, condition_code, remaining_quantity) values (${input.organizationId}, ${input.sourceLayerId}, ${input.locationId}, ${input.condition}, ${input.quantity}::numeric) on conflict (organization_id, return_cost_layer_id, location_id, condition_code) do update set remaining_quantity = costing.return_cost_layer_positions.remaining_quantity + excluded.remaining_quantity, version = costing.return_cost_layer_positions.version + 1, updated_at = now()`.execute(
      tx,
    );
  } else {
    await sql`insert into costing.pending_cost_positions (organization_id, unvalued_addition_id, location_id, condition_code, remaining_quantity)
      values (${input.organizationId}, ${input.sourceLayerId}, ${input.locationId}, ${input.condition}, ${input.quantity}::numeric)
      on conflict (organization_id, unvalued_addition_id, location_id, condition_code) do update
      set remaining_quantity = costing.pending_cost_positions.remaining_quantity + excluded.remaining_quantity,
        version = costing.pending_cost_positions.version + 1, updated_at = now()`.execute(tx);
  }
}

type CostSlice = {
  sourceKind: CurrentCostPosition['source_kind'];
  sourceLayerId: string;
  quantity: string;
};

function costSourceColumns(slice: Pick<CostSlice, 'sourceKind' | 'sourceLayerId'>) {
  return sql.join(
    (['ACQUISITION', 'RETURN', 'PENDING'] as const).map(
      (kind) => sql`${slice.sourceKind === kind ? slice.sourceLayerId : null}::uuid`,
    ),
  );
}

async function takeCostPositions(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    inventoryItemId: string;
    locationId: string;
    condition: string;
    quantity: string;
  },
): Promise<readonly CostSlice[]> {
  const valued = await lockCurrentCostPositions(tx, input);
  // Preserve the existing valued-layer priority while tracking pending stock separately.
  const pending = await lockPendingCostPositions(tx, input);
  return takePositionSlices(tx, [...valued, ...pending.rows], input.quantity);
}

async function takePositionSlices(
  tx: Transaction<DatabaseSchema>,
  positions: readonly CurrentCostPosition[],
  requested: string,
): Promise<readonly CostSlice[]> {
  let remaining = fixed(requested, quantityScale);
  const taken: CostSlice[] = [];
  for (const position of positions) {
    if (remaining <= 0n) break;
    const available = fixed(position.remaining, quantityScale);
    const amount = available < remaining ? available : remaining;
    if (amount <= 0n) continue;
    const quantity = decimal(amount, quantityScale);
    await debitCostPosition(tx, position, quantity);
    taken.push({
      sourceKind: position.source_kind,
      sourceLayerId: position.source_layer_id,
      quantity,
    });
    remaining -= amount;
  }
  return taken;
}

/** Move the traced portion of physical stock while preserving its originating cost slices. */
export async function moveCostPositionsInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    inventoryItemId: string;
    locationId: string;
    fromCondition: string;
    toCondition: string;
    quantity: string;
    inventoryTransactionId: string;
  },
): Promise<void> {
  const slices = await takeCostPositions(tx, {
    ...input,
    condition: input.fromCondition,
  });
  for (const slice of slices) {
    await creditCostPosition(tx, {
      organizationId: input.organizationId,
      sourceKind: slice.sourceKind,
      sourceLayerId: slice.sourceLayerId,
      locationId: input.locationId,
      condition: input.toCondition,
      quantity: slice.quantity,
    });
    await sql`insert into costing.inventory_cost_position_movements (organization_id, inventory_transaction_id, movement_kind, cost_layer_id, return_cost_layer_id, unvalued_addition_id, from_location_id, from_condition_code, to_location_id, to_condition_code, quantity) values (${input.organizationId}, ${input.inventoryTransactionId}, 'CONDITION_MOVE', ${costSourceColumns(slice)}, ${input.locationId}, ${input.fromCondition}, ${input.locationId}, ${input.toCondition}, ${slice.quantity}::numeric)`.execute(
      tx,
    );
  }
}

/** Record the loss of traced slices, including quantities with a pending cost. */
export async function consumeCostPositionsForInventoryLossInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    inventoryItemId: string;
    locationId: string;
    condition: string;
    quantity: string;
    inventoryTransactionId: string;
  },
): Promise<void> {
  const slices = await takeCostPositions(tx, input);
  for (const slice of slices) {
    const movement = await sql<{
      id: string;
    }>`insert into costing.inventory_cost_position_movements (organization_id, inventory_transaction_id, movement_kind, cost_layer_id, return_cost_layer_id, unvalued_addition_id, from_location_id, from_condition_code, quantity) values (${input.organizationId}, ${input.inventoryTransactionId}, 'WRITE_OFF', ${costSourceColumns(slice)}, ${input.locationId}, ${input.condition}, ${slice.quantity}::numeric) returning id`.execute(
      tx,
    );
    await recordInventoryLossCost(tx, input.organizationId, movement.rows[0]!.id);
  }
}

export async function recordUnvaluedInventoryAdditionInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    inventoryTransactionId: string;
    inventoryItemId: string;
    locationId: string;
    condition: string;
    quantity: string;
    reasonCode: string;
  },
): Promise<void> {
  const added = await sql<{
    id: string;
  }>`insert into costing.unvalued_inventory_additions (organization_id, inventory_transaction_id, inventory_item_id, location_id, condition_code, quantity, reason_code) values (${input.organizationId}, ${input.inventoryTransactionId}, ${input.inventoryItemId}, ${input.locationId}, ${input.condition}, ${input.quantity}::numeric, ${input.reasonCode}) returning id`.execute(
    tx,
  );
  await creditCostPosition(tx, {
    ...input,
    sourceKind: 'PENDING',
    sourceLayerId: added.rows[0]!.id,
  });
}

export async function dispatchTransferCostPositionsInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    sourceLocationId: string;
    inventoryTransactionId: string;
    lines: readonly { transferLineId: string; inventoryItemId: string; quantity: string }[];
  },
): Promise<void> {
  for (const line of input.lines) {
    const slices = await takeCostPositions(tx, {
      organizationId: input.organizationId,
      inventoryItemId: line.inventoryItemId,
      locationId: input.sourceLocationId,
      condition: 'SELLABLE',
      quantity: line.quantity,
    });
    for (const slice of slices)
      await sql`insert into costing.transfer_cost_allocations (organization_id, transfer_line_id, dispatch_inventory_transaction_id, cost_layer_id, return_cost_layer_id, unvalued_addition_id, dispatched_quantity) values (${input.organizationId}, ${line.transferLineId}, ${input.inventoryTransactionId}, ${costSourceColumns(slice)}, ${slice.quantity}::numeric)`.execute(
        tx,
      );
  }
}

export async function receiveTransferCostPositionsInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    destinationLocationId: string;
    inventoryTransactionId: string;
    lines: readonly {
      transferLineId: string;
      quantities: readonly { condition: string; quantity: string }[];
    }[];
  },
): Promise<void> {
  for (const line of input.lines) {
    const allocations = await sql<{
      id: string;
      cost_layer_id: string | null;
      return_cost_layer_id: string | null;
      unvalued_addition_id: string | null;
      remaining: string;
    }>`select id, cost_layer_id, return_cost_layer_id, unvalued_addition_id, (dispatched_quantity - received_quantity - written_off_quantity)::text as remaining from costing.transfer_cost_allocations where organization_id = ${input.organizationId} and transfer_line_id = ${line.transferLineId} and resolved_by_posting_id is null and dispatched_quantity > received_quantity + written_off_quantity order by created_at, id for update`.execute(
      tx,
    );
    let allocationIndex = 0;
    let allocationRemaining = allocations.rows[0]
      ? fixed(allocations.rows[0].remaining, quantityScale)
      : 0n;
    for (const destination of line.quantities) {
      let required = fixed(destination.quantity, quantityScale);
      while (required > 0n && allocationIndex < allocations.rows.length) {
        const allocation = allocations.rows[allocationIndex]!;
        const amount = allocationRemaining < required ? allocationRemaining : required;
        if (amount <= 0n) {
          allocationIndex += 1;
          allocationRemaining = allocations.rows[allocationIndex]
            ? fixed(allocations.rows[allocationIndex]!.remaining, quantityScale)
            : 0n;
          continue;
        }
        const quantity = decimal(amount, quantityScale);
        await creditCostPosition(tx, {
          organizationId: input.organizationId,
          sourceKind: allocation.cost_layer_id
            ? 'ACQUISITION'
            : allocation.return_cost_layer_id
              ? 'RETURN'
              : 'PENDING',
          sourceLayerId:
            allocation.cost_layer_id ??
            allocation.return_cost_layer_id ??
            allocation.unvalued_addition_id!,
          locationId: input.destinationLocationId,
          condition: destination.condition,
          quantity,
        });
        await sql`update costing.transfer_cost_allocations set received_quantity = received_quantity + ${quantity}::numeric, updated_at = now() where id = ${allocation.id}`.execute(
          tx,
        );
        await sql`insert into costing.transfer_cost_receipts (organization_id, transfer_cost_allocation_id, receipt_inventory_transaction_id, destination_location_id, destination_condition_code, quantity) values (${input.organizationId}, ${allocation.id}, ${input.inventoryTransactionId}, ${input.destinationLocationId}, ${destination.condition}, ${quantity}::numeric)`.execute(
          tx,
        );
        allocationRemaining -= amount;
        required -= amount;
      }
    }
  }
}

/** Resolves value that was dispatched but will never arrive at the destination. */
export async function writeOffTransferCostPositionsInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    sourceLocationId: string;
    inventoryTransactionId: string;
    lines: readonly { transferLineId: string; quantity: string }[];
  },
): Promise<void> {
  for (const line of input.lines) {
    let required = fixed(line.quantity, quantityScale);
    const allocations = await sql<{
      id: string;
      cost_layer_id: string | null;
      return_cost_layer_id: string | null;
      unvalued_addition_id: string | null;
      available: string;
    }>`select id, cost_layer_id, return_cost_layer_id, unvalued_addition_id, (dispatched_quantity - received_quantity - written_off_quantity)::text as available from costing.transfer_cost_allocations where organization_id=${input.organizationId} and transfer_line_id=${line.transferLineId} and resolved_by_posting_id is null order by created_at, id for update`.execute(
      tx,
    );
    for (const allocation of allocations.rows) {
      if (required <= 0n) break;
      const available = fixed(allocation.available, quantityScale);
      if (available <= 0n) continue;
      const quantityFixed = available < required ? available : required;
      const quantity = decimal(quantityFixed, quantityScale);
      await sql`update costing.transfer_cost_allocations set written_off_quantity = written_off_quantity + ${quantity}::numeric, updated_at = now() where id=${allocation.id}`.execute(
        tx,
      );
      const movement = await sql<{
        id: string;
      }>`insert into costing.inventory_cost_position_movements (organization_id, inventory_transaction_id, movement_kind, cost_layer_id, return_cost_layer_id, unvalued_addition_id, from_location_id, from_condition_code, quantity) values (${input.organizationId}, ${input.inventoryTransactionId}, 'WRITE_OFF', ${allocation.cost_layer_id}::uuid, ${allocation.return_cost_layer_id}::uuid, ${allocation.unvalued_addition_id}::uuid, ${input.sourceLocationId}, 'SELLABLE', ${quantity}::numeric) returning id`.execute(
        tx,
      );
      await recordInventoryLossCost(tx, input.organizationId, movement.rows[0]!.id);
      required -= quantityFixed;
    }
    // Legacy untraced stock can coexist with pending slices. Preserve the fail-closed
    // behavior for allocations with previously recorded monetary provenance.
    if (required > 0n && allocations.rows.some((allocation) => !allocation.unvalued_addition_id))
      throw new CostingDomainError(
        'CONFLICT',
        'Transfer cost allocation no longer covers the discrepancy.',
      );
  }
}

async function distributeLayerAdjustmentToOutboundFacts(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    costLayerAdjustmentId: string;
    costLayerId: string;
    delta: string;
  },
): Promise<void> {
  const layer = await sql<{
    original_quantity: string;
  }>`select original_quantity::text from costing.cost_layers where organization_id = ${input.organizationId} and id = ${input.costLayerId}`.execute(
    tx,
  );
  const layerRow = layer.rows[0];
  if (!layerRow) throw new CostingDomainError('NOT_FOUND', 'Cost layer was not found.');
  const lines = await sql<{
    id: string;
    outbound_cost_assignment_id: string;
    quantity: string;
    status: string;
    recognition_id: string | null;
  }>`
    select line.id, line.outbound_cost_assignment_id, line.quantity::text, assignment.status,
      (select recognition.id from costing.cogs_recognitions recognition where recognition.outbound_cost_assignment_id = assignment.id and recognition.recognition_kind = 'ORIGINAL') as recognition_id
    from costing.outbound_cost_assignment_lines line join costing.outbound_cost_assignments assignment on assignment.id = line.outbound_cost_assignment_id
    where line.organization_id = ${input.organizationId} and line.cost_layer_id = ${input.costLayerId} order by line.id
  `.execute(tx);
  if (!lines.rows.length) return;
  const outboundQuantity = lines.rows.reduce(
    (total, line) => total + fixed(line.quantity, quantityScale),
    0n,
  );
  const originalQuantity = fixed(layerRow.original_quantity, quantityScale);
  if (outboundQuantity > originalQuantity)
    throw new CostingDomainError(
      'CONFLICT',
      'Outbound cost assignment exceeds its source layer quantity.',
    );
  const pieces = allocateDeterministically(input.delta, [
    ...lines.rows.map((line) => ({
      id: line.id,
      shipmentAllocationId: line.outbound_cost_assignment_id,
      basis: line.quantity,
    })),
    ...(outboundQuantity < originalQuantity
      ? [
          {
            id: '__on_hand__',
            shipmentAllocationId: '__on_hand__',
            basis: decimal(originalQuantity - outboundQuantity, quantityScale),
          },
        ]
      : []),
  ]);
  for (const piece of pieces) {
    if (piece.targetId === '__on_hand__') continue;
    const line = lines.rows.find((candidate) => candidate.id === piece.targetId)!;
    if (line.status === 'COGS_RECOGNIZED') {
      if (!line.recognition_id)
        throw new CostingDomainError(
          'CONFLICT',
          'A COGS-recognized outbound assignment is missing its recognition fact.',
        );
      await sql`insert into costing.cogs_adjustments (organization_id, cogs_recognition_id, cost_layer_adjustment_id, amount) values (${input.organizationId}, ${line.recognition_id}, ${input.costLayerAdjustmentId}, ${piece.amount}::numeric) on conflict (cogs_recognition_id, cost_layer_adjustment_id) do nothing`.execute(
        tx,
      );
    } else {
      await sql`insert into costing.outbound_cost_assignment_adjustments (organization_id, outbound_cost_assignment_line_id, cost_layer_adjustment_id, amount) values (${input.organizationId}, ${line.id}, ${input.costLayerAdjustmentId}, ${piece.amount}::numeric) on conflict (outbound_cost_assignment_line_id, cost_layer_adjustment_id) do nothing`.execute(
        tx,
      );
    }
  }
}

export async function finalizeLandedCostWorksheet(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; revisionId: string },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const revision = await assertRevisionMutable(tx, input.organizationId, input.revisionId);
    const freightEvidence = await sql<{
      reported_amount: string | null;
      recorded_amount: string;
    }>`select shipment.reported_freight_amount::text as reported_amount,
        coalesce(sum(component.worksheet_amount) filter (
          where component.cost_type='INTERNATIONAL_FREIGHT'
        ), 0)::text as recorded_amount
      from landed_cost.worksheets worksheet
      join inbound_shipment.shipments shipment
        on shipment.organization_id=worksheet.organization_id and shipment.id=worksheet.shipment_id
      left join landed_cost.cost_components component
        on component.organization_id=worksheet.organization_id
        and component.worksheet_revision_id=${input.revisionId}
      where worksheet.organization_id=${input.organizationId}
        and worksheet.id=${revision.worksheet_id}
      group by shipment.reported_freight_amount`.execute(tx);
    const freight = freightEvidence.rows[0];
    if (
      freight?.reported_amount &&
      cents(freight.reported_amount) !== cents(freight.recorded_amount)
    )
      throw new CostingDomainError(
        'VALIDATION_FAILED',
        `International freight components must reconcile to the shipment-reported amount (${freight.reported_amount} ${revision.base_currency_code}) before finalization.`,
      );
    const preview = await previewLandedCostWorksheet(tx, {
      organizationId: input.organizationId,
      revisionId: input.revisionId,
    });
    await sql`delete from landed_cost.component_allocations where organization_id = ${input.organizationId} and cost_component_id in (select id from landed_cost.cost_components where worksheet_revision_id = ${input.revisionId})`.execute(
      tx,
    );
    for (const component of preview.components)
      for (const allocation of component.allocations)
        await sql`insert into landed_cost.component_allocations (organization_id, cost_component_id, allocation_target_id, raw_amount, allocated_amount) values (${input.organizationId}, ${component.id}, ${allocation.targetId}, ${allocation.amount}::numeric, ${allocation.amount}::numeric)`.execute(
          tx,
        );
    const targets = await sql<{
      id: string;
      shipment_allocation_id: string;
      quantity: string;
      purchase_total: string;
      currency_code: string;
    }>`
      select target.id, target.shipment_allocation_id, coalesce(sum(receipt_line.quantity), 0)::text as quantity,
        coalesce(sum(receipt_line.quantity * (
          purchase_line.unit_price - coalesce((
            select sum(discount_allocation.allocated_amount)
            from procurement.purchase_adjustment_allocations discount_allocation
            join procurement.purchase_adjustments adjustment on adjustment.id = discount_allocation.adjustment_id
            where discount_allocation.organization_id = purchase_line.organization_id
              and discount_allocation.purchase_line_id = purchase_line.id
              and adjustment.adjustment_type = 'DISCOUNT'
          ), 0) / purchase_line.quantity
        )), 0)::text as purchase_total,
        min(purchase.currency_code) as currency_code
      from landed_cost.allocation_targets target join inbound_shipment.purchase_line_allocations allocation on allocation.id = target.shipment_allocation_id
      join procurement.purchase_lines purchase_line on purchase_line.id = allocation.purchase_line_id join procurement.purchases purchase on purchase.id = purchase_line.purchase_id
      left join receiving.inbound_receipt_lines receipt_line on receipt_line.shipment_allocation_id = allocation.id
      where target.organization_id = ${input.organizationId} and target.worksheet_revision_id = ${input.revisionId}
      group by target.id, target.shipment_allocation_id order by target.id
    `.execute(tx);
    for (const target of targets.rows) {
      if (fixed(target.quantity, quantityScale) <= 0n)
        throw new CostingDomainError(
          'VALIDATION_FAILED',
          'A landed-cost revision can only finalize after physical receipt.',
        );
      if (target.currency_code !== revision.base_currency_code)
        throw new CostingDomainError(
          'VALIDATION_FAILED',
          'Purchase cost currency must match the worksheet base currency until purchase-FX capture is added.',
        );
      const additions = await sql<{
        value: string;
      }>`select coalesce(sum(allocated_amount), 0)::text as value from landed_cost.component_allocations where allocation_target_id = ${target.id}`.execute(
        tx,
      );
      const prior = revision.supersedes_revision_id
        ? await sql<{
            purchase_cost: string;
            additional_cost: string;
            total_acquisition_cost: string;
          }>`
          select result.purchase_cost::text, result.additional_cost::text, result.total_acquisition_cost::text
          from landed_cost.acquisition_cost_results result join landed_cost.allocation_targets previous_target on previous_target.id = result.allocation_target_id
          where result.organization_id = ${input.organizationId} and result.worksheet_revision_id = ${revision.supersedes_revision_id} and previous_target.shipment_allocation_id = ${target.shipment_allocation_id}
        `.execute(tx)
        : undefined;
      const priorResult = prior?.rows[0];
      if (revision.revision_kind !== 'INITIAL' && !priorResult)
        throw new CostingDomainError(
          'CONFLICT',
          'An adjustment revision requires prior finalized acquisition-cost results.',
        );
      const purchaseCost = priorResult
        ? fixed(priorResult.purchase_cost, 100_000_000n)
        : fixed(target.purchase_total, 100_000_000n);
      const additionalCost =
        (priorResult ? fixed(priorResult.additional_cost, 100_000_000n) : 0n) +
        fixed(additions.rows[0]!.value, 100_000_000n);
      const total = purchaseCost + additionalCost;
      const receivedQuantity = fixed(target.quantity, quantityScale);
      const unit = (total * quantityScale) / receivedQuantity;
      await sql`insert into landed_cost.acquisition_cost_results (organization_id, worksheet_revision_id, allocation_target_id, purchase_cost, additional_cost, total_acquisition_cost, unit_acquisition_cost, currency_code) values (${input.organizationId}, ${input.revisionId}, ${target.id}, ${decimal(purchaseCost, 100_000_000n)}::numeric, ${decimal(additionalCost, 100_000_000n)}::numeric, ${decimal(total, 100_000_000n)}::numeric, ${decimal(unit, 100_000_000n)}::numeric, ${revision.base_currency_code})`.execute(
        tx,
      );
      const layers = await sql<{
        id: string;
        quantity: string;
        base_purchase_cost: string;
      }>`select layer.id, layer.original_quantity::text as quantity, layer.base_purchase_cost::text from costing.cost_layers layer where layer.organization_id = ${input.organizationId} and layer.shipment_allocation_id = ${target.shipment_allocation_id} for update`.execute(
        tx,
      );
      const adjustmentAmounts: readonly { id: string; amount: string }[] =
        revision.revision_kind === 'INITIAL'
          ? layers.rows.map((layer) => ({
              id: layer.id,
              amount: decimal(
                (unit * fixed(layer.quantity, quantityScale)) / quantityScale -
                  fixed(layer.base_purchase_cost, 100_000_000n),
                100_000_000n,
              ),
            }))
          : allocateDeterministically(
              additions.rows[0]!.value,
              layers.rows.map((layer) => ({
                id: layer.id,
                shipmentAllocationId: layer.id,
                basis: layer.quantity,
              })),
            ).map((allocation) => ({ id: allocation.targetId, amount: allocation.amount }));
      for (const allocation of adjustmentAmounts) {
        const layer = layers.rows.find((candidate) => candidate.id === allocation.id)!;
        const deltaAmount = allocation.amount;
        const adjustment = await sql<{
          id: string;
        }>`insert into costing.cost_layer_adjustments (organization_id, cost_layer_id, worksheet_revision_id, delta_total_cost, reason) values (${input.organizationId}, ${layer.id}, ${input.revisionId}, ${deltaAmount}::numeric, ${revision.revision_kind === 'CREDIT' ? 'CREDIT' : revision.revision_kind === 'INITIAL' ? 'FINALIZATION' : 'ADJUSTMENT'}) on conflict (cost_layer_id, worksheet_revision_id) do update set delta_total_cost = excluded.delta_total_cost returning id`.execute(
          tx,
        );
        await distributeLayerAdjustmentToOutboundFacts(tx, {
          organizationId: input.organizationId,
          costLayerAdjustmentId: adjustment.rows[0]!.id,
          costLayerId: layer.id,
          delta: deltaAmount,
        });
        await sql`update costing.cost_layers set cost_state = 'FINALIZED', source_revision_id = ${input.revisionId}::uuid where id = ${layer.id}`.execute(
          tx,
        );
      }
    }
    if (revision.supersedes_revision_id)
      await sql`update landed_cost.worksheet_revisions set status = 'SUPERSEDED' where id = ${revision.supersedes_revision_id}`.execute(
        tx,
      );
    await sql`update landed_cost.worksheet_revisions set status = 'FINALIZED', finalized_at = now() where id = ${input.revisionId}`.execute(
      tx,
    );
    await sql`update landed_cost.worksheets set status = 'FINALIZED', finalized_at = now(), version = version + 1 where id = ${revision.worksheet_id}`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'landed_cost.revision.finalized',
      targetType: 'landed_cost.revision',
      targetId: input.revisionId,
    });
  });
}

/** Locks FIFO positions after physical inventory is consumed; rollback keeps the two ledgers aligned. */
export async function assignOutboundCostsForFulfillmentInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: { organizationId: string; fulfillmentId: string },
): Promise<void> {
  const existing =
    await sql`select id from costing.outbound_cost_assignments where organization_id = ${input.organizationId} and fulfillment_id = ${input.fulfillmentId} for update`.execute(
      tx,
    );
  if (existing.rows[0]) return;
  const lines = await sql<{
    fulfillment_line_id: string;
    inventory_item_id: string;
    location_id: string;
    location_name: string;
    quantity: string;
  }>`
    select line.id as fulfillment_line_id, item.id as inventory_item_id, fulfillment.location_id, line.quantity::text
    from fulfillment.fulfillment_lines line join fulfillment.fulfillments fulfillment on fulfillment.id = line.fulfillment_id
    join orders.order_lines order_line on order_line.id = line.order_line_id
    join inventory.inventory_items item on item.organization_id = line.organization_id and item.variant_id = order_line.variant_id
    where line.organization_id = ${input.organizationId} and line.fulfillment_id = ${input.fulfillmentId} order by line.id
  `.execute(tx);
  const assignment = await sql<{
    id: string;
  }>`insert into costing.outbound_cost_assignments (organization_id, fulfillment_id, total_cost, currency_code) values (${input.organizationId}, ${input.fulfillmentId}, 0, 'BDT') returning id`.execute(
    tx,
  );
  let total = 0n;
  let currency: string | undefined;
  let hasUntracedLine = false;
  for (const line of lines.rows) {
    let required = fixed(line.quantity, quantityScale);
    const positions = await lockCurrentCostPositions(tx, {
      organizationId: input.organizationId,
      inventoryItemId: line.inventory_item_id,
      locationId: line.location_id,
      condition: 'SELLABLE',
    });
    let hasValuedHistory = positions.length > 0;
    if (!hasValuedHistory) {
      const provenance = await sql<{ exists: boolean }>`
        select exists(
          select 1 from costing.cost_layer_positions position join costing.cost_layers layer on layer.id = position.cost_layer_id
          where position.organization_id = ${input.organizationId} and layer.inventory_item_id = ${line.inventory_item_id}::uuid
            and position.location_id = ${line.location_id}::uuid and position.condition_code = 'SELLABLE'
          union all
          select 1 from costing.return_cost_layer_positions position join costing.return_cost_layers layer on layer.id = position.return_cost_layer_id
          where position.organization_id = ${input.organizationId} and layer.inventory_item_id = ${line.inventory_item_id}::uuid
            and position.location_id = ${line.location_id}::uuid and position.condition_code = 'SELLABLE'
        ) as exists
      `.execute(tx);
      hasValuedHistory = provenance.rows[0]?.exists === true;
    }
    for (const position of positions) {
      if (!required) break;
      const available = fixed(position.remaining, quantityScale);
      const take = available < required ? available : required;
      const takenQuantity = decimal(take, quantityScale);
      // A layer can have positions at several warehouses. Serialize allocating its monetary residual.
      const layerTable =
        position.source_kind === 'ACQUISITION' ? 'cost_layers' : 'return_cost_layers';
      await sql`select id from ${sql.id('costing', layerTable)}
        where organization_id=${input.organizationId} and id=${position.source_layer_id} for update`.execute(
        tx,
      );
      const source =
        position.source_kind === 'ACQUISITION'
          ? await sql<{
              unit_cost: string;
              currency_code: string;
              exact_cost: string | null;
            }>`select round(cost.total / layer.original_quantity, 8)::text as unit_cost, layer.currency_code,
              case when (layer.existing_stock_valuation_id is not null or layer.historical_cost_posting_id is not null) then (
                round(balance.remaining_cost * ${takenQuantity}::numeric / nullif(balance.remaining_quantity,0), 8))::text end as exact_cost
              from costing.cost_layers layer
              cross join lateral (select layer.base_purchase_cost + coalesce(sum(delta_total_cost),0) as total
                from costing.cost_layer_adjustments where organization_id=layer.organization_id and cost_layer_id=layer.id) cost
              left join costing.manual_layer_balances balance on balance.organization_id=layer.organization_id and balance.id=layer.id
              where layer.organization_id = ${input.organizationId} and layer.id = ${position.source_layer_id}`.execute(
              tx,
            )
          : await sql<{
              unit_cost: string;
              currency_code: string;
              exact_cost: string | null;
            }>`select round(layer.effective_total_cost/layer.quantity,8)::text as unit_cost, layer.currency_code,
              round(balance.remaining_cost * ${takenQuantity}::numeric / nullif(balance.remaining_quantity,0), 8)::text as exact_cost
              from costing.effective_return_cost_layers layer
              join costing.return_layer_balances balance on balance.organization_id=layer.organization_id and balance.id=layer.id
              where layer.organization_id = ${input.organizationId} and layer.id = ${position.source_layer_id}`.execute(
              tx,
            );
      const sourceRow = source.rows[0];
      if (!sourceRow) throw new CostingDomainError('CONFLICT', 'Cost position source is missing.');
      if (currency && currency !== sourceRow.currency_code)
        throw new CostingDomainError(
          'CONFLICT',
          'A fulfillment cannot combine priced cost layers in different currencies.',
        );
      const unit = fixed(sourceRow.unit_cost, 100_000_000n);
      const lineCost =
        sourceRow.exact_cost === null
          ? (unit * take) / quantityScale
          : fixed(sourceRow.exact_cost, 100_000_000n);
      if (lineCost < 0n)
        throw new CostingDomainError(
          'CONFLICT',
          'The source monetary balance is inconsistent. Review its cost history.',
        );
      await debitCostPosition(tx, position, decimal(take, quantityScale));
      await sql`insert into costing.outbound_cost_assignment_lines (organization_id, outbound_cost_assignment_id, fulfillment_line_id, cost_layer_id, return_cost_layer_id, quantity, unit_cost, total_cost) values (${input.organizationId}, ${assignment.rows[0]!.id}, ${line.fulfillment_line_id}, ${position.source_kind === 'ACQUISITION' ? position.source_layer_id : null}::uuid, ${position.source_kind === 'RETURN' ? position.source_layer_id : null}::uuid, ${decimal(take, quantityScale)}::numeric, ${decimal(unit, 100_000_000n)}::numeric, ${decimal(lineCost, 100_000_000n)}::numeric)`.execute(
        tx,
      );
      total += lineCost;
      currency = sourceRow.currency_code;
      required -= take;
    }
    if (!required) continue;
    const pending = await lockPendingCostPositions(tx, {
      organizationId: input.organizationId,
      inventoryItemId: line.inventory_item_id,
      locationId: line.location_id,
      condition: 'SELLABLE',
    });
    const slices = await takePositionSlices(tx, pending.rows, decimal(required, quantityScale));
    for (const slice of slices) {
      await sql`insert into costing.pending_fulfillment_costs
        (organization_id, fulfillment_line_id, unvalued_addition_id, quantity)
        values (${input.organizationId}, ${line.fulfillment_line_id}, ${slice.sourceLayerId}, ${slice.quantity}::numeric)`.execute(
        tx,
      );
      required -= fixed(slice.quantity, quantityScale);
    }
    if (required && hasValuedHistory)
      throw new CostingDomainError(
        'CONFLICT',
        'The dispatched quantity exceeds the stock with priced or pending cost provenance.',
      );
    if (required) hasUntracedLine = true;
  }
  if (currency && hasUntracedLine)
    throw new CostingDomainError(
      'CONFLICT',
      'A priced fulfillment also contains stock whose cost source could not be traced.',
    );
  if (!currency) {
    // Pre-costing historical stock has no fabricated zero-cost layer.
    await sql`delete from costing.outbound_cost_assignments where id = ${assignment.rows[0]!.id}`.execute(
      tx,
    );
    return;
  }
  await sql`update costing.outbound_cost_assignments set total_cost = ${decimal(total, 100_000_000n)}::numeric, currency_code = ${currency} where id = ${assignment.rows[0]!.id}`.execute(
    tx,
  );
}

export async function restorePendingReturnCostInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    receiptLineId: string;
    fulfillmentLineId: string;
    sourceId: string;
    locationId: string;
    quantity: string;
  },
) {
  await sql`insert into costing.pending_return_costs
    (organization_id, return_receipt_line_id, fulfillment_line_id, unvalued_addition_id, quantity)
    values (${input.organizationId}, ${input.receiptLineId}, ${input.fulfillmentLineId}, ${input.sourceId}, ${input.quantity}::numeric)`.execute(
    tx,
  );
  await creditCostPosition(tx, {
    ...input,
    sourceKind: 'PENDING',
    sourceLayerId: input.sourceId,
    condition: 'INSPECTION',
  });
}

/** COGS is a delivery-success fact; failed delivery preserves physical consumption without a reversal. */
export async function recognizeCogsForDeliveredFulfillmentInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: { organizationId: string; fulfillmentId: string; historicalPostingId?: string },
): Promise<void> {
  const row = await sql<{
    id: string;
    total_cost: string;
    currency_code: string;
    status: string;
  }>`select id, total_cost::text, currency_code, status from costing.outbound_cost_assignments where organization_id = ${input.organizationId} and fulfillment_id = ${input.fulfillmentId} for update`.execute(
    tx,
  );
  const assignment = row.rows[0];
  if (!assignment) return;
  if (assignment.status === 'COGS_RECOGNIZED') return;
  await sql`insert into costing.cogs_recognitions (organization_id, outbound_cost_assignment_id, recognition_kind, total_cost, currency_code,historical_posting_id) values (${input.organizationId}, ${assignment.id}, 'ORIGINAL', ${assignment.total_cost}::numeric, ${assignment.currency_code},${input.historicalPostingId ?? null}) on conflict (outbound_cost_assignment_id, recognition_kind) do nothing`.execute(
    tx,
  );
  const recognition = await sql<{
    id: string;
  }>`select id from costing.cogs_recognitions where outbound_cost_assignment_id = ${assignment.id} and recognition_kind = 'ORIGINAL'`.execute(
    tx,
  );
  await sql`
    insert into costing.cogs_adjustments (organization_id, cogs_recognition_id, cost_layer_adjustment_id, amount)
    select ${input.organizationId}, ${recognition.rows[0]!.id}, pending.cost_layer_adjustment_id, sum(pending.amount)
    from costing.outbound_cost_assignment_adjustments pending
    join costing.outbound_cost_assignment_lines line on line.id = pending.outbound_cost_assignment_line_id
    where line.outbound_cost_assignment_id = ${assignment.id}
    group by pending.cost_layer_adjustment_id
    on conflict (cogs_recognition_id, cost_layer_adjustment_id) do nothing
  `.execute(tx);
  await sql`update costing.outbound_cost_assignments set status = 'COGS_RECOGNIZED', recognized_at = now() where id = ${assignment.id}`.execute(
    tx,
  );
}

export async function listCostLayers(db: Kysely<DatabaseSchema>, organizationId: string) {
  const rows = await sql<{
    id: string;
    position_id: string;
    receipt_line_id: string | null;
    remaining_quantity: string;
    original_quantity: string;
    effective_cost: string;
    currency_code: string;
    location_id: string;
    condition_code: string;
    product_title: string;
    sku: string;
    receipt_number: string;
    received_at: string;
    cost_state: string;
  }>`
    select layer.id, position.id as position_id, layer.inbound_receipt_line_id as receipt_line_id, position.remaining_quantity::text, layer.original_quantity::text,
      (layer.base_purchase_cost + coalesce(sum(adjustment.delta_total_cost), 0))::text as effective_cost,
      layer.currency_code, position.location_id, location.name as location_name, position.condition_code,
      coalesce(allocation.product_title_snapshot, product.title) as product_title,
      coalesce(allocation.sku_snapshot, variant.sku) as sku, coalesce(receipt.receipt_number, 'Existing stock') as receipt_number,
      layer.received_at::text, layer.cost_state
    from costing.cost_layers layer
    join costing.cost_layer_positions position on position.cost_layer_id = layer.id
    left join receiving.inbound_receipt_lines receipt_line on receipt_line.id = layer.inbound_receipt_line_id
    left join receiving.inbound_receipts receipt on receipt.id = receipt_line.inbound_receipt_id
    left join inbound_shipment.purchase_line_allocations allocation on allocation.id = layer.shipment_allocation_id
    join inventory.inventory_items item on item.organization_id = layer.organization_id and item.id = layer.inventory_item_id
    left join catalog.product_variants variant on variant.organization_id = item.organization_id and variant.id = item.variant_id
    left join catalog.products product on product.organization_id = variant.organization_id and product.id = variant.product_id
    join warehouse.locations location on location.id = position.location_id
    left join costing.cost_layer_adjustments adjustment on adjustment.cost_layer_id = layer.id
    where layer.organization_id = ${organizationId}
    group by layer.id, position.id, allocation.product_title_snapshot, allocation.sku_snapshot, receipt.receipt_number, location.name, product.title, variant.sku
    order by layer.received_at, layer.id
  `.execute(db);
  return rows.rows;
}

/** Current valuation derives only from remaining FIFO positions and append-only adjustments. */
export async function getInventoryValuation(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; inventoryItemId?: string; locationId?: string },
) {
  const inventoryItemId = input.inventoryItemId?.trim() || null;
  const locationId = input.locationId?.trim() || null;
  const rows = await sql<{
    inventory_item_id: string;
    location_id: string;
    condition_code: string;
    product_title: string;
    sku: string;
    location_name: string;
    currency_code: string;
    quantity: string;
    value: string;
  }>`
    with valued_positions as (
    select layer.inventory_item_id, position.location_id, position.condition_code, layer.currency_code,
      product.title as product_title, variant.sku, location.name as location_name,
      sum(position.remaining_quantity)::text as quantity,
      sum(coalesce(round(balance.remaining_cost*position.remaining_quantity/nullif(balance.remaining_quantity,0),8),
        (layer.base_purchase_cost + coalesce((select sum(adjustment.delta_total_cost) from costing.cost_layer_adjustments adjustment where adjustment.cost_layer_id = layer.id), 0)) * position.remaining_quantity / layer.original_quantity))::text as value
    from costing.cost_layers layer
    left join costing.manual_layer_balances balance on balance.organization_id=layer.organization_id and balance.id=layer.id
    join costing.cost_layer_positions position on position.cost_layer_id = layer.id
    join inventory.inventory_items item on item.id = layer.inventory_item_id
    join catalog.product_variants variant on variant.id = item.variant_id
    join catalog.products product on product.id = variant.product_id
    join warehouse.locations location on location.id = position.location_id
    where layer.organization_id = ${input.organizationId}
      and (${inventoryItemId}::uuid is null or layer.inventory_item_id = ${inventoryItemId}::uuid)
      and (${locationId}::uuid is null or position.location_id = ${locationId}::uuid)
    group by layer.inventory_item_id, position.location_id, position.condition_code, layer.currency_code, product.title, variant.sku, location.name
    union all
    select layer.inventory_item_id, position.location_id, position.condition_code, layer.currency_code,
      product.title as product_title, variant.sku, location.name as location_name,
    sum(position.remaining_quantity)::text as quantity,
    sum(coalesce(round(position.remaining_quantity * balance.remaining_cost / nullif(balance.remaining_quantity,0), 8),0))::text as value
    from costing.effective_return_cost_layers layer
    join costing.return_layer_balances balance on balance.organization_id=layer.organization_id and balance.id=layer.id
    join costing.return_cost_layer_positions position on position.return_cost_layer_id = layer.id
    join inventory.inventory_items item on item.id = layer.inventory_item_id
    join catalog.product_variants variant on variant.id = item.variant_id
    join catalog.products product on product.id = variant.product_id
    join warehouse.locations location on location.id = position.location_id
    where layer.organization_id = ${input.organizationId}
      and (${inventoryItemId}::uuid is null or layer.inventory_item_id = ${inventoryItemId}::uuid)
      and (${locationId}::uuid is null or position.location_id = ${locationId}::uuid)
    group by layer.inventory_item_id, position.location_id, position.condition_code, layer.currency_code, product.title, variant.sku, location.name
    )
    select inventory_item_id,location_id,condition_code,currency_code,product_title,sku,location_name,
      sum(quantity::numeric)::text as quantity,sum(value::numeric)::text as value
    from valued_positions
    group by inventory_item_id,location_id,condition_code,currency_code,product_title,sku,location_name
    order by inventory_item_id,location_id,condition_code,currency_code
  `.execute(db);
  return rows.rows;
}

function pendingByFulfillment(organizationId: string) {
  return sql`
    select line.fulfillment_id, sum(pending.quantity) as quantity
    from costing.pending_fulfillment_costs pending
    join fulfillment.fulfillment_lines line
      on line.organization_id = pending.organization_id and line.id = pending.fulfillment_line_id
    where pending.organization_id = ${organizationId}
    group by line.fulfillment_id
  `;
}

export async function listOutboundCostAssignments(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  allowedLocationIds?: readonly string[],
) {
  const rows = await sql<{
    id: string;
    fulfillment_id: string;
    status: string;
    total_cost: string | null;
    currency_code: string | null;
    cogs_adjustments: string;
    quantity: string;
    pending_quantity: string;
    order_number: string;
    product_title: string;
    sku: string;
    created_at: string;
  }>`
    with pending as (${pendingByFulfillment(organizationId)})
    select coalesce(assignment.id, fulfillment.id) as id, fulfillment.id as fulfillment_id,
      coalesce(assignment.status, 'COST_PENDING') as status, (assignment.total_cost+coalesce((select sum(delta.amount) from costing.historical_line_cost_adjustments delta join costing.outbound_cost_assignment_lines line on line.organization_id=delta.organization_id and line.id=delta.line_id where line.outbound_cost_assignment_id=assignment.id),0))::text as total_cost, assignment.currency_code,
      coalesce((select sum(adjustment.amount) from costing.cogs_adjustments adjustment join costing.cogs_recognitions recognition on recognition.id = adjustment.cogs_recognition_id where recognition.outbound_cost_assignment_id = assignment.id), 0)::text as cogs_adjustments,
      sum(fulfillment_line.quantity)::text as quantity, coalesce(pending.quantity, 0)::text as pending_quantity, orders.order_number,
      min(order_line.product_title_snapshot) as product_title, min(order_line.sku_snapshot) as sku,
      coalesce(assignment.created_at, fulfillment.dispatched_at)::text as created_at
    from fulfillment.fulfillments fulfillment
    left join costing.outbound_cost_assignments assignment on assignment.organization_id = fulfillment.organization_id and assignment.fulfillment_id = fulfillment.id
    left join pending on pending.fulfillment_id = fulfillment.id
    join orders.orders orders on orders.id = fulfillment.order_id
    join fulfillment.fulfillment_lines fulfillment_line on fulfillment_line.fulfillment_id = fulfillment.id
    join orders.order_lines order_line on order_line.id = fulfillment_line.order_line_id
    where fulfillment.organization_id = ${organizationId} and (assignment.id is not null or pending.quantity is not null)
      and (${allowedLocationIds ?? null}::uuid[] is null or fulfillment.location_id = any(${allowedLocationIds ?? null}::uuid[]))
    group by assignment.id, fulfillment.id, pending.quantity, orders.order_number
    order by created_at desc, id desc
  `.execute(db);
  return rows.rows;
}

/** Read model for the operational Admin worksheet screen; all financial facts remain immutable. */
export async function getLandedCostWorksheet(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; worksheetId: string },
) {
  const worksheet = await sql<{
    id: string;
    shipment_id: string;
    worksheet_number: string;
    base_currency_code: string;
    status: string;
    current_revision_id: string | null;
    created_at: string;
    finalized_at: string | null;
    shipment_number: string | null;
    receiving_location_name: string | null;
    shipment_status: string | null;
    shipment_receiving_status: string | null;
    reported_freight_amount: string | null;
    recorded_freight_amount: string;
  }>`
    select w.id, w.shipment_id, w.worksheet_number, w.base_currency_code, w.status, w.current_revision_id,
      w.created_at::text, w.finalized_at::text,
      s.shipment_number, s.status as shipment_status, s.receiving_status as shipment_receiving_status,
      s.reported_freight_amount::text,
      coalesce((select sum(component.worksheet_amount)::text
        from landed_cost.cost_components component
        where component.organization_id=w.organization_id
          and component.worksheet_revision_id=w.current_revision_id
          and component.cost_type='INTERNATIONAL_FREIGHT'), '0') as recorded_freight_amount,
      loc.name as receiving_location_name
    from landed_cost.worksheets w
    left join inbound_shipment.shipments s on s.id = w.shipment_id and s.organization_id = w.organization_id
    left join warehouse.locations loc on loc.id = s.receiving_location_id and loc.organization_id = s.organization_id
    where w.organization_id = ${input.organizationId} and w.id = ${input.worksheetId}
  `.execute(db);
  const header = worksheet.rows[0];
  if (!header) throw new CostingDomainError('NOT_FOUND', 'Landed Cost Worksheet was not found.');
  const [revisions, components, results] = await Promise.all([
    sql<{
      id: string;
      revision_number: string;
      revision_kind: string;
      status: string;
      supersedes_revision_id: string | null;
      created_at: string;
      finalized_at: string | null;
      total_effect: string;
      component_count: string;
    }>`
      select revision.id, revision.revision_number::text, revision.revision_kind, revision.status, revision.supersedes_revision_id,
        revision.created_at::text, revision.finalized_at::text,
        coalesce(sum(component.worksheet_amount), 0)::text as total_effect,
        count(component.id)::text as component_count
      from landed_cost.worksheet_revisions revision
      left join landed_cost.cost_components component on component.worksheet_revision_id = revision.id and component.organization_id = revision.organization_id
      where revision.organization_id = ${input.organizationId} and revision.worksheet_id = ${input.worksheetId}
      group by revision.id, revision.revision_number, revision.revision_kind, revision.status, revision.supersedes_revision_id, revision.created_at, revision.finalized_at
      order by revision.revision_number desc
    `.execute(db),
    sql<{
      id: string;
      revision_id: string;
      cost_type: string;
      original_amount: string;
      original_currency_code: string;
      worksheet_amount: string;
      value_status: string;
      allocation_method: string;
      scope: string;
      fx_rate: string | null;
      fx_rate_recorded_at: string | null;
      fx_source: string | null;
      reference: string | null;
      finance_expense_id: string | null;
      notes: string | null;
    }>`
      select id, worksheet_revision_id as revision_id, cost_type, original_amount::text, original_currency_code, finance_expense_id,
        worksheet_amount::text, value_status, allocation_method, scope, fx_rate::text, fx_rate_recorded_at::text, fx_source, reference, notes
      from landed_cost.cost_components
      where organization_id = ${input.organizationId}
        and worksheet_revision_id in (select id from landed_cost.worksheet_revisions where organization_id = ${input.organizationId} and worksheet_id = ${input.worksheetId})
      order by created_at, id
    `.execute(db),
    sql<{
      allocation_target_id: string;
      revision_id: string;
      purchase_cost: string;
      additional_cost: string;
      total_acquisition_cost: string;
      unit_acquisition_cost: string;
      currency_code: string;
      sku: string;
      product_title: string;
      quantity: string;
    }>`
      select result.allocation_target_id, result.worksheet_revision_id as revision_id,
        result.purchase_cost::text, result.additional_cost::text,
        result.total_acquisition_cost::text, result.unit_acquisition_cost::text, result.currency_code,
        allocation.sku_snapshot as sku, allocation.product_title_snapshot as product_title,
        target.eligible_quantity::text as quantity
      from landed_cost.acquisition_cost_results result
      join landed_cost.allocation_targets target on target.id = result.allocation_target_id and target.organization_id = result.organization_id
      join inbound_shipment.purchase_line_allocations allocation on allocation.id = target.shipment_allocation_id and allocation.organization_id = target.organization_id
      where result.organization_id = ${input.organizationId}
        and result.worksheet_revision_id in (select id from landed_cost.worksheet_revisions where organization_id = ${input.organizationId} and worksheet_id = ${input.worksheetId})
      order by allocation.product_title_snapshot, allocation.sku_snapshot
    `.execute(db),
  ]);
  return {
    ...header,
    revisions: revisions.rows,
    components: components.rows,
    results: results.rows,
  };
}

export async function listLandedCostWorksheets(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  input: { shipmentId?: string } = {},
) {
  const shipmentId = input.shipmentId?.trim() || null;
  const ids = await sql<{ id: string }>`
    select id from landed_cost.worksheets where organization_id = ${organizationId} and (${shipmentId}::uuid is null or shipment_id = ${shipmentId}::uuid) order by created_at desc, id desc
  `.execute(db);
  return Promise.all(
    ids.rows.map((row) => getLandedCostWorksheet(db, { organizationId, worksheetId: row.id })),
  );
}

export async function listCogsRecognitions(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  allowedLocationIds?: readonly string[],
) {
  const rows = await sql<{
    id: string;
    delivery_id: string | null;
    fulfillment_id: string;
    order_number: string;
    total_cost: string | null;
    currency_code: string | null;
    pending_quantity: string;
    created_at: string;
  }>`
    with pending as (${pendingByFulfillment(organizationId)})
    select recognition.id, delivery.id as delivery_id, assignment.fulfillment_id, orders.order_number,
      (recognition.total_cost+coalesce((select sum(amount) from costing.cogs_adjustments where cogs_recognition_id=recognition.id),0)
        +coalesce((select sum(total_cost) from costing.historical_cogs_entries where organization_id=recognition.organization_id and outbound_assignment_id=assignment.id),0))::text as total_cost,
      recognition.currency_code, recognition.created_at::text,
      coalesce(pending.quantity, 0)::text as pending_quantity
    from costing.cogs_recognitions recognition
    join costing.outbound_cost_assignments assignment on assignment.id = recognition.outbound_cost_assignment_id
    join fulfillment.fulfillments fulfillment on fulfillment.id = assignment.fulfillment_id
    join orders.orders orders on orders.id = fulfillment.order_id
    left join pending on pending.fulfillment_id = fulfillment.id
    left join lateral (select id from delivery.deliveries delivery
      where delivery.organization_id = fulfillment.organization_id and delivery.fulfillment_id = fulfillment.id
      and delivery.outcome_status = 'DELIVERED' order by delivered_at desc, id desc limit 1) delivery on true
    where recognition.organization_id = ${organizationId} and recognition.recognition_kind = 'ORIGINAL'
      and (${allowedLocationIds ?? null}::uuid[] is null or fulfillment.location_id = any(${allowedLocationIds ?? null}::uuid[]))
    union all
    select fulfillment.id, delivery.id, fulfillment.id, orders.order_number, null, null,
      delivery.delivered_at::text, pending.quantity::text
    from pending join fulfillment.fulfillments fulfillment on fulfillment.id = pending.fulfillment_id
    join orders.orders orders on orders.id = fulfillment.order_id
    join lateral (select id, delivered_at from delivery.deliveries delivery
      where delivery.organization_id = fulfillment.organization_id and delivery.fulfillment_id = fulfillment.id
      and delivery.outcome_status = 'DELIVERED' order by delivered_at desc, id desc limit 1) delivery on true
    where not exists (select 1 from costing.outbound_cost_assignments assignment
      where assignment.organization_id = fulfillment.organization_id and assignment.fulfillment_id = fulfillment.id)
      and (${allowedLocationIds ?? null}::uuid[] is null or fulfillment.location_id = any(${allowedLocationIds ?? null}::uuid[]))
    order by created_at desc, id desc
  `.execute(db);
  return rows.rows;
}

export interface CostingIntegrityIssue {
  readonly code: string;
  readonly summary: string;
  readonly entityId?: string;
  readonly expected?: string;
  readonly observed?: string;
}

/** Read-only verifier: detects inconsistent cost facts without fabricating a repair. */
export async function verifyCostingIntegrity(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly CostingIntegrityIssue[]> {
  const checks = await Promise.all([
    sql<{
      id: string;
    }>`select component.id from landed_cost.cost_components component left join landed_cost.component_allocations allocation on allocation.cost_component_id = component.id where component.organization_id = ${organizationId} and component.worksheet_revision_id in (select id from landed_cost.worksheet_revisions where status = 'FINALIZED') group by component.id, component.worksheet_amount having coalesce(sum(allocation.allocated_amount), 0) <> component.worksheet_amount`.execute(
      db,
    ),
    sql<{
      id: string;
    }>`select adjustment.id from costing.cost_layer_adjustments adjustment left join (select cost_layer_adjustment_id, coalesce(sum(amount), 0) as amount from costing.outbound_cost_assignment_adjustments group by cost_layer_adjustment_id) pending on pending.cost_layer_adjustment_id = adjustment.id left join (select cost_layer_adjustment_id, coalesce(sum(amount), 0) as amount from costing.cogs_adjustments group by cost_layer_adjustment_id) recognized on recognized.cost_layer_adjustment_id = adjustment.id where adjustment.organization_id = ${organizationId} and abs(coalesce(pending.amount, 0) + coalesce(recognized.amount, 0)) > abs(adjustment.delta_total_cost)`.execute(
      db,
    ),
    sql<{
      id: string;
    }>`select layer.id from costing.cost_layers layer join receiving.inbound_receipt_lines receipt on receipt.id = layer.inbound_receipt_line_id where layer.organization_id = ${organizationId} and layer.original_quantity <> receipt.quantity`.execute(
      db,
    ),
    findInventoryValuationDiscrepancies(db, organizationId),
    sql<{
      id: string;
    }>`select delivery.id from delivery.deliveries delivery join fulfillment.fulfillments fulfillment on fulfillment.id = delivery.fulfillment_id where delivery.organization_id = ${organizationId} and delivery.outcome_status = 'DELIVERED' and exists (select 1 from costing.outbound_cost_assignments assignment where assignment.fulfillment_id = fulfillment.id) and not exists (select 1 from costing.cogs_recognitions recognition join costing.outbound_cost_assignments assignment on assignment.id = recognition.outbound_cost_assignment_id where assignment.fulfillment_id = fulfillment.id)`.execute(
      db,
    ),
    sql<{
      id: string;
    }>`select position.id from costing.cost_layer_positions position where position.organization_id = ${organizationId} and position.remaining_quantity < 0 union all select position.id from costing.return_cost_layer_positions position where position.organization_id = ${organizationId} and position.remaining_quantity < 0`.execute(
      db,
    ),
    sql<{
      id: string;
    }>`
      select distinct coalesce(assignment.id, fulfillment.id) as id
      from fulfillment.fulfillments fulfillment
      join fulfillment.fulfillment_lines line on line.organization_id = fulfillment.organization_id and line.fulfillment_id = fulfillment.id
      left join costing.outbound_cost_assignments assignment on assignment.organization_id = line.organization_id and assignment.fulfillment_id = line.fulfillment_id
      left join lateral (select sum(quantity) as quantity from costing.pending_fulfillment_costs pending
        where pending.organization_id = line.organization_id and pending.fulfillment_line_id = line.id) pending on true
      left join lateral (select sum(quantity) as quantity from costing.outbound_cost_assignment_lines priced
        where priced.organization_id = line.organization_id and priced.outbound_cost_assignment_id = assignment.id
          and priced.fulfillment_line_id = line.id) priced on true
      where fulfillment.organization_id = ${organizationId}
        and (assignment.id is not null or pending.quantity is not null)
        and coalesce(priced.quantity, 0) + coalesce(pending.quantity, 0)
          + coalesce((select sum(r.quantity) from costing.pending_return_cost_facts r
            join costing.historical_cost_postings resolved on resolved.organization_id=r.organization_id and resolved.unvalued_addition_id=r.unvalued_addition_id
            where r.organization_id=line.organization_id and r.fulfillment_line_id=line.id),0) <> line.quantity
    `.execute(db),
    sql<{
      id: string;
    }>`
      select fulfillment.id
      from fulfillment.fulfillments fulfillment
      join fulfillment.fulfillment_lines fulfillment_line on fulfillment_line.fulfillment_id = fulfillment.id
      join orders.order_lines order_line on order_line.id = fulfillment_line.order_line_id
      join inventory.inventory_items item on item.organization_id = fulfillment.organization_id and item.variant_id = order_line.variant_id
      join inventory.fulfillment_inventory_allocations allocation on allocation.fulfillment_line_id = fulfillment_line.id
      where fulfillment.organization_id = ${organizationId}
        and fulfillment.status = 'DISPATCHED'
        and allocation.quantity_consumed > 0
        and exists (
          select 1 from costing.cost_layer_positions position join costing.cost_layers layer on layer.id = position.cost_layer_id
          where position.organization_id = fulfillment.organization_id and layer.inventory_item_id = item.id
            and position.location_id = fulfillment.location_id and position.condition_code = 'SELLABLE'
          union all
          select 1 from costing.return_cost_layer_positions position join costing.return_cost_layers layer on layer.id = position.return_cost_layer_id
          where position.organization_id = fulfillment.organization_id and layer.inventory_item_id = item.id
            and position.location_id = fulfillment.location_id and position.condition_code = 'SELLABLE'
        )
        and not exists (
          select 1 from costing.outbound_cost_assignments assignment
          where assignment.organization_id = fulfillment.organization_id and assignment.fulfillment_id = fulfillment.id
        )
        and not exists (select 1 from costing.pending_fulfillment_costs pending
          where pending.organization_id = fulfillment.organization_id and pending.fulfillment_line_id = fulfillment_line.id)
      group by fulfillment.id
    `.execute(db),
    sql<{
      id: string;
    }>`
      select recognition.id
      from costing.cogs_recognitions recognition
      left join costing.outbound_cost_assignments assignment on assignment.id = recognition.outbound_cost_assignment_id
      where recognition.organization_id = ${organizationId} and assignment.id is null
    `.execute(db),
    sql<{
      id: string;
    }>`
      select component.id
      from landed_cost.cost_components component
      join landed_cost.worksheet_revisions revision on revision.id = component.worksheet_revision_id
      join landed_cost.worksheets worksheet on worksheet.id = revision.worksheet_id
      where component.organization_id = ${organizationId}
        and component.original_currency_code <> worksheet.base_currency_code
        and (component.fx_rate is null or component.fx_source is null)
    `.execute(db),
    sql<{
      id: string;
    }>`
      select position.id
      from costing.cost_layer_positions position
      join costing.cost_layers layer on layer.id = position.cost_layer_id
      left join inventory.inventory_level_conditions level
        on level.organization_id = layer.organization_id
        and level.inventory_item_id = layer.inventory_item_id
        and level.location_id = position.location_id
        and level.condition_code = position.condition_code
      where position.organization_id = ${organizationId}
      group by position.id, position.remaining_quantity
      having position.remaining_quantity > coalesce(max(level.quantity), 0)
    `.execute(db),
    sql<{
      id: string;
    }>`
      select result.id
      from landed_cost.acquisition_cost_results result
      join landed_cost.allocation_targets target on target.id = result.allocation_target_id
      where result.organization_id = ${organizationId}
        and (
          result.total_acquisition_cost <> result.purchase_cost + result.additional_cost
          or result.unit_acquisition_cost <> result.total_acquisition_cost / nullif(target.eligible_quantity, 0)
        )
    `.execute(db),
    sql<{ id: string }>`
      select layer.id
      from costing.cost_layers layer
      where layer.organization_id = ${organizationId}
        and layer.original_quantity <>
          coalesce((select sum(position.remaining_quantity) from costing.cost_layer_positions position where position.cost_layer_id = layer.id), 0)
          + coalesce((select sum(line.quantity) from costing.outbound_cost_assignment_lines line where line.cost_layer_id = layer.id), 0)
          + coalesce((select sum(allocation.dispatched_quantity - allocation.received_quantity - allocation.written_off_quantity) from costing.transfer_cost_allocations allocation where allocation.cost_layer_id = layer.id), 0)
          + coalesce((select sum(movement.quantity) from costing.inventory_cost_position_movements movement where movement.cost_layer_id = layer.id and movement.movement_kind = 'WRITE_OFF'), 0)
      union all
      select layer.id
      from costing.return_cost_layers layer
      where layer.organization_id = ${organizationId}
        and layer.quantity <>
          coalesce((select sum(position.remaining_quantity) from costing.return_cost_layer_positions position where position.return_cost_layer_id = layer.id), 0)
          + coalesce((select sum(line.quantity) from costing.outbound_cost_assignment_lines line where line.return_cost_layer_id = layer.id), 0)
          + coalesce((select sum(allocation.dispatched_quantity - allocation.received_quantity - allocation.written_off_quantity) from costing.transfer_cost_allocations allocation where allocation.return_cost_layer_id = layer.id), 0)
          + coalesce((select sum(movement.quantity) from costing.inventory_cost_position_movements movement where movement.return_cost_layer_id = layer.id and movement.movement_kind = 'WRITE_OFF'), 0)
    `.execute(db),
    findPendingCostQuantityDiscrepancies(db, organizationId),
    sql<{ id: string }>`select distinct level.id from costing.unvalued_inventory_additions addition
      join inventory.inventory_level_conditions level on level.organization_id=addition.organization_id and level.inventory_item_id=addition.inventory_item_id
        and level.location_id=addition.location_id and level.condition_code=addition.condition_code
      ${historicalSourceQuantities(null)}
      where addition.organization_id=${organizationId} and consumed.unresolved>0
        and (consumed.sold>0 or consumed.written_off>0)`.execute(db),
    sql<{
      id: string;
    }>`select id from costing.manual_layer_balances where organization_id=${organizationId}
      and (remaining_quantity<0 or remaining_cost<0 or (remaining_quantity=0 and remaining_cost<>0))
      union all select id from costing.return_layer_balances where organization_id=${organizationId}
      and (remaining_quantity<0 or remaining_cost<0 or (remaining_quantity=0 and remaining_cost<>0))`.execute(
      db,
    ),
  ]);
  return [
    ...checks[0].rows.map((row) => ({
      code: 'ALLOCATION_MISMATCH',
      summary: 'Finalized component allocations do not equal its committed amount.',
      entityId: row.id,
    })),
    ...checks[2].rows.map((row) => ({
      code: 'LAYER_RECEIPT_QUANTITY_MISMATCH',
      summary: 'Cost Layer quantity differs from its canonical Receipt Line.',
      entityId: row.id,
    })),
    ...checks[3].rows.map((row) => ({
      code: row.missing ? 'UNCOSTED_INVENTORY' : 'VALUATION_QUANTITY_MISMATCH',
      summary: row.missing
        ? 'Physical inventory is missing cost-layer coverage.'
        : 'FIFO Position quantity exceeds the matching physical inventory quantity.',
      entityId: row.id,
      expected: `${row.onHand} on hand with matching cost-layer coverage`,
      observed: `${row.valued} covered · ${row.difference} ${row.missing ? 'unvalued' : 'overcovered'}`,
    })),
    ...checks[4].rows.map((row) => ({
      code: 'DELIVERED_COGS_MISSING',
      summary: 'Delivered cost-enabled fulfillment is missing COGS recognition.',
      entityId: row.id,
    })),
    ...checks[1].rows.map((row) => ({
      code: 'ADJUSTMENT_EFFECT_MISMATCH',
      summary:
        'Outbound and recognized COGS adjustment effects exceed their source Layer adjustment.',
      entityId: row.id,
    })),
    ...checks[5].rows.map((row) => ({
      code: 'NEGATIVE_FIFO_POSITION',
      summary: 'A Cost Layer Position must never have negative remaining quantity.',
      entityId: row.id,
    })),
    ...checks[6].rows.map((row) => ({
      code: 'OUTBOUND_ASSIGNMENT_QUANTITY_MISMATCH',
      summary: 'Outbound Cost Assignment quantity differs from the physical Fulfillment quantity.',
      entityId: row.id,
    })),
    ...checks[7].rows.map((row) => ({
      code: 'OUTBOUND_ASSIGNMENT_MISSING',
      summary: 'Cost-enabled physical outbound inventory is missing its Cost Assignment.',
      entityId: row.id,
    })),
    ...checks[8].rows.map((row) => ({
      code: 'COGS_ORPHAN',
      summary: 'COGS recognition has no valid Outbound Cost Assignment.',
      entityId: row.id,
    })),
    ...checks[9].rows.map((row) => ({
      code: 'FX_PROVENANCE_MISSING',
      summary: 'Cross-currency cost component is missing persisted FX provenance.',
      entityId: row.id,
    })),
    ...checks[10].rows.map((row) => ({
      code: 'VALUATION_QUANTITY_MISMATCH',
      summary: 'FIFO Position quantity exceeds the matching physical inventory quantity.',
      entityId: row.id,
    })),
    ...checks[11].rows.map((row) => ({
      code: 'ACQUISITION_RESULT_MISMATCH',
      summary: 'Shipment acquisition total or unit result is internally inconsistent.',
      entityId: row.id,
    })),
    ...checks[12].rows.map((row) => ({
      code: 'COST_LAYER_QUANTITY_CONSERVATION_MISMATCH',
      summary:
        'Cost Layer quantity is not conserved across on-hand, transit, outbound, and loss facts.',
      entityId: row.id,
    })),
    ...checks[13].rows.map((row) => ({
      code: 'PENDING_COST_QUANTITY_CONSERVATION_MISMATCH',
      summary: 'Pending cost quantity does not reconcile to the original inventory addition.',
      entityId: row.id,
    })),
    ...checks[14].rows.map((row) => ({
      code: 'HISTORICAL_COST_PENDING',
      summary:
        'Sold or written-off stock still awaits documented acquisition cost and Finance review.',
      entityId: row.id,
      expected: 'Consumed stock has a reviewed cost basis',
      observed: 'Historical cost evidence is pending',
    })),
    ...checks[15].rows.map((row) => ({
      code: 'COST_MONETARY_CONSERVATION_MISMATCH',
      summary:
        'The remaining cost must be non-negative and fully consumed sources must have no residual value.',
      entityId: row.id,
    })),
  ];
}
