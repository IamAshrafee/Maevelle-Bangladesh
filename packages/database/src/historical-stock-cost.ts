import type { HistoricalStockCostReviewDto } from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';

import { CostingDomainError } from './costing.js';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';
import { valuationAccess } from './post-inventory-valuation.js';

export function historicalSourceQuantities(locations: readonly string[] | null) {
  return sql`cross join lateral (
    select coalesce((select sum(pending.quantity - coalesce((select sum(returned.quantity) from costing.pending_return_costs returned
      where returned.organization_id=pending.organization_id and returned.fulfillment_line_id=pending.fulfillment_line_id
      and returned.unvalued_addition_id=addition.id),0))
      from costing.pending_fulfillment_costs pending
      join fulfillment.fulfillment_lines line on line.organization_id=pending.organization_id and line.id=pending.fulfillment_line_id
      join fulfillment.fulfillments fulfil on fulfil.organization_id=line.organization_id and fulfil.id=line.fulfillment_id
      where pending.organization_id=addition.organization_id and pending.unvalued_addition_id=addition.id
        and (${locations}::uuid[] is null or fulfil.location_id=any(${locations}::uuid[]))
        and exists (select 1 from delivery.deliveries delivery where delivery.organization_id=fulfil.organization_id
          and delivery.fulfillment_id=fulfil.id and delivery.outcome_status='DELIVERED')),0) as sold,
      coalesce((select sum(movement.quantity) from costing.inventory_cost_position_movements movement
        where movement.organization_id=addition.organization_id and movement.unvalued_addition_id=addition.id
        and movement.movement_kind='WRITE_OFF'
        and not exists(select 1 from costing.historical_cost_postings posted where posted.organization_id=addition.organization_id and posted.unvalued_addition_id=addition.id)
        and (${locations}::uuid[] is null or movement.from_location_id=any(${locations}::uuid[]))),0) as written_off,
      case when exists(select 1 from costing.historical_cost_postings posted where posted.organization_id=addition.organization_id and posted.unvalued_addition_id=addition.id)
        then 0 else addition.quantity-coalesce((select sum(quantity) from costing.existing_stock_valuations valued
          where valued.organization_id=addition.organization_id and valued.unvalued_addition_id=addition.id),0) end as unresolved
  ) consumed`;
}

export const historicalReviewFields = sql`
  id, unvalued_addition_id as "sourceId", existing_valuation_id as "valuationId", historical_posting_id as "historicalPostingId", status,
  proposed_total::text as "proposedTotal", currency_code as currency, evidence_reference as "evidenceReference", reason,
  accounting_reference as "accountingReference", accounting_period as "accountingPeriod", decision_note as "decisionNote",
  evidence_snapshot as "evidenceSnapshot",
  (select posted.id from costing.historical_cost_postings posted where posted.organization_id=review.organization_id and posted.review_id=review.id) as "postingId"
`;

type Scope = { organizationId: string; actorId: string };
type Submission = Scope & {
  positionId: string;
  sourceId?: string;
  valuationId?: string;
  historicalPostingId?: string;
  proposedTotal: string;
  evidenceReference: string;
  reason: string;
  requestKey: string;
};

export async function submitHistoricalStockCostReview(
  db: Kysely<DatabaseSchema>,
  input: Submission,
) {
  const evidenceReference = input.evidenceReference.trim();
  const reason = input.reason.trim();
  if (
    [input.sourceId, input.valuationId, input.historicalPostingId].filter(Boolean).length !== 1 ||
    !/^\d{1,16}(\.\d{1,8})?$/.test(input.proposedTotal) ||
    !evidenceReference ||
    evidenceReference.length > 160 ||
    reason.length < 8 ||
    reason.length > 500
  )
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Select a source and provide a non-negative documented amount, evidence reference, and review reason.',
    );
  return db.transaction().execute(async (tx) => {
    const { locations, membershipId } = await valuationAccess(
      tx,
      input,
      input.valuationId || input.historicalPostingId
        ? 'costing.valuation.correct'
        : 'costing.valuation.post',
    );
    const {
      rows: [source],
    } = await sql<{ currency: string; evidence: object }>`
      select org.default_currency as currency, jsonb_build_object('soldQuantity', consumed.sold::text, 'writtenOffQuantity', consumed.written_off::text,'sourceQuantity',consumed.unresolved::text) as evidence
      from inventory.inventory_level_conditions level
      join costing.unvalued_inventory_additions addition on addition.organization_id=level.organization_id
        and addition.id=${input.sourceId ?? null}::uuid and addition.inventory_item_id=level.inventory_item_id
        and addition.location_id=level.location_id and addition.condition_code=level.condition_code
      join platform.organizations org on org.id=level.organization_id
      ${historicalSourceQuantities(locations)}
      where level.organization_id=${input.organizationId} and level.id=${input.positionId}::uuid
        and (${locations}::uuid[] is null or level.location_id=any(${locations}::uuid[]))
        and consumed.unresolved > 0
      union all
      select valuation.currency_code, jsonb_build_object('originalQuantity', valuation.quantity::text, 'originalTotal', valuation.total_cost::text)
      from costing.existing_stock_valuations valuation
      join inventory.inventory_level_conditions level on level.organization_id=valuation.organization_id and level.id=valuation.stock_position_id
      join costing.unvalued_inventory_additions addition on addition.organization_id=valuation.organization_id and addition.id=valuation.unvalued_addition_id
      where valuation.organization_id=${input.organizationId} and valuation.id=${input.valuationId ?? null}::uuid and level.id=${input.positionId}::uuid
        and (${locations}::uuid[] is null or (level.location_id=any(${locations}::uuid[]) and addition.location_id=any(${locations}::uuid[])))
      union all
      select posted.currency_code,jsonb_build_object('originalQuantity',posted.quantity::text,'originalTotal',posted.total_cost::text)
      from costing.historical_cost_postings posted join costing.historical_stock_cost_reviews original
        on original.organization_id=posted.organization_id and original.id=posted.review_id
      join costing.unvalued_inventory_additions addition on addition.organization_id=posted.organization_id and addition.id=posted.unvalued_addition_id
      join inventory.inventory_level_conditions level on level.organization_id=original.organization_id and level.id=original.stock_position_id
      where posted.organization_id=${input.organizationId} and posted.id=${input.historicalPostingId ?? null}::uuid and level.id=${input.positionId}::uuid
        and (${locations}::uuid[] is null or (level.location_id=any(${locations}::uuid[]) and addition.location_id=any(${locations}::uuid[])))
    `.execute(tx);
    if (!source)
      throw new CostingDomainError('NOT_FOUND', 'Historical stock-cost evidence was not found.');
    const {
      rows: [review],
    } =
      await sql<HistoricalStockCostReviewDto>`insert into costing.historical_stock_cost_reviews as review
      (organization_id,stock_position_id,unvalued_addition_id,existing_valuation_id,historical_posting_id,proposed_total,currency_code,evidence_reference,reason,evidence_snapshot,request_key,requested_by)
      values (${input.organizationId},${input.positionId},${input.sourceId ?? null},${input.valuationId ?? null},${input.historicalPostingId ?? null},${input.proposedTotal}::numeric,${source.currency},${evidenceReference},${reason},${JSON.stringify(source.evidence)}::jsonb,${input.requestKey},${input.actorId})
      on conflict do nothing returning ${historicalReviewFields}`.execute(tx);
    if (!review) {
      const {
        rows: [replay],
      } =
        await sql<HistoricalStockCostReviewDto>`select ${historicalReviewFields} from costing.historical_stock_cost_reviews review
        where organization_id=${input.organizationId} and requested_by=${input.actorId} and request_key=${input.requestKey}
          and stock_position_id=${input.positionId} and unvalued_addition_id is not distinct from ${input.sourceId ?? null}::uuid
          and existing_valuation_id is not distinct from ${input.valuationId ?? null}::uuid
          and historical_posting_id is not distinct from ${input.historicalPostingId ?? null}::uuid and proposed_total=${input.proposedTotal}::numeric
          and evidence_reference=${evidenceReference} and reason=${reason}`.execute(tx);
      if (replay) return replay;
      throw new CostingDomainError(
        'CONFLICT',
        'A review is already open for this source, or this request key was reused.',
      );
    }
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      membershipId,
      action: 'costing.historical_stock.review_requested',
      targetType: 'costing.historical_stock_cost_review',
      targetId: review.id,
    });
    return review;
  });
}

export async function decideHistoricalStockCostReview(
  db: Kysely<DatabaseSchema>,
  input: Scope & {
    reviewId: string;
    decision: 'ACCOUNTING_RECORDED' | 'DISMISSED';
    accountingReference?: string;
    accountingPeriod?: string;
    decisionNote: string;
  },
) {
  const reference = input.accountingReference?.trim() || null;
  const period = input.accountingPeriod?.trim() || null;
  const note = input.decisionNote.trim();
  if (
    note.length < 8 ||
    note.length > 500 ||
    (input.decision === 'ACCOUNTING_RECORDED' &&
      (!reference || !period || reference.length > 160 || period.length > 80))
  )
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Enter a review note and, when recorded, the accounting reference and reporting period.',
    );
  return db.transaction().execute(async (tx) => {
    const { locations, membershipId } = await valuationAccess(
      tx,
      input,
      'costing.valuation.review',
    );
    const {
      rows: [current],
    } = await sql<HistoricalStockCostReviewDto>`select ${historicalReviewFields}
      from costing.historical_stock_cost_reviews review
      where review.organization_id=${input.organizationId} and review.id=${input.reviewId}::uuid
        and exists (select 1 from inventory.inventory_level_conditions level where level.organization_id=review.organization_id
          and level.id=review.stock_position_id and (${locations}::uuid[] is null or level.location_id=any(${locations}::uuid[])))
        and (${locations}::uuid[] is null or exists (select 1 from costing.unvalued_inventory_additions addition
          where addition.organization_id=review.organization_id and addition.location_id=any(${locations}::uuid[])
          and addition.id=coalesce(review.unvalued_addition_id,(select unvalued_addition_id from costing.existing_stock_valuations valuation
            where valuation.organization_id=review.organization_id and valuation.id=review.existing_valuation_id),
            (select unvalued_addition_id from costing.historical_cost_postings posted where posted.organization_id=review.organization_id and posted.id=review.historical_posting_id))))
      for update`.execute(tx);
    if (!current) throw new CostingDomainError('NOT_FOUND', 'The review was not found.');
    const accountingReference = input.decision === 'ACCOUNTING_RECORDED' ? reference : null;
    const accountingPeriod = input.decision === 'ACCOUNTING_RECORDED' ? period : null;
    if (current.status !== 'OPEN') {
      if (
        current.status === input.decision &&
        current.accountingReference === accountingReference &&
        current.accountingPeriod === accountingPeriod &&
        current.decisionNote === note
      )
        return current;
      throw new CostingDomainError('CONFLICT', 'This review already has a recorded decision.');
    }
    const {
      rows: [review],
    } =
      await sql<HistoricalStockCostReviewDto>`update costing.historical_stock_cost_reviews as review
      set status=${input.decision}, accounting_reference=${accountingReference}, accounting_period=${accountingPeriod}, decision_note=${note},
        reviewed_by=${input.actorId}, reviewed_at=now() where id=${current.id} returning ${historicalReviewFields}`.execute(
        tx,
      );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      membershipId,
      action: 'costing.historical_stock.review_decided',
      targetType: 'costing.historical_stock_cost_review',
      targetId: current.id,
      beforeDiff: { status: current.status },
      afterDiff: { status: input.decision, accountingPeriod, accountingReference },
      reason: note,
    });
    return review!;
  });
}
