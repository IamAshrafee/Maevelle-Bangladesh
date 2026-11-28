import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/** Recording an external decision must not silently grant internal monetary posting. */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`alter table costing.historical_cost_postings add column scope_location_ids uuid[];
    insert into iam.capability_definitions(capability_code,domain,description,sensitivity,supported_scope_types)
    values('costing.valuation.review.post','costing','Post Finance-reviewed historical stock costs and valuation corrections.','HIGH',array['LOCATION'])
    on conflict(capability_code) do nothing;
    insert into iam.membership_capability_grants(membership_id,capability_code)
    select id,'costing.valuation.review.post' from iam.organization_memberships where membership_type='OWNER' and status='ACTIVE'
    on conflict do nothing;
    update iam.capability_definitions set supported_scope_types=array['LOCATION']
      where capability_code in ('costing.view','costing.valuation.post','costing.valuation.correct','costing.valuation.review','costing.valuation.review.post')`.execute(
    db,
  );
}

export async function down(): Promise<void> {
  throw new Error('Reviewed cost posting authorization requires a forward repair.');
}
