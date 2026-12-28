import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  loadTrafficControls,
  persistAutomaticBlocks,
  pruneSecurityBuckets,
  writeSecurityBuckets,
  type SecurityBucket,
} from '@maevelle/database/platform';
import {
  canonicalIp,
  classifyMissing,
  constantTimeEqual,
  hmacSha256,
  isTrap,
  parseNetwork,
  protectedNetwork,
  securityPath,
  TokenBuckets,
} from '@maevelle/security';
import { rateLimitClientIp } from '../rate-limit-client.js';
import { dispatchTrafficAlert, TrafficAlerts } from './traffic-alerts.js';
import { requestBodyRecord } from './traffic-policy.js';

const minute = 60_000;
const maxBucketsPerMinute = 120;
const maxBucketsPerHour = 1500;
const monitors = new WeakMap<FastifyInstance, TrafficMonitor>();
type TrafficMonitorConfig = Pick<
  RuntimeConfig,
  'storefrontBaseUrl' | 'storefrontOrganizationCode' | 'apiTrustedGatewayIp' | 'betterAuthSecret'
>;

export function trafficMonitor(app: FastifyInstance) {
  return monitors.get(app);
}

interface Observation {
  ip?: string;
  country?: string;
  asn?: string;
  agent?: string;
  path: string;
  referrer?: unknown;
}

function agentFamily(value: unknown) {
  if (typeof value !== 'string') return '';
  return (
    value
      .slice(0, 240)
      .match(/bot|crawler|curl|wget|Firefox|Edg|Chrome|Safari|Postman/iu)?.[0]
      .toLowerCase() ?? 'other'
  );
}

export class TrafficMonitor {
  private readonly pending = new Map<string, SecurityBucket>();
  private readonly autoBlocks = new Map<
    string,
    {
      expiresAt: string;
      source: 'auto_honeypot' | 'auto_404_spike';
      persisted?: boolean;
    }
  >();
  private readonly probes = new Map<string, Map<string, number>>();
  private readonly alerts = new TrafficAlerts();
  private readonly staffSources = new Map<string, { ips: Set<string>; countries: Set<string> }>();
  private readonly relayQuota = new TokenBuckets(200);
  private readonly protectedIps: string[];
  private readonly storefrontOrigin: string;
  private controls?: Awaited<ReturnType<typeof loadTrafficControls>>;
  private blocks: { id: string; network: ReturnType<typeof parseNetwork>; expires: number }[] = [];
  private flushing: Promise<void> | undefined;
  private acceptingMinute = -1;
  private accepted = 0;
  private acceptingHour = -1;
  private hourlyAccepted = 0;
  private dropped = 0;
  private lastPruned = 0;

  constructor(
    private readonly app: FastifyInstance,
    private readonly database: DatabaseClient,
    private readonly config: TrafficMonitorConfig,
  ) {
    this.storefrontOrigin = new URL(this.config.storefrontBaseUrl).origin;
    this.protectedIps = (process.env.SECURITY_PROTECTED_IPS ?? '')
      .split(',')
      .map((value) => canonicalIp(value.trim()))
      .filter((ip): ip is string => Boolean(ip));
  }

  get organizationId() {
    return this.controls?.id;
  }
  get lockdown() {
    return Date.parse(this.controls?.lockdownUntil ?? '') > Date.now();
  }

  context(request: FastifyRequest): Observation {
    const trusted = Boolean(
      this.config.apiTrustedGatewayIp &&
      canonicalIp(request.ip) === canonicalIp(this.config.apiTrustedGatewayIp),
    );
    const country = trusted && request.headers['x-maevelle-country'];
    const asn = trusted && request.headers['x-maevelle-asn'];
    const ip = rateLimitClientIp(request, this.config.apiTrustedGatewayIp);
    return {
      ...(ip ? { ip } : {}),
      ...(typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? { country } : {}),
      ...(typeof asn === 'string' && /^\d{1,10}$/.test(asn) ? { asn } : {}),
      agent: agentFamily(request.headers['user-agent']),
      path: request.url,
      referrer: request.headers.referer,
    };
  }

  safeToBlock(value: string, currentIp?: string) {
    return !protectedNetwork(parseNetwork(value), [
      ...this.protectedIps,
      ...(currentIp ? [currentIp] : []),
    ]);
  }

  removePendingBlock(action: string, value: string) {
    if (action !== 'block') return;
    const network = parseNetwork(value);
    if (network) {
      for (const ip of this.autoBlocks.keys()) if (network.includes(ip)) this.autoBlocks.delete(ip);
    }
  }

  blocked(ip?: string) {
    if (!ip) return;
    const now = Date.now();
    const block = this.blocks.find((item) => item.expires > now && item.network?.includes(ip));
    if (block)
      return {
        id: block.id,
        seconds: Number.isFinite(block.expires)
          ? Math.ceil((block.expires - now) / 1000)
          : undefined,
      };
    const automatic = this.autoBlocks.get(ip);
    const ends = Date.parse(automatic?.expiresAt ?? '');
    if (ends > now) return { id: 'automatic_pending', seconds: Math.ceil((ends - now) / 1000) };
  }

  storefrontBlocks() {
    return this.blocks
      .filter(({ network, expires }) => network && expires > Date.now())
      .map(({ network, expires }) => ({
        address: network!.address,
        bits: network!.bits,
        expiresAt: Number.isFinite(expires) ? new Date(expires).toISOString() : null,
      }));
  }

  observe(
    observation: Observation,
    kind: string,
    input: { classification?: string; referrer?: string; path?: string } = {},
  ) {
    const now = Date.now();
    const bucket = Math.floor(now / minute);
    if (this.acceptingMinute !== bucket) {
      this.acceptingMinute = bucket;
      this.accepted = 0;
    }
    const hour = Math.floor(bucket / 60);
    if (hour !== this.acceptingHour) {
      this.acceptingHour = hour;
      this.hourlyAccepted = 0;
    }
    const path = input.path ?? securityPath(observation.path);
    const row = {
      bucketAt: new Date(bucket * minute).toISOString(),
      kind,
      path,
      classification: input.classification ?? '',
      ip: observation.ip ?? '',
      country: observation.country ?? '',
      asn: observation.asn ?? '',
      agent: observation.agent ?? '',
      referrer: input.referrer ?? '',
      hits: 1,
      lastSeen: new Date(now).toISOString(),
    };
    const key = JSON.stringify([
      row.bucketAt,
      row.kind,
      row.path,
      row.classification,
      row.ip,
      row.country,
      row.asn,
      row.agent,
      row.referrer,
    ]);
    const existing = this.pending.get(key);
    if (existing) {
      existing.hits++;
      existing.lastSeen = row.lastSeen;
      return;
    }
    const critical = kind.startsWith('alert_') || kind === 'probe_spike';
    if (
      this.pending.size >= 500 ||
      (this.accepted >= maxBucketsPerMinute && !critical) ||
      this.hourlyAccepted >= maxBucketsPerHour + (critical ? 100 : 0)
    ) {
      this.dropped++;
      return;
    }
    this.accepted++;
    this.hourlyAccepted++;
    this.pending.set(key, row);
  }

  missing(observation: Observation) {
    const classification = classifyMissing(
      observation.path,
      observation.referrer,
      this.storefrontOrigin,
    );
    const trap = classification.classification === 'honeypot_trip';
    this.observe(observation, trap ? 'honeypot_trip' : 'missing', classification);
    if (trap) this.signal(observation, 'probe_burst', 8);
    const ip = observation.ip;
    if (!ip || !this.safeToBlock(ip) || this.blocked(ip)) return;
    const now = Date.now();
    if (!this.probes.has(ip) && this.probes.size >= 2500) return;
    if (classification.classification === 'broken_link') return;
    const paths = this.probes.get(ip) ?? new Map<string, number>();
    for (const [path, seen] of paths) if (now - seen >= minute) paths.delete(path);
    paths.set(securityPath(observation.path), now);
    this.probes.set(ip, paths);
    const suspicious = trap && paths.size >= 2;
    if (!suspicious && paths.size < (this.controls?.probeThreshold ?? 12)) return;
    if (this.autoBlocks.size >= 250 || this.blocks.length >= 1900) return;
    this.probes.delete(ip);
    this.autoBlocks.set(ip, {
      expiresAt: new Date(now + (this.controls?.probeBlockSeconds ?? 900) * 1000).toISOString(),
      source: suspicious ? 'auto_honeypot' : 'auto_404_spike',
    });
    this.observe(observation, 'probe_spike', classification);
    this.signal(observation, 'probe_containment', 1);
  }

  signal(observation: Observation, event: string, threshold: number, account?: string) {
    if (!this.alerts.shouldNotify(event, threshold, account)) return;
    this.observe({ path: observation.path }, 'alert_' + event);
    this.app.log.warn({ event, component: 'traffic-security' }, 'Security alert triggered');
    dispatchTrafficAlert(event, this.app.log);
  }

  authFailure(request: FastifyRequest) {
    const observation = this.context(request);
    this.observe(observation, 'auth_failure');
    const email = requestBodyRecord(request)?.email;
    if (typeof email === 'string' && email.length <= 254) {
      this.signal(
        observation,
        'credential_stuffing',
        25,
        hmacSha256(this.config.betterAuthSecret, email.trim().toLowerCase()),
      );
    }
    if (request.url.startsWith('/auth/')) this.signal(observation, 'staff_auth_failure', 8);
  }

  acceptRelay(request: FastifyRequest) {
    const secret = process.env.SECURITY_INGRESS_TOKEN;
    const token = request.headers.authorization;
    return Boolean(
      secret &&
      secret.length >= 32 &&
      typeof token === 'string' &&
      constantTimeEqual(token, 'Bearer ' + secret) &&
      !this.relayQuota.consume(request.ip + ':' + request.routeOptions.url, 300, 60),
    );
  }

  staffSignIn(request: FastifyRequest, userId: string) {
    const observed = this.context(request);
    if (!observed.ip) return;
    const previous = this.staffSources.get(userId);
    const sources = previous ?? { ips: new Set<string>(), countries: new Set<string>() };
    if (
      previous &&
      (!previous.ips.has(observed.ip) ||
        (observed.country && !previous.countries.has(observed.country)))
    ) {
      this.observe(observed, 'staff_new_source');
      this.signal(observed, 'staff_new_source', 1);
    }
    if (sources.ips.size >= 16) sources.ips.delete(sources.ips.values().next().value!);
    sources.ips.add(observed.ip);
    if (observed.country) sources.countries.add(observed.country);
    if (!previous && this.staffSources.size >= 1000)
      this.staffSources.delete(this.staffSources.keys().next().value!);
    this.staffSources.set(userId, sources);
  }

  refresh() {
    return (this.flushing ??= this.flush().finally(() => {
      this.flushing = undefined;
    }));
  }

  private async flush() {
    const now = Date.now();
    try {
      const controls = await loadTrafficControls(
        this.database.db,
        this.config.storefrontOrganizationCode,
      );
      this.controls = controls;
      this.blocks =
        controls?.blocks.map((block) => ({
          id: block.id,
          network: parseNetwork(block.network),
          expires: block.expiresAt ? Date.parse(block.expiresAt) : Infinity,
        })) ?? [];
      for (const [ip, paths] of this.probes) {
        for (const [path, seen] of paths) if (now - seen >= minute) paths.delete(path);
        if (!paths.size) this.probes.delete(ip);
      }
      const toPersist: {
        ip: string;
        expiresAt: string;
        source: 'auto_honeypot' | 'auto_404_spike';
      }[] = [];
      for (const [ip, block] of this.autoBlocks) {
        if (Date.parse(block.expiresAt) <= now || block.persisted) this.autoBlocks.delete(ip);
        else if (toPersist.length < 25) toPersist.push({ ip, ...block });
      }
      if (!controls) return;
      await persistAutomaticBlocks(this.database.db, controls.id, toPersist);
      for (const block of toPersist) {
        const cached = this.autoBlocks.get(block.ip);
        if (cached) cached.persisted = true;
      }
      const batch = [...this.pending.entries()].slice(0, 200);
      // Remove before the write to avoid replay on a lost commit acknowledgement.
      for (const [key] of batch) this.pending.delete(key);
      const rows = batch.map(([, row]) => row);
      const dropped = Math.min(this.dropped, 1_000_000_000);
      if (dropped) {
        rows.push({
          bucketAt: new Date(Math.floor(now / minute) * minute).toISOString(),
          lastSeen: new Date(now).toISOString(),
          kind: 'collection_dropped',
          path: '/',
          classification: '',
          ip: '',
          country: '',
          asn: '',
          agent: '',
          referrer: '',
          hits: dropped,
        });
      }
      this.dropped = 0;
      try {
        await writeSecurityBuckets(this.database.db, controls.id, rows);
        if (dropped)
          this.app.log.warn(
            { dropped, component: 'traffic-security' },
            'Security telemetry exceeded its collection budget',
          );
      } catch {
        this.dropped = Math.min(
          1_000_000_000,
          this.dropped + rows.reduce((total, row) => total + row.hits, 0),
        );
        throw new Error('Security telemetry batch was not acknowledged');
      }
      if (now - this.lastPruned >= minute) {
        await pruneSecurityBuckets(this.database.db);
        this.lastPruned = now;
      }
    } catch {
      this.app.log.warn(
        { component: 'traffic-security' },
        'Security store unavailable; using in-memory controls',
      );
    }
  }
}

export function registerTrafficMonitor(
  app: FastifyInstance,
  database: DatabaseClient,
  config: TrafficMonitorConfig,
) {
  const monitor = new TrafficMonitor(app, database, config);
  monitors.set(app, monitor);
  let timer: NodeJS.Timeout | undefined;
  app.addHook('onListen', async () => {
    void monitor.refresh();
    timer = setInterval(() => {
      void monitor.refresh();
    }, 5000).unref();
  });
  app.addHook('onClose', async () => {
    if (timer) {
      clearInterval(timer);
      await monitor.refresh();
    }
  });
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?', 1)[0] ?? '';
    if (path === '/health' || path.startsWith('/health/') || path.startsWith('/internal/security/'))
      return;
    const ip = rateLimitClientIp(request, config.apiTrustedGatewayIp);
    const block = monitor.blocked(ip);
    if (block) {
      monitor.observe(monitor.context(request), 'blocked', { path: block.id });
      if (block.seconds) reply.header('retry-after', String(block.seconds));
      return reply
        .code(403)
        .header('cache-control', 'no-store')
        .send({
          error: { code: 'ACCESS_RESTRICTED', message: 'This request is temporarily restricted.' },
        });
    }
    if (isTrap(path))
      return reply
        .code(404)
        .header('cache-control', 'no-store')
        .send({
          error: { code: 'NOT_FOUND', message: 'Resource not found.' },
        });
  });
  app.addHook('onResponse', async (request, reply) => {
    const status = reply.statusCode;
    if (status < 400 || request.url.startsWith('/internal/security/')) return;
    const context = monitor.context(request);
    const selectedRoute = request.routeOptions.url;
    if (status === 404 && (!selectedRoute || isTrap(request.url))) monitor.missing(context);
    if (
      status === 401 &&
      request.method === 'POST' &&
      /^\/(?:auth|shopper-auth)\//u.test(request.url)
    )
      monitor.authFailure(request);
    else if (status === 401 || (status === 403 && !monitor.blocked(context.ip)))
      monitor.observe(context, 'access_denied');
    if (status === 429) monitor.observe(context, 'rate_limited');
    if (status === 429 || status === 403) monitor.signal(context, 'rejection_burst', 100);
    if (status >= 500 && /^\/storefront\/v1\/(?:checkout|checkouts|orders)\//u.test(request.url)) {
      monitor.observe(context, 'checkout_failure');
      monitor.signal(context, 'checkout_failure', 15);
    }
  });
  return monitor;
}
