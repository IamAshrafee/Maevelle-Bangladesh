import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`
    create index finance_pending_admin_worklist on finance.pending_admin_commands
      (organization_id,created_at,actor_id);
    insert into iam.capability_definitions(capability_code,domain,description,sensitivity)
    values ('finance.recovery.review','finance','Review unresolved finance submissions across operators.','RESTRICTED')
    on conflict do nothing;
  `.execute(db);
}
export async function down(): Promise<void> {
  throw new Error('Use forward repair to preserve finance recovery access and evidence.');
}
