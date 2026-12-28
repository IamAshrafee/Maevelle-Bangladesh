import { sql } from 'kysely';
import type { SecurityRow, SecuritySummary, SecurityView } from '@maevelle/contracts';
import type { MaevelleDatabase } from './index.js';
import { appendAuditEvent, appendAuditEvents } from './platform.js';

export interface SecurityBucket {
  bucketAt: string;
  kind: string;
  classification: string;
  path: string;
  ip: string;
  referrer: string;
  country: string;
  asn: string;
  agent: string;
  hits: number;
  lastSeen: string;
}

export interface SecurityBlock {
  id: string;
  network: string;
  expiresAt: string | null;
}

export async function loadTrafficControls(db: MaevelleDatabase, code: string) {
  const result = await sql<{
    id: string;
    lockdownUntil: string | null;
    probeThreshold: number;
    probeBlockSeconds: number;
  }>`
    select o.id, c.lockdown_until::text as "lockdownUntil",
      coalesce(c.probe_threshold, 12) as "probeThreshold",
      coalesce(c.probe_block_seconds, 900) as "probeBlockSeconds"
    from platform.organizations o left join platform.security_controls c on c.organization_id=o.id
    where o.code=${code}
  `.execute(db);
  const organization = result.rows[0];
  if (!organization) return;
  const blocks = await sql<SecurityBlock>`
    select id, network::text, expires_at::text as "expiresAt" from platform.security_blocks
    where organization_id=${organization.id} and revoked_at is null and (expires_at is null or expires_at > now())
    order by created_at desc limit 2000
  `.execute(db);
  return { ...organization, blocks: blocks.rows };
}

export async function writeSecurityBuckets(
  db: MaevelleDatabase,
  org: string,
  rows: SecurityBucket[],
) {
  if (!rows.length) return;
  await db.transaction().execute(async (tx) => {
    await sql`set local statement_timeout = '2s'`.execute(tx);
    await sql`
      insert into platform.security_buckets
        (organization_id, bucket_at, kind, classification, path, ip, referrer, country, asn, agent, hits, last_seen)
      values ${sql.join(
        rows.map(
          (r) => sql`(${org}, ${r.bucketAt}, ${r.kind}, ${r.classification}, ${r.path},
        ${r.ip}, ${r.referrer}, ${r.country}, ${r.asn}, ${r.agent}, ${r.hits}, ${r.lastSeen})`,
        ),
      )}
      on conflict (organization_id, bucket_at, kind, classification, path, ip, referrer, country, asn, agent)
      do update set hits=security_buckets.hits + excluded.hits,
        last_seen=greatest(security_buckets.last_seen, excluded.last_seen)
    `.execute(tx);
    await appendAuditEvents(
      tx,
      rows
        .filter(({ kind }) => kind.startsWith('alert_'))
        .map((row) => ({
          organizationId: org,
          actorType: 'SYSTEM',
          action: 'security.center.alert',
          targetType: 'TRAFFIC_SECURITY',
          reason: row.kind.slice('alert_'.length),
        })),
    );
  });
}

export async function pruneSecurityBuckets(db: MaevelleDatabase) {
  await sql`delete from platform.security_buckets where ctid in (
    select ctid from platform.security_buckets where bucket_at < now() - interval '30 days'
    order by bucket_at limit 5000
  )`.execute(db);
  await sql`delete from platform.security_blocks where id in (
    select id from platform.security_blocks where source <> 'manual_admin'
      and expires_at < now() - interval '30 days'
    order by expires_at limit 1000
  )`.execute(db);
}

export async function readSecuritySummary(db: MaevelleDatabase, org: string, hours: number) {
  const result = await sql<Omit<SecuritySummary, 'canManage' | 'currentIp'>>`
    select
      coalesce(sum(hits) filter (where kind='blocked' or kind='rate_limited'),0)::float8 as blocked,
      coalesce(sum(hits) filter (where kind='probe_spike'),0)::float8 as spikes,
      coalesce(sum(hits) filter (where kind in ('honeypot_trip','form_honeypot')),0)::float8 as honeypots,
      coalesce(sum(hits) filter (where kind='auth_failure'),0)::float8 as auth,
      coalesce(sum(hits) filter (where kind='collection_dropped'),0)::float8 as dropped,
      max(last_seen)::text as "lastObserved",
      (select count(*)::int from platform.security_blocks where organization_id=${org}
        and revoked_at is null and (expires_at is null or expires_at > now())) as "activeBlocks",
      (select lockdown_until::text from platform.security_controls where organization_id=${org}
        and lockdown_until > now()) as "lockdownUntil",
      coalesce((select probe_threshold from platform.security_controls where organization_id=${org}),12) as "probeThreshold",
      coalesce((select probe_block_seconds from platform.security_controls where organization_id=${org}),900) as "probeBlockSeconds"
    from platform.security_buckets
    where organization_id=${org} and bucket_at >= now() - make_interval(hours => ${hours})
  `.execute(db);
  return result.rows[0]!;
}

export async function listSecurityRows(
  db: MaevelleDatabase,
  input: {
    org: string;
    hours: number;
    view: SecurityView;
    search: string;
    classification: string;
    page: number;
  },
) {
  const { org, hours, view, search, classification, page } = input;
  const offset = (page - 1) * 25;
  const filter = search.trim().toLowerCase();
  if (view === 'blocks') {
    return (
      await sql<SecurityRow>`
      select network::text as key, source as classification, created_at::text as "lastSeen", reason as details,
        host(network) as ip, 0 as "uniqueIps", null as country, null as asn, null as agent,
        id as "blockId", expires_at::text as "expiresAt",
        (select coalesce(sum(b.hits),0)::float8 from platform.security_buckets b
         where b.organization_id=${org} and b.kind='blocked' and b.path=s.id::text) as hits
      from platform.security_blocks s where organization_id=${org} and revoked_at is null
        and (expires_at is null or expires_at > now()) and (${filter} = '' or strpos(network::text,${filter}) > 0)
      order by created_at desc,id limit 26 offset ${offset}
    `.execute(db)
    ).rows;
  }
  if (view === 'audit') {
    return (
      await sql<SecurityRow>`
      select action as key, actor_type as classification, created_at::text as "lastSeen",
        concat_ws(' · ', reason, actor_id::text) as details, metadata->>'clientIp' as ip,
        1 as hits, 0 as "uniqueIps", null as country, null as asn, null as agent, null as "blockId", null as "expiresAt"
      from audit.audit_events where organization_id=${org} and left(action,15)='security.center'
        and created_at >= now() - make_interval(hours => ${hours})
        and (${filter}='' or strpos(lower(action || ' ' || coalesce(reason,'')), ${filter}) > 0)
      order by created_at desc, id limit 26 offset ${offset}
    `.execute(db)
    ).rows;
  }
  const grouping = view === 'sources' ? sql`ip, classification` : sql`path, classification`;
  const key = view === 'sources' ? sql`ip` : sql`path`;
  return (
    await sql<SecurityRow>`
    with observed as (
      select *, case when ${view}='activity' then kind else security_buckets.classification end as label
      from platform.security_buckets where organization_id=${org} and bucket_at >= now() - make_interval(hours => ${hours})
        and (${view}='activity' and kind not in ('missing', 'honeypot_trip')
          or ${view}<>'activity' and kind in ('missing','honeypot_trip'))
        and (${classification}='' or security_buckets.classification=${classification})
        and (${filter}='' or strpos(lower(path),${filter}) > 0 or strpos(ip,${filter}) > 0)
    ), grouped as (
      select ${key} as key, max(label) as classification, max(last_seen) as observed_at,
        sum(hits)::float8 as hits, count(distinct nullif(ip,''))::int as "uniqueIps",
        max(nullif(referrer,'')) as details, max(nullif(ip,'')) as ip,
        max(nullif(country,'')) as country, max(nullif(asn,'')) as asn, max(nullif(agent,'')) as agent
      from observed group by ${grouping}, label
    )
    select grouped.*, observed_at::text as "lastSeen", block.id as "blockId", block.expires_at::text as "expiresAt"
    from grouped left join lateral (
      select id, expires_at from platform.security_blocks where organization_id=${org}
        and revoked_at is null and (expires_at is null or expires_at > now())
        and ${view}='sources' and network >>= nullif(grouped.ip,'')::inet
      order by masklen(network) desc limit 1
    ) block on true
    order by ${view === 'activity' ? sql`observed_at desc, hits desc` : sql`hits desc, observed_at desc`}, key, classification
    limit 26 offset ${offset}
  `.execute(db)
  ).rows;
}

export async function applySecurityAction(
  db: MaevelleDatabase,
  actor: { org: string; userId: string; membershipId: string; ip?: string; requestId: string },
  input: {
    action: 'block' | 'revoke' | 'lockdown' | 'probe_policy';
    value: string;
    seconds: number | null;
    reason: string;
  },
) {
  return db.transaction().execute(async (tx) => {
    // Serialize containment changes with the organization row and audit in the same transaction.
    await sql`select id from platform.organizations where id=${actor.org} for update`.execute(tx);
    let targetId: string | undefined;
    if (input.action === 'block') {
      const inserted = await sql<{ id: string }>`
        insert into platform.security_blocks (organization_id, network, reason, source, created_by, expires_at)
        select ${actor.org}, network(set_masklen(${input.value}::inet, masklen(${input.value}::inet))),
          ${input.reason}, 'manual_admin', ${actor.userId}, now() + make_interval(secs => ${input.seconds})
        where (select count(*) from platform.security_blocks where organization_id=${actor.org}
          and revoked_at is null and (expires_at is null or expires_at > now())) < 1000
        on conflict (organization_id,network) where revoked_at is null do update
          set reason=excluded.reason, source=excluded.source, created_at=now(),
              created_by=excluded.created_by, expires_at=excluded.expires_at
          where security_blocks.expires_at <= now()
        returning id
      `.execute(tx);
      targetId = inserted.rows[0]?.id;
    } else if (input.action === 'revoke') {
      const revoked = await sql<{ id: string }>`
        update platform.security_blocks set revoked_at=now(), revoked_by=${actor.userId}
        where id=${input.value} and organization_id=${actor.org} and revoked_at is null
        returning id
      `.execute(tx);
      targetId = revoked.rows[0]?.id;
    } else if (input.action === 'probe_policy') {
      await sql`
        insert into platform.security_controls (organization_id, probe_threshold, probe_block_seconds)
        values (${actor.org}, ${Number(input.value)}, ${input.seconds})
        on conflict (organization_id) do update set probe_threshold=excluded.probe_threshold,
          probe_block_seconds=excluded.probe_block_seconds, updated_at=now()
      `.execute(tx);
      targetId = actor.org;
    } else {
      await sql`insert into platform.security_controls (organization_id,lockdown_until)
        values (${actor.org}, now() + make_interval(secs => ${input.seconds}))
        on conflict (organization_id) do update set lockdown_until=excluded.lockdown_until,updated_at=now()`.execute(
        tx,
      );
      targetId = actor.org;
    }
    if (!targetId) return false;
    await appendAuditEvent(tx, {
      organizationId: actor.org,
      actorType: 'STAFF',
      actorId: actor.userId,
      membershipId: actor.membershipId,
      action: 'security.center.' + input.action,
      targetType: 'TRAFFIC_SECURITY',
      targetId,
      requestId: actor.requestId,
      reason: input.reason,
      metadata: { clientIp: actor.ip ?? null, target: input.value, durationSeconds: input.seconds },
    });
    return true;
  });
}

export async function persistAutomaticBlocks(
  db: MaevelleDatabase,
  org: string,
  blocks: { ip: string; source: 'auto_honeypot' | 'auto_404_spike'; expiresAt: string }[],
) {
  if (!blocks.length) return;
  await sql`
    insert into platform.security_blocks (organization_id,network,reason,source,expires_at)
    values ${sql.join(
      blocks.map(
        (block) => sql`(${org}, ${block.ip}::cidr, 'Automatic probe containment',
      ${block.source}, ${block.expiresAt})`,
      ),
    )}
    on conflict (organization_id,network) where revoked_at is null do update
    set source=excluded.source, reason=excluded.reason, created_at=now(), expires_at=excluded.expires_at
    where security_blocks.expires_at <= now()
  `.execute(db);
}
