import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>) {
  await sql`
    create table finance.pending_admin_commands (
      organization_id uuid not null references platform.organizations(id),
      actor_id uuid not null references iam.users(id),
      route text not null check (length(route) between 1 and 240),
      request_key text not null check (length(request_key) between 8 and 160),
      request_body json not null check (json_typeof(request_body) = 'object'),
      created_at timestamptz not null default now(),
      primary key (organization_id,actor_id)
    );
  `.execute(db);
}
export async function down(): Promise<void> {
  throw new Error('Use forward repair to preserve pending financial commands.');
}
