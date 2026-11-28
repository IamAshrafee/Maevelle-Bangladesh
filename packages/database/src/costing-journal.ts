import { sql, type Kysely } from 'kysely';
import type { CostingJournalDto } from '@maevelle/contracts';
import type { DatabaseSchema } from './index.js';
import { CostingDomainError } from './costing.js';
import { valuationAccess } from './post-inventory-valuation.js';
import { requestIntegrityRun } from './integrity.js';

export async function listCostingJournal(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    allowedLocationIds?: readonly string[] | undefined;
    page: number;
    kind: 'POSTINGS' | 'LOSSES';
    reportingPeriod?: string | undefined;
  },
): Promise<CostingJournalDto> {
  const page = Math.max(1, Math.min(100000, Math.trunc(input.page) || 1));
  const pageSize = 25;
  const locations = input.allowedLocationIds ?? null;
  const period = input.reportingPeriod || null;
  if (period && !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period))
    throw new CostingDomainError('VALIDATION_FAILED', 'Select a valid reporting month.');
  const query =
    input.kind === 'POSTINGS'
      ? sql`
    select p.id,r.stock_position_id as "positionId",coalesce(variant.sku,'Unlinked') as sku,r.evidence_reference as reference,
      to_char(p.reporting_period,'YYYY-MM') as period,p.posted_at as "occurredAt",p.currency_code as currency,
      p.result->>'change' as amount,case when r.unvalued_addition_id is not null then 'Historical source valuation' else 'Valuation correction' end as description,
      (select status from platform.integrity_runs where organization_id=p.organization_id and execution_key='historical-cost:'||p.id::text order by created_at desc,id desc limit 1) as "verificationStatus",
      p.result->'effects' as effects,jsonb_build_object('kind','HISTORICAL','id',p.id) as "verificationTarget"
    from costing.historical_cost_postings p join costing.historical_stock_cost_reviews r on r.organization_id=p.organization_id and r.id=p.review_id
    join inventory.inventory_level_conditions level on level.organization_id=r.organization_id and level.id=r.stock_position_id
    join inventory.inventory_items item on item.organization_id=level.organization_id and item.id=level.inventory_item_id
    left join catalog.product_variants variant on variant.organization_id=item.organization_id and variant.id=item.variant_id
    where p.organization_id=${input.organizationId} and (${period}::text is null or to_char(p.reporting_period,'YYYY-MM')=${period})
      and (${locations}::uuid[] is null or level.location_id=any(${locations}::uuid[]))
    union all
    select v.id,v.stock_position_id,coalesce(variant.sku,'Unlinked'),v.evidence_reference,
      to_char(v.created_at at time zone org.timezone,'YYYY-MM'),v.created_at,v.currency_code,v.total_cost::text,'Existing stock valuation',
      (select status from platform.integrity_runs where organization_id=v.organization_id and execution_key='existing-stock:'||v.id::text order by created_at desc,id desc limit 1),
      jsonb_build_array(jsonb_build_object('category','ON_HAND','quantity',v.quantity::text,'amount',v.total_cost::text)),jsonb_build_object('kind','VALUATION','id',v.id)
    from costing.existing_stock_valuations v join inventory.inventory_level_conditions level on level.organization_id=v.organization_id and level.id=v.stock_position_id
    join inventory.inventory_items item on item.organization_id=level.organization_id and item.id=level.inventory_item_id
    join platform.organizations org on org.id=v.organization_id
    left join catalog.product_variants variant on variant.organization_id=item.organization_id and variant.id=item.variant_id
    where v.organization_id=${input.organizationId} and (${period}::text is null or to_char(v.created_at at time zone org.timezone,'YYYY-MM')=${period})
      and (${locations}::uuid[] is null or level.location_id=any(${locations}::uuid[]))
    union all
    select correction.id,v.stock_position_id,coalesce(variant.sku,'Unlinked'),correction.evidence_reference,
      to_char(correction.created_at at time zone org.timezone,'YYYY-MM'),correction.created_at,v.currency_code,(correction.corrected_total-correction.previous_total)::text,'On-hand valuation correction',
      (select status from platform.integrity_runs where organization_id=v.organization_id and execution_key='existing-stock:'||v.id::text order by created_at desc,id desc limit 1),
      jsonb_build_array(jsonb_build_object('category','ON_HAND','quantity',v.quantity::text,'amount',(correction.corrected_total-correction.previous_total)::text)),jsonb_build_object('kind','VALUATION','id',v.id)
    from costing.existing_stock_valuation_corrections correction join costing.existing_stock_valuations v on v.organization_id=correction.organization_id and v.id=correction.valuation_id
    join inventory.inventory_level_conditions level on level.organization_id=v.organization_id and level.id=v.stock_position_id
    join inventory.inventory_items item on item.organization_id=level.organization_id and item.id=level.inventory_item_id
    join platform.organizations org on org.id=v.organization_id
    left join catalog.product_variants variant on variant.organization_id=item.organization_id and variant.id=item.variant_id
    where correction.organization_id=${input.organizationId} and correction.review_posting_id is null
      and (${period}::text is null or to_char(correction.created_at at time zone org.timezone,'YYYY-MM')=${period})
      and (${locations}::uuid[] is null or level.location_id=any(${locations}::uuid[]))
  `
      : sql`
    select entry.id,level.id as "positionId",coalesce(variant.sku,'Unlinked') as sku,coalesce(txn.transaction_number,txn.id::text) as reference,
      coalesce(to_char(posting.reporting_period,'YYYY-MM'),to_char(txn.occurred_at at time zone org.timezone,'YYYY-MM')) as period,
      entry.created_at as "occurredAt",entry.currency_code as currency,entry.amount::text as amount,
      case when entry.posting_id is null then 'Physical inventory loss' else 'Reviewed loss cost adjustment' end as description,
      null::text as "verificationStatus",'[]'::jsonb as effects,null::jsonb as "verificationTarget"
    from costing.inventory_loss_cost_entries entry
    join costing.inventory_cost_position_movements movement on movement.organization_id=entry.organization_id and movement.id=entry.source_movement_id
    join inventory.inventory_transactions txn on txn.organization_id=entry.organization_id and txn.id=entry.inventory_transaction_id
    join platform.organizations org on org.id=entry.organization_id
    left join costing.historical_cost_postings posting on posting.organization_id=entry.organization_id and posting.id=entry.posting_id
    left join costing.cost_layers layer on layer.organization_id=movement.organization_id and layer.id=movement.cost_layer_id
    left join costing.return_cost_layers restored on restored.organization_id=movement.organization_id and restored.id=movement.return_cost_layer_id
    left join costing.unvalued_inventory_additions source on source.organization_id=movement.organization_id and source.id=movement.unvalued_addition_id
    join inventory.inventory_level_conditions level on level.organization_id=movement.organization_id
      and level.inventory_item_id=coalesce(layer.inventory_item_id,restored.inventory_item_id,source.inventory_item_id)
      and level.location_id=movement.from_location_id and level.condition_code=movement.from_condition_code
    join inventory.inventory_items item on item.organization_id=level.organization_id and item.id=level.inventory_item_id
    left join catalog.product_variants variant on variant.organization_id=item.organization_id and variant.id=item.variant_id
    where entry.organization_id=${input.organizationId}
      and (${period}::text is null or coalesce(to_char(posting.reporting_period,'YYYY-MM'),to_char(txn.occurred_at at time zone org.timezone,'YYYY-MM'))=${period})
      and (${locations}::uuid[] is null or level.location_id=any(${locations}::uuid[]))
  `;
  const {
    rows: [result],
  } = await sql<
    Pick<CostingJournalDto, 'items' | 'totalCount'>
  >`with entries as materialized (${query}),page as (
    select * from entries order by "occurredAt" desc,id desc limit ${pageSize} offset ${(page - 1) * pageSize})
    select coalesce((select jsonb_agg(to_jsonb(page) order by "occurredAt" desc,id desc) from page),'[]'::jsonb) as items,
      (select count(*)::int from entries) as "totalCount"`.execute(db);
  return { ...result!, page, pageSize };
}

export async function retryHistoricalCostVerification(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; postingId: string },
) {
  return db.transaction().execute(async (tx) => {
    const { locations } = await valuationAccess(tx, input, 'costing.valuation.review');
    const key = `historical-cost:${input.postingId}`;
    await sql`select pg_advisory_xact_lock(hashtextextended(${input.organizationId + ':' + key},0))`.execute(
      tx,
    );
    const {
      rows: [posting],
    } = await sql<{ id: string; status: string }>`select run.id,run.status
      from costing.historical_cost_postings posted join costing.historical_stock_cost_reviews review on review.organization_id=posted.organization_id and review.id=posted.review_id
      join inventory.inventory_level_conditions level on level.organization_id=review.organization_id and level.id=review.stock_position_id
      join lateral(select id,status from platform.integrity_runs where organization_id=posted.organization_id and execution_key=${key}
        order by created_at desc,id desc limit 1) run on true
      where posted.organization_id=${input.organizationId} and posted.id=${input.postingId}::uuid
        and (${locations}::uuid[] is null or level.location_id=any(${locations}::uuid[]))`.execute(
      tx,
    );
    if (!posting)
      throw new CostingDomainError('NOT_FOUND', 'The historical posting was not found.');
    if (!['FAILED', 'INTERRUPTED', 'PARTIAL'].includes(posting.status)) return posting;
    return requestIntegrityRun(tx, {
      ...input,
      triggerType: 'VERIFICATION',
      checkIds: ['costing.core'],
      executionKey: key,
    });
  });
}
