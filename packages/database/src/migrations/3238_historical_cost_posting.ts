import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    -- Cost reports retain the same precision as authoritative Costing facts.
    alter table analytics.sales_facts alter column acquisition_cost_amount type numeric(24,8),
      alter column gross_margin_amount type numeric(24,8);
    alter table analytics.cost_facts alter column amount type numeric(24,8);
    alter table costing.historical_stock_cost_reviews add unique(organization_id,id);
    alter table costing.historical_stock_cost_reviews drop constraint historical_stock_cost_reviews_proposed_total_check,
      add check(proposed_total>=0);
    alter table costing.existing_stock_valuation_corrections drop constraint existing_stock_valuation_corrections_previous_total_check,
      drop constraint existing_stock_valuation_corrections_check,
      add check(previous_total>=0),add check(corrected_total>=0 and corrected_total<>previous_total);
    create table costing.historical_cost_postings (
      id uuid primary key default uuidv7(), organization_id uuid not null,
      review_id uuid not null unique, unvalued_addition_id uuid,
      quantity numeric(20,6) not null check (quantity > 0), total_cost numeric(24,8) not null check (total_cost >= 0),
      currency_code text not null, reporting_period date not null check (extract(day from reporting_period)=1),
      treatment text not null check (treatment in ('CURRENT_PERIOD_EVIDENCE','PRIOR_PERIOD_CORRECTION')),
      posted_by uuid not null, posted_at timestamptz not null default now(), result jsonb not null, request_fingerprint text not null,
      unique(organization_id,id),
      foreign key(organization_id,unvalued_addition_id) references costing.unvalued_inventory_additions(organization_id,id),
      foreign key(organization_id,review_id) references costing.historical_stock_cost_reviews(organization_id,id)
    );
    create unique index historical_posting_source_unique on costing.historical_cost_postings(organization_id,unvalued_addition_id) where unvalued_addition_id is not null;
    create trigger historical_cost_postings_immutable before update or delete on costing.historical_cost_postings
      for each row execute function inventory.reject_immutable_ledger_mutation();
    alter table costing.cogs_recognitions add column historical_posting_id uuid,
      add foreign key(organization_id,historical_posting_id) references costing.historical_cost_postings(organization_id,id);
    alter table costing.historical_stock_cost_reviews drop constraint historical_stock_cost_reviews_check,
      add column historical_posting_id uuid,
      add foreign key(organization_id,historical_posting_id) references costing.historical_cost_postings(organization_id,id),
      add check(num_nonnulls(unvalued_addition_id,existing_valuation_id,historical_posting_id)=1);
    create unique index historical_reviews_open_posting on costing.historical_stock_cost_reviews(organization_id,historical_posting_id)
      where status='OPEN' and historical_posting_id is not null;
    alter table costing.existing_stock_valuation_corrections alter column valuation_id drop not null,
      add column historical_posting_id uuid,
      add column review_posting_id uuid,
      add foreign key(organization_id,historical_posting_id) references costing.historical_cost_postings(organization_id,id),
      add foreign key(organization_id,review_posting_id) references costing.historical_cost_postings(organization_id,id),
      add check(num_nonnulls(valuation_id,historical_posting_id)=1);
    alter table costing.cost_layers add column historical_cost_posting_id uuid unique,
      add foreign key(organization_id,historical_cost_posting_id) references costing.historical_cost_postings(organization_id,id),
      drop constraint cost_layers_one_acquisition_source,
      add constraint cost_layers_one_acquisition_source check (
        (num_nonnulls(existing_stock_valuation_id,historical_cost_posting_id)=0 and inbound_receipt_line_id is not null and shipment_allocation_id is not null)
        or (num_nonnulls(existing_stock_valuation_id,historical_cost_posting_id)=1 and inbound_receipt_line_id is null and shipment_allocation_id is null and source_revision_id is null));

    -- Keep original pending facts immutable and expose unresolved facts to existing operations.
    alter table costing.pending_fulfillment_costs rename to pending_fulfillment_cost_facts;
    alter table costing.pending_return_costs rename to pending_return_cost_facts;
    create view costing.pending_fulfillment_costs as select fact.* from costing.pending_fulfillment_cost_facts fact
      where not exists(select 1 from costing.historical_cost_postings posted where posted.organization_id=fact.organization_id and posted.unvalued_addition_id=fact.unvalued_addition_id);
    create view costing.pending_return_costs as select fact.* from costing.pending_return_cost_facts fact
      where not exists(select 1 from costing.historical_cost_postings posted where posted.organization_id=fact.organization_id and posted.unvalued_addition_id=fact.unvalued_addition_id);
    alter table costing.transfer_cost_allocations add column resolved_by_posting_id uuid,
      add foreign key(organization_id,resolved_by_posting_id) references costing.historical_cost_postings(organization_id,id);
    create table costing.historical_line_cost_adjustments (
      organization_id uuid not null,posting_id uuid not null,line_id uuid not null,cost_layer_adjustment_id uuid not null,amount numeric(24,8) not null,
      primary key(posting_id,line_id),
      foreign key(organization_id,posting_id) references costing.historical_cost_postings(organization_id,id),
      foreign key(organization_id,line_id) references costing.outbound_cost_assignment_lines(organization_id,id)
      ,foreign key(organization_id,cost_layer_adjustment_id) references costing.cost_layer_adjustments(organization_id,id)
    );
    create table costing.historical_return_cost_adjustments (
      organization_id uuid not null,posting_id uuid not null,return_layer_id uuid not null,amount numeric(24,8) not null,
      primary key(posting_id,return_layer_id),
      foreign key(organization_id,posting_id) references costing.historical_cost_postings(organization_id,id),
      foreign key(organization_id,return_layer_id) references costing.return_cost_layers(organization_id,id)
    );
    create trigger historical_line_adjustments_immutable before update or delete on costing.historical_line_cost_adjustments
      for each row execute function inventory.reject_immutable_ledger_mutation();
    create trigger historical_return_adjustments_immutable before update or delete on costing.historical_return_cost_adjustments
      for each row execute function inventory.reject_immutable_ledger_mutation();
    create view costing.effective_return_cost_layers as
      select layer.*,round(coalesce(layer.exact_total_cost,layer.quantity*layer.unit_cost),8)+coalesce(adjustment.amount,0) as effective_total_cost
      from costing.return_cost_layers layer
      left join lateral(select sum(amount) as amount from costing.historical_return_cost_adjustments
        where organization_id=layer.organization_id and return_layer_id=layer.id) adjustment on true;
    create view costing.effective_outbound_cost_lines as
      select line.*,line.total_cost+coalesce(adjustment.amount,0) as effective_total_cost
      from costing.outbound_cost_assignment_lines line
      left join lateral(select sum(amount) as amount from costing.historical_line_cost_adjustments
        where organization_id=line.organization_id and line_id=line.id) adjustment on true;
    create table costing.historical_cogs_entries (
      id uuid primary key default uuidv7(),organization_id uuid not null,posting_id uuid not null,
      outbound_assignment_id uuid not null,total_cost numeric(24,8) not null,currency_code text not null,
      created_at timestamptz not null default now(),unique(posting_id,outbound_assignment_id),
      foreign key(organization_id,posting_id) references costing.historical_cost_postings(organization_id,id),
      foreign key(organization_id,outbound_assignment_id) references costing.outbound_cost_assignments(organization_id,id)
    );
    create table costing.inventory_loss_cost_entries (
      id uuid primary key default uuidv7(),organization_id uuid not null,posting_id uuid,
      source_movement_id uuid not null,inventory_transaction_id uuid not null,quantity numeric(20,6) not null check(quantity>0),
      amount numeric(24,8) not null,currency_code text not null,created_at timestamptz not null default now(),
      foreign key(organization_id,posting_id) references costing.historical_cost_postings(organization_id,id),
      foreign key(organization_id,source_movement_id) references costing.inventory_cost_position_movements(organization_id,id),
      foreign key(organization_id,inventory_transaction_id) references inventory.inventory_transactions(organization_id,id)
    );
    create index historical_cogs_assignment on costing.historical_cogs_entries(organization_id,outbound_assignment_id);
    create index inventory_loss_cost_posting on costing.inventory_loss_cost_entries(organization_id,posting_id);
    create unique index inventory_loss_original_movement on costing.inventory_loss_cost_entries(organization_id,source_movement_id) where posting_id is null;
    create trigger historical_cogs_entries_immutable before update or delete on costing.historical_cogs_entries
      for each row execute function inventory.reject_immutable_ledger_mutation();
    create trigger inventory_loss_cost_entries_immutable before update or delete on costing.inventory_loss_cost_entries
      for each row execute function inventory.reject_immutable_ledger_mutation();
    create view costing.manual_layer_balances as
      select layer.id,layer.organization_id,
        layer.original_quantity-coalesce(issued.quantity,0)-coalesce(lost.quantity,0) as remaining_quantity,
        layer.base_purchase_cost+coalesce(adjusted.amount,0)-coalesce(issued.amount,0)-coalesce(expensed.amount,0) as remaining_cost
      from costing.cost_layers layer
      left join lateral(select sum(quantity) as quantity,sum(effective_total_cost) as amount from costing.effective_outbound_cost_lines
        where organization_id=layer.organization_id and cost_layer_id=layer.id) issued on true
      left join lateral(select sum(quantity) as quantity from costing.inventory_cost_position_movements
        where organization_id=layer.organization_id and cost_layer_id=layer.id and movement_kind='WRITE_OFF') lost on true
      left join lateral(select sum(delta_total_cost) as amount from costing.cost_layer_adjustments
        where organization_id=layer.organization_id and cost_layer_id=layer.id) adjusted on true
      left join lateral(select sum(entry.amount) as amount from costing.inventory_loss_cost_entries entry
        join costing.inventory_cost_position_movements movement on movement.organization_id=entry.organization_id and movement.id=entry.source_movement_id
        where entry.organization_id=layer.organization_id and (movement.cost_layer_id=layer.id or entry.posting_id=layer.historical_cost_posting_id)) expensed on true
      where layer.existing_stock_valuation_id is not null or layer.historical_cost_posting_id is not null;
    create view costing.return_layer_balances as
      select layer.id,layer.organization_id,
        layer.quantity-coalesce(issued.quantity,0)-coalesce(lost.quantity,0) as remaining_quantity,
        layer.effective_total_cost-coalesce(issued.amount,0)-coalesce(expensed.amount,0) as remaining_cost
      from costing.effective_return_cost_layers layer
      left join lateral(select sum(quantity) as quantity,sum(effective_total_cost) as amount from costing.effective_outbound_cost_lines
        where organization_id=layer.organization_id and return_cost_layer_id=layer.id) issued on true
      left join lateral(select sum(quantity) as quantity from costing.inventory_cost_position_movements
        where organization_id=layer.organization_id and return_cost_layer_id=layer.id and movement_kind='WRITE_OFF') lost on true
      left join lateral(select sum(entry.amount) as amount from costing.inventory_loss_cost_entries entry
        join costing.inventory_cost_position_movements movement on movement.organization_id=entry.organization_id and movement.id=entry.source_movement_id
        where entry.organization_id=layer.organization_id and movement.return_cost_layer_id=layer.id) expensed on true;
    create index historical_line_adjustment_source on costing.historical_line_cost_adjustments(organization_id,line_id);
    create index historical_return_adjustment_source on costing.historical_return_cost_adjustments(organization_id,return_layer_id);
    create index historical_posting_period on costing.historical_cost_postings(organization_id,reporting_period,posted_at desc,id desc);
    create index inventory_loss_history on costing.inventory_loss_cost_entries(organization_id,created_at desc,id desc);
    create index cost_movement_acquisition_loss on costing.inventory_cost_position_movements(organization_id,cost_layer_id) where movement_kind='WRITE_OFF';
    create index cost_movement_return_loss on costing.inventory_cost_position_movements(organization_id,return_cost_layer_id) where movement_kind='WRITE_OFF';
    create index outbound_acquisition_cost_source on costing.outbound_cost_assignment_lines(organization_id,cost_layer_id);
    create index outbound_return_cost_source on costing.outbound_cost_assignment_lines(organization_id,return_cost_layer_id);
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Historical cost postings require forward repair.');
}
