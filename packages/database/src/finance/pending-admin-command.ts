import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import { FinanceDomainError } from './error.js';

type Actor = { organizationId: string; actorId: string };
type Db = Kysely<DatabaseSchema>;

export async function recordPendingAdminFinanceCommand(
  db: Db,
  actor: Actor,
  route: string,
  key: string,
  payload: Record<string, unknown>,
) {
  const serialized = JSON.stringify(payload);
  const { rows } = await sql`
    insert into finance.pending_admin_commands(organization_id,actor_id,route,request_key,request_body)
    values(${actor.organizationId},${actor.actorId},${route},${key},${serialized}::json)
    on conflict (organization_id,actor_id) do update set request_key=excluded.request_key
      where pending_admin_commands.request_key=excluded.request_key
        and pending_admin_commands.route=excluded.route
        and pending_admin_commands.request_body::jsonb=excluded.request_body::jsonb
    returning request_key
  `.execute(db);
  if (!rows.length)
    throw new FinanceDomainError(
      'CONFLICT',
      'A request is awaiting confirmation. Open Financial Safety or General Ledger recovery and retry the saved request before posting another.',
    );
}

export async function getPendingAdminFinanceCommand(db: Db, actor: Actor) {
  const {
    rows: [command],
  } = await sql<{ route: string; request_body: Record<string, unknown> }>`
    select route,request_body from finance.pending_admin_commands
    where organization_id=${actor.organizationId} and actor_id=${actor.actorId}
  `.execute(db);
  return command ?? null;
}

export async function settlePendingAdminFinanceCommand(
  db: Db,
  actor: Actor,
  route: string,
  key: string,
) {
  await sql`delete from finance.pending_admin_commands
    where organization_id=${actor.organizationId} and actor_id=${actor.actorId} and route=${route}
      and request_key=${key}`.execute(db);
}

export async function pendingFinanceReview(db: Db, organizationId: string, page: number) {
  const size = 25;
  const { rows } = await sql<{
    actor_id: string;
    actor_name: string;
    route: string;
    created_at: string;
  }>`
    select c.actor_id,u.name as actor_name,c.route,c.created_at::text
    from finance.pending_admin_commands c join iam.users u on u.id=c.actor_id
    where c.organization_id=${organizationId} and c.created_at<=now()-interval '2 minutes'
    order by c.created_at,c.actor_id limit ${size + 1} offset ${(page - 1) * size}
  `.execute(db);
  return { items: rows.slice(0, size), hasNext: rows.length > size };
}
