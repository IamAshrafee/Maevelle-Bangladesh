import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';

type Db = Kysely<DatabaseSchema>;

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

/**
 * Atomic PostgreSQL fixed-window rate limiter safe across multiple API instances.
 * Expired windows reset atomically inside the same upsert.
 */
export async function consumeRateLimit(
  db: Db,
  input: {
    readonly key: string;
    readonly maximum: number;
    readonly windowMs: number;
  },
): Promise<RateLimitResult> {
  const windowSeconds = Math.max(1, Math.ceil(input.windowMs / 1000));
  const result = await sql<{ request_count: number; window_ends_at: Date }>`
    insert into platform.rate_limit_buckets (bucket_key, window_ends_at, request_count, updated_at)
    values (${input.key}, now() + make_interval(secs => ${windowSeconds}), 1, now())
    on conflict (bucket_key) do update set
      request_count = case
        when platform.rate_limit_buckets.window_ends_at <= now() then 1
        else platform.rate_limit_buckets.request_count + 1
      end,
      window_ends_at = case
        when platform.rate_limit_buckets.window_ends_at <= now()
          then now() + make_interval(secs => ${windowSeconds})
        else platform.rate_limit_buckets.window_ends_at
      end,
      updated_at = now()
    returning request_count, window_ends_at
  `.execute(db);

  const row = result.rows[0]!;
  const allowed = row.request_count <= input.maximum;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((row.window_ends_at.getTime() - Date.now()) / 1000),
  );
  return {
    allowed,
    remaining: Math.max(0, input.maximum - row.request_count),
    retryAfterSeconds,
  };
}

/** Bounded cleanup for expired rate-limit buckets. */
export async function purgeExpiredRateLimitBuckets(db: Db, limit = 500): Promise<number> {
  const result = await sql`
    with stale as (
      select bucket_key from platform.rate_limit_buckets
      where window_ends_at <= now()
      limit ${Math.min(Math.max(limit, 1), 2000)}
    )
    delete from platform.rate_limit_buckets b
    using stale where b.bucket_key = stale.bucket_key
  `.execute(db);
  return Number(result.numAffectedRows ?? 0);
}
