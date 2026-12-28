import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabase, sql } from '@maevelle/database';
import {
  createOrganization,
  listSecurityRows,
  readSecuritySummary,
  applySecurityAction,
  pruneSecurityBuckets,
  writeSecurityBuckets,
} from '@maevelle/database/platform';
import { registerTrafficMonitor } from './traffic-monitor.js';
import { accountQuota, formTrap } from './traffic-policy.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 2,
});
const app = Fastify({ logger: false });
const organizationCode = 'traffic-security-' + crypto.randomUUID();
const config = {
  storefrontBaseUrl: 'https://shop.example',
  storefrontOrganizationCode: organizationCode,
  betterAuthSecret: 'fixture-secret',
  apiTrustedGatewayIp: '192.0.2.2',
};
const monitor = registerTrafficMonitor(app, database, config);
app.get('/catalog', async () => ({ ok: true }));
let organizationId: string;

beforeAll(async () => {
  const organization = await createOrganization(database.db, {
    code: organizationCode,
    displayName: 'Traffic fixture',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  organizationId = organization.id;
  await monitor.refresh();
});

afterAll(async () => {
  await app.close();
  await database.close();
});

describe('security telemetry and enforcement', () => {
  it('keeps successful browsing outside the security database path, including a store outage', async () => {
    const execute = vi.spyOn(database.db, 'transaction');
    for (let i = 0; i < 150; i++) {
      const response = await app.inject({ url: '/catalog', remoteAddress: '192.0.2.10' });
      expect(response.statusCode).toBe(200);
    }
    expect(execute).not.toHaveBeenCalled();
    execute.mockRestore();
    const read = vi
      .spyOn(database.db, 'executeQuery')
      .mockRejectedValueOnce(new Error('unavailable'));
    await monitor.refresh();
    read.mockRestore();
    expect((await app.inject({ url: '/catalog' })).statusCode).toBe(200);
  });

  it('records traps by verified source, contains corroborated probes and drops sensitive URL segments', async () => {
    const remoteAddress = config.apiTrustedGatewayIp;
    const headers = {
      'x-maevelle-client-ip': '198.51.100.92',
      'x-forwarded-for': '198.51.100.200',
    };
    expect(
      (await app.inject({ url: '/.env?secret=canary', remoteAddress, headers })).statusCode,
    ).toBe(404);
    expect((await app.inject({ url: '/catalog', remoteAddress, headers })).statusCode).toBe(200);
    expect((await app.inject({ url: '/wp-login.php', remoteAddress, headers })).statusCode).toBe(
      404,
    );
    expect((await app.inject({ url: '/catalog', remoteAddress, headers })).statusCode).toBe(403);
    await monitor.refresh();
    await monitor.refresh();
    const summary = await readSecuritySummary(database.db, organizationId, 24);
    expect(summary).toMatchObject({ honeypots: 2, spikes: 1, activeBlocks: 1 });
    const rows = await listSecurityRows(database.db, {
      org: organizationId,
      view: 'paths',
      hours: 24,
      page: 1,
      search: '.env',
      classification: '',
    });
    expect(rows[0]).toMatchObject({ key: '/.env', ip: '198.51.100.92', hits: 1 });
    expect(JSON.stringify(rows)).not.toContain('canary');
  });

  it('commits manual containment and audit together and isolates reads by organization', async () => {
    const actor = {
      org: organizationId,
      userId: crypto.randomUUID(),
      membershipId: crypto.randomUUID(),
      requestId: 'test-traffic-action',
      ip: '198.51.100.4',
    };
    expect(monitor.safeToBlock('198.51.100.0/24', actor.ip)).toBe(false);
    expect(
      await applySecurityAction(database.db, actor, {
        action: 'block',
        value: '203.0.113.5/24',
        seconds: null,
        reason: 'Reviewed test containment',
      }),
    ).toBe(true);
    const rows = await listSecurityRows(database.db, {
      org: organizationId,
      view: 'blocks',
      hours: 24,
      page: 1,
      search: '203.0.113.',
      classification: '',
    });
    expect(rows[0]).toMatchObject({ key: '203.0.113.0/24', expiresAt: null });
    const audit = await listSecurityRows(database.db, {
      org: organizationId,
      view: 'audit',
      hours: 24,
      page: 1,
      search: '',
      classification: '',
    });
    expect(audit[0]).toMatchObject({ key: 'security.center.block', ip: actor.ip });
    expect(
      await listSecurityRows(database.db, {
        org: crypto.randomUUID(),
        view: 'blocks',
        hours: 24,
        page: 1,
        search: '',
        classification: '',
      }),
    ).toEqual([]);
    expect(
      await applySecurityAction(database.db, actor, {
        action: 'revoke',
        value: rows[0]!.blockId!,
        seconds: null,
        reason: 'Completed verification',
      }),
    ).toBe(true);
    const historical = await sql<{ revoked: boolean }>`select revoked_at is not null as revoked
      from platform.security_blocks where id=${rows[0]!.blockId}`.execute(database.db);
    expect(historical.rows[0]?.revoked).toBe(true);
  });

  it('contains distinct missing paths and ignores repeated misses on a broken internal link', async () => {
    const remoteAddress = config.apiTrustedGatewayIp;
    const broken = { 'x-maevelle-client-ip': '203.0.113.80', referer: 'https://shop.example/shop' };
    const scanning = { 'x-maevelle-client-ip': '203.0.113.81' };
    for (let i = 0; i < 12; i++) {
      expect(
        (await app.inject({ url: '/removed?tracking=' + i, headers: broken, remoteAddress }))
          .statusCode,
      ).toBe(404);
      expect(
        (await app.inject({ url: '/unmatched-' + i, headers: scanning, remoteAddress })).statusCode,
      ).toBe(404);
    }
    expect((await app.inject({ url: '/catalog', headers: broken, remoteAddress })).statusCode).toBe(
      200,
    );
    const result = await app.inject({ url: '/catalog', headers: scanning, remoteAddress });
    expect(result.statusCode).toBe(403);
    expect(Number(result.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('removes honeypot fields before business validation and enforces independent account quotas', () => {
    const blank = { maevelleFax: '', email: 'test@example.com' };
    expect(formTrap(blank)).toBe(false);
    expect(blank).toEqual({ email: 'test@example.com' });
    expect(formTrap({ maevelleFax: 'filled by automation' })).toBe(true);
    const account = crypto.randomUUID();
    expect(accountQuota('fixture', 'auth', account, 2, 900)).toBe(0);
    expect(accountQuota('fixture', 'auth', account, 2, 900)).toBe(0);
    expect(accountQuota('fixture', 'auth', account, 2, 900)).toBeGreaterThan(0);
    expect(accountQuota('fixture', 'auth', 'other-account', 2, 900)).toBe(0);
  });

  it('bounds persisted telemetry under 25,000 distinct in-process observations', async () => {
    for (let index = 0; index < 25_000; index++) {
      monitor.observe({ path: '/synthetic-' + index }, 'access_denied');
    }
    await monitor.refresh();
    const summary = await readSecuritySummary(database.db, organizationId, 24);
    expect(summary.dropped).toBeGreaterThan(24_000);
    const stored = await sql<{
      count: number;
    }>`select count(*)::int as count from platform.security_buckets
      where organization_id=${organizationId} and kind='access_denied'`.execute(database.db);
    expect(stored.rows[0]?.count).toBeLessThanOrEqual(240);
  });

  it('prunes anomaly evidence beyond 30 days while preserving recent evidence and staff audit', async () => {
    const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
    const recent = new Date().toISOString();
    const record = {
      kind: 'missing',
      classification: 'general_404',
      ip: '',
      referrer: '',
      country: '',
      asn: '',
      agent: '',
      hits: 1,
    };
    await writeSecurityBuckets(database.db, organizationId, [
      { ...record, bucketAt: old, lastSeen: old, path: '/expired-fixture' },
      { ...record, bucketAt: recent, lastSeen: recent, path: '/recent-fixture' },
    ]);
    await pruneSecurityBuckets(database.db);
    const rows = await sql<{ path: string }>`select path from platform.security_buckets
      where organization_id=${organizationId} and path in ('/expired-fixture','/recent-fixture')`.execute(
      database.db,
    );
    expect(rows.rows).toEqual([{ path: '/recent-fixture' }]);
    const audit = await listSecurityRows(database.db, {
      org: organizationId,
      view: 'audit',
      hours: 24,
      page: 1,
      search: 'Reviewed test containment',
      classification: '',
    });
    expect(audit[0]?.key).toBe('security.center.block');
  });
});
