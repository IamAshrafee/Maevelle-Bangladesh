import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create table platform.security_buckets (
      organization_id uuid not null references platform.organizations(id),
      bucket_at timestamptz not null,
      kind text not null,
      classification text not null default '',
      path text not null,
      ip text not null default '',
      referrer text not null default '',
      country text not null default '',
      asn text not null default '',
      agent text not null default '',
      hits integer not null check (hits > 0),
      last_seen timestamptz not null,
      primary key (organization_id, bucket_at, kind, classification, path, ip, referrer, country, asn, agent)
    );
    create index security_buckets_retention on platform.security_buckets (bucket_at);

    create table platform.security_blocks (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid not null references platform.organizations(id),
      network cidr not null,
      reason text not null,
      source text not null check (source in ('manual_admin', 'auto_honeypot', 'auto_404_spike')),
      created_at timestamptz not null default now(),
      created_by uuid,
      expires_at timestamptz,
      revoked_at timestamptz,
      revoked_by uuid
    );
    create unique index security_blocks_active_network
      on platform.security_blocks (organization_id, network) where revoked_at is null;

    create table platform.security_controls (
      organization_id uuid primary key references platform.organizations(id),
      lockdown_until timestamptz,
      updated_at timestamptz not null default now()
    );
    insert into iam.capability_definitions (capability_code, domain, description, sensitivity)
    values ('security.center.view', 'security', 'View traffic security telemetry and client addresses.', 'CRITICAL'),
           ('security.center.manage', 'security', 'Manage traffic containment and emergency lockdown.', 'CRITICAL');
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`drop table platform.security_controls, platform.security_blocks, platform.security_buckets`.execute(
    db,
  );
  await sql`delete from iam.membership_capability_grants where capability_code in ('security.center.view', 'security.center.manage');
    delete from iam.capability_definitions where capability_code in ('security.center.view', 'security.center.manage')`.execute(
    db,
  );
}
