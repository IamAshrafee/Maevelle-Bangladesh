import { randomUUID } from 'node:crypto';
import type { HistoricalCostPostingDto, HistoricalCostPostingInputDto } from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import { CostingDomainError } from './costing.js';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';
import { requestIntegrityRun } from './integrity.js';
import { valuationAccess, valuationDigest } from './post-inventory-valuation.js';
import { prepareHistoricalCost } from './historical-cost-state.js';
import {
  correctHistoricalValuation,
  recordHistoricalLosses,
  valueHistoricalSource,
} from './historical-cost-effects.js';

type Request = { organizationId: string; actorId: string; reviewId: string };

async function postingAccess(db: Kysely<DatabaseSchema>, input: Request) {
  const review = await valuationAccess(db, input, 'costing.valuation.review');
  const posting = await valuationAccess(db, input, 'costing.valuation.review.post');
  return {
    ...posting,
    locations:
      review.locations === null
        ? posting.locations
        : posting.locations === null
          ? review.locations
          : review.locations.filter((id) => posting.locations!.includes(id)),
  };
}

function normalize(input: HistoricalCostPostingInputDto) {
  const decisionNote = input.decisionNote.trim();
  if (
    !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(input.reportingPeriod) ||
    decisionNote.length < 8 ||
    decisionNote.length > 500 ||
    !['CURRENT_PERIOD_EVIDENCE', 'PRIOR_PERIOD_CORRECTION'].includes(input.treatment)
  )
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Select a reporting month, accounting treatment, and a review note of at least eight characters.',
    );
  return {
    reportingPeriod: input.reportingPeriod,
    treatment: input.treatment,
    decisionNote,
    confirmZeroValue: input.confirmZeroValue === true,
  };
}

export async function previewHistoricalCostPosting(
  db: Kysely<DatabaseSchema>,
  input: Request & { posting: HistoricalCostPostingInputDto },
) {
  const posting = normalize(input.posting);
  const { locations } = await postingAccess(db, input);
  const state = await prepareHistoricalCost(db, input, locations);
  if (!/[1-9]/.test(state.preview.proposedTotal) && !posting.confirmZeroValue)
    throw new CostingDomainError(
      'VALIDATION_FAILED',
      'Documented zero value requires explicit Finance confirmation. Unknown cost must remain pending.',
    );
  return { ...state.preview, revision: valuationDigest([state.preview.revision, posting]) };
}

export async function postHistoricalCost(
  db: Kysely<DatabaseSchema>,
  input: Request & { posting: HistoricalCostPostingInputDto; revision: string },
): Promise<HistoricalCostPostingDto> {
  const posting = normalize(input.posting);
  const fingerprint = valuationDigest([input.revision, posting]);
  return db
    .transaction()
    .execute(async (tx) => {
      const { locations, membershipId } = await postingAccess(tx, input);
      const {
        rows: [review],
      } = await sql<{ itemId: string }>`select a.inventory_item_id as "itemId"
      from costing.historical_stock_cost_reviews r
      left join costing.existing_stock_valuations v on v.organization_id=r.organization_id and v.id=r.existing_valuation_id
      left join costing.historical_cost_postings hp on hp.organization_id=r.organization_id and hp.id=r.historical_posting_id
      join costing.unvalued_inventory_additions a on a.organization_id=r.organization_id and a.id=coalesce(r.unvalued_addition_id,v.unvalued_addition_id,hp.unvalued_addition_id)
      where r.organization_id=${input.organizationId} and r.id=${input.reviewId}::uuid
        and (${locations}::uuid[] is null or a.location_id=any(${locations}::uuid[])) for update of r`.execute(
        tx,
      );
      if (!review) throw new CostingDomainError('NOT_FOUND', 'The Finance review was not found.');
      const {
        rows: [replay],
      } = await sql<{
        result: HistoricalCostPostingDto;
        fingerprint: string;
        scopeLocationIds: string[] | null;
      }>`select result,request_fingerprint as fingerprint,scope_location_ids as "scopeLocationIds"
      from costing.historical_cost_postings where organization_id=${input.organizationId} and review_id=${input.reviewId}`.execute(
        tx,
      );
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new CostingDomainError(
            'CONFLICT',
            'This review was already posted with different details.',
          );
        // Replays use the posting's actual locations, not unrelated warehouses
        // that happen to hold the same SKU. Unknown legacy scope remains Owner-only.
        if (
          locations !== null &&
          (replay.scopeLocationIds === null ||
            replay.scopeLocationIds.some((id) => !locations.includes(id)))
        )
          throw new CostingDomainError(
            'NOT_FOUND',
            'The posting result is outside your current Finance location access.',
          );
        return replay.result;
      }
      // Returns lock fulfillment lines before inventory. Use the same ordering here.
      await sql`select l.id from fulfillment.fulfillment_lines l join orders.order_lines o on o.organization_id=l.organization_id and o.id=l.order_line_id
      join inventory.inventory_items item on item.organization_id=o.organization_id and item.variant_id=o.variant_id
      where item.organization_id=${input.organizationId} and item.id=${review.itemId} order by l.id for update of l`.execute(
        tx,
      );
      await sql`select id from inventory.inventory_levels where organization_id=${input.organizationId} and inventory_item_id=${review.itemId}
      order by location_id,id for update`.execute(tx);
      const state = await prepareHistoricalCost(tx, input, locations);
      if (!/[1-9]/.test(state.preview.proposedTotal) && !posting.confirmZeroValue)
        throw new CostingDomainError(
          'VALIDATION_FAILED',
          'Confirm the documented zero acquisition value before posting.',
        );
      if (valuationDigest([state.preview.revision, posting]) !== input.revision)
        throw new CostingDomainError(
          'CONFLICT',
          'Stock or cost evidence changed. Preview the Finance posting again.',
        );
      const id = randomUUID();
      const run = await requestIntegrityRun(tx, {
        ...input,
        triggerType: 'VERIFICATION',
        checkIds: ['costing.core'],
        executionKey: `historical-cost:${id}`,
      });
      const response: HistoricalCostPostingDto = {
        ...state.preview,
        revision: input.revision,
        id,
        reportingPeriod: posting.reportingPeriod,
        treatment: posting.treatment,
        postedAt: new Date().toISOString(),
        verificationRunId: run.id,
      };
      const affectedLocations = [
        ...new Set([
          state.review.locationId,
          ...state.buckets.flatMap((bucket) => [
            bucket.locationId,
            ...(bucket.destinationId ? [bucket.destinationId] : []),
          ]),
        ]),
      ].sort();
      await sql`insert into costing.historical_cost_postings(id,organization_id,review_id,unvalued_addition_id,quantity,total_cost,currency_code,reporting_period,treatment,posted_by,result,request_fingerprint,scope_location_ids)
      values (${id},${input.organizationId},${input.reviewId},${state.review.sourceId},${state.preview.quantity}::numeric,${state.preview.proposedTotal}::numeric,
        ${state.preview.currency},${posting.reportingPeriod + '-01'}::date,${posting.treatment},${input.actorId},${JSON.stringify(response)}::jsonb,${fingerprint},${affectedLocations}::uuid[])`.execute(
        tx,
      );
      // Inserting the posting hides the resolved pending facts from future operations.
      // The locked, reconciled state supplies the exact allocations for this transaction.
      if (state.review.sourceId) await valueHistoricalSource(tx, input.organizationId, id, state);
      else await correctHistoricalValuation(tx, input.organizationId, input.actorId, id, state);
      await recordHistoricalLosses(tx, input.organizationId, id, state);
      await sql`update costing.historical_stock_cost_reviews set status='ACCOUNTING_RECORDED',accounting_reference=${'Maevelle:' + id},
      accounting_period=${posting.reportingPeriod},decision_note=${posting.decisionNote},reviewed_by=${input.actorId},reviewed_at=now()
      where organization_id=${input.organizationId} and id=${input.reviewId}`.execute(tx);
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorType: 'USER',
        actorId: input.actorId,
        membershipId,
        action: 'costing.historical_stock.posted',
        targetType: 'costing.historical_cost_posting',
        targetId: id,
        afterDiff: {
          reviewId: input.reviewId,
          reportingPeriod: posting.reportingPeriod,
          treatment: posting.treatment,
        },
        reason: posting.decisionNote,
      });
      await sql`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
      values (${input.organizationId},'costing.historical_stock.posted',1,'costing.historical_cost_posting',${id},1,
        ${JSON.stringify({ postingId: id, reviewId: input.reviewId })}::jsonb,now())`.execute(tx);
      return response;
    })
    .catch((error: unknown) => {
      const code = (error as { code?: string })?.code;
      if (code === '40P01' || code === '40001')
        throw new CostingDomainError(
          'CONFLICT',
          'Another stock operation ran at the same time. Review the current costs and retry.',
        );
      throw error;
    });
}
