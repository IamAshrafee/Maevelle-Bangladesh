import { sql, type Kysely } from 'kysely';
import { hmacSha256 } from '@maevelle/security';
import type {
  ShopperAuthFunnelDailyPoint,
  ShopperAuthFunnelSummary,
} from '@maevelle/contracts';
import type { DatabaseSchema } from './index.js';

export type ShopperFunnelEventKind =
  | 'SIGNUP_CREATED'
  | 'VERIFICATION_SENT'
  | 'VERIFICATION_RESENT'
  | 'VERIFIED_OTP'
  | 'VERIFIED_LINK'
  | 'FIRST_SIGN_IN'
  | 'RATE_LIMITED_429'
  | 'POST_CHECKOUT_SIGNUP';

const DHAKA_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function dhakaToday(now = new Date()): string {
  return DHAKA_DATE_FORMAT.format(now);
}

/**
 * Privacy-safe aggregate counter for shopper auth funnel health.
 * Stores zero PII (no emails, IPs, user IDs, or device data).
 */
export async function recordShopperFunnelEvent(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  eventKind: ShopperFunnelEventKind,
  options?: { readonly verifySeconds?: number },
): Promise<void> {
  const bucketDate = dhakaToday();
  const hasVerifyTime =
    typeof options?.verifySeconds === 'number' &&
    Number.isFinite(options.verifySeconds) &&
    options.verifySeconds >= 0;
  const verifySeconds = hasVerifyTime ? Math.min(86_400, Math.round(options!.verifySeconds!)) : 0;
  const verifySamples = hasVerifyTime ? 1 : 0;

  await sql`
    insert into analytics.shopper_auth_funnel_daily
      (organization_id, bucket_date, event_kind, count, total_verify_seconds, verify_samples)
    values
      (${organizationId}::uuid, ${bucketDate}::date, ${eventKind}, 1, ${verifySeconds}, ${verifySamples})
    on conflict (organization_id, bucket_date, event_kind) do update set
      count = analytics.shopper_auth_funnel_daily.count + 1,
      total_verify_seconds = analytics.shopper_auth_funnel_daily.total_verify_seconds + ${verifySeconds},
      verify_samples = analytics.shopper_auth_funnel_daily.verify_samples + ${verifySamples}
  `.execute(db);
}

export async function getShopperAuthFunnelSummary(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  days: 7 | 30 | 90 = 30,
): Promise<ShopperAuthFunnelSummary> {
  const rows = (
    await sql<{
      bucket_date: string;
      event_kind: ShopperFunnelEventKind;
      count: number;
      total_verify_seconds: string;
      verify_samples: number;
    }>`
      select bucket_date::text, event_kind, count, total_verify_seconds::text, verify_samples
      from analytics.shopper_auth_funnel_daily
      where organization_id = ${organizationId}::uuid
        and bucket_date >= (timezone('Asia/Dhaka', now())::date - (${days - 1} * interval '1 day'))::date
      order by bucket_date asc
    `.execute(db)
  ).rows;

  const totals = new Map<ShopperFunnelEventKind, number>();
  let totalVerifySeconds = 0;
  let verifySamples = 0;
  const dailyMap = new Map<
    string,
    { signups: number; verified: number; firstSignIns: number; rateLimited: number }
  >();

  for (const row of rows) {
    totals.set(row.event_kind, (totals.get(row.event_kind) ?? 0) + Number(row.count));
    totalVerifySeconds += Number(row.total_verify_seconds);
    verifySamples += Number(row.verify_samples);
    const point = dailyMap.get(row.bucket_date) ?? {
      signups: 0,
      verified: 0,
      firstSignIns: 0,
      rateLimited: 0,
    };
    if (row.event_kind === 'SIGNUP_CREATED') point.signups += Number(row.count);
    else if (row.event_kind === 'VERIFIED_OTP' || row.event_kind === 'VERIFIED_LINK') {
      point.verified += Number(row.count);
    } else if (row.event_kind === 'FIRST_SIGN_IN') {
      point.firstSignIns += Number(row.count);
    } else if (row.event_kind === 'RATE_LIMITED_429') {
      point.rateLimited += Number(row.count);
    }
    dailyMap.set(row.bucket_date, point);
  }

  const signupsCreated = totals.get('SIGNUP_CREATED') ?? 0;
  const postCheckoutSignups = totals.get('POST_CHECKOUT_SIGNUP') ?? 0;
  const verificationSent = totals.get('VERIFICATION_SENT') ?? 0;
  const verificationResent = totals.get('VERIFICATION_RESENT') ?? 0;
  const verifiedByOtp = totals.get('VERIFIED_OTP') ?? 0;
  const verifiedByLink = totals.get('VERIFIED_LINK') ?? 0;
  const verifiedTotal = verifiedByOtp + verifiedByLink;
  const firstSignIns = totals.get('FIRST_SIGN_IN') ?? 0;
  const rateLimitedCount = totals.get('RATE_LIMITED_429') ?? 0;

  const daily: ShopperAuthFunnelDailyPoint[] = [...dailyMap.entries()].map(([date, point]) => ({
    date,
    ...point,
  }));

  return {
    days,
    signupsCreated,
    postCheckoutSignups,
    verificationSent,
    verificationResent,
    verifiedByOtp,
    verifiedByLink,
    verifiedTotal,
    firstSignIns,
    rateLimitedCount,
    verificationRatePercent:
      signupsCreated > 0 ? Math.min(100, Math.round((verifiedTotal / signupsCreated) * 100)) : 0,
    avgVerifySeconds: verifySamples > 0 ? Math.round(totalVerifySeconds / verifySamples) : null,
    daily,
  };
}

/**
 * Coarse privacy-preserving device fingerprint (no raw IP or User-Agent stored).
 * Returns whether this sign-in is from a new device (and NOT the shopper's very first sign-in).
 */
export async function recordShopperKnownDevice(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    userId: string;
    secret: string;
    browser: string;
    os: string;
    deviceLabel: string;
    ipPrefix?: string | undefined;
  },
): Promise<{ readonly isFirstSignIn: boolean; readonly isNewDevice: boolean }> {
  const fingerprint = `${input.organizationId}:${input.userId}:${input.browser}:${input.os}:${input.ipPrefix ?? ''}`;
  const deviceHash = hmacSha256(input.secret, `shopper-device:v1:${fingerprint}`);

  return db.transaction().execute(async (tx) => {
    const existingCountRow = (
      await sql<{ total: string }>`
        select count(*)::text as total
        from iam.shopper_known_devices
        where organization_id = ${input.organizationId}::uuid
          and user_id = ${input.userId}::uuid
      `.execute(tx)
    ).rows[0];
    const priorCount = Number(existingCountRow?.total ?? 0);

    const existing = (
      await sql<{ id: string }>`
        select id::text
        from iam.shopper_known_devices
        where organization_id = ${input.organizationId}::uuid
          and user_id = ${input.userId}::uuid
          and device_hash = ${deviceHash}
      `.execute(tx)
    ).rows[0];

    if (existing) {
      await sql`
        update iam.shopper_known_devices
        set last_seen_at = clock_timestamp(), device_label = ${input.deviceLabel.slice(0, 120)}
        where id = ${existing.id}::uuid
      `.execute(tx);
      return { isFirstSignIn: false, isNewDevice: false };
    }

    await sql`
      insert into iam.shopper_known_devices
        (organization_id, user_id, device_hash, device_label)
      values
        (${input.organizationId}::uuid, ${input.userId}::uuid, ${deviceHash}, ${input.deviceLabel.slice(0, 120)})
      on conflict (organization_id, user_id, device_hash) do update set
        last_seen_at = clock_timestamp()
    `.execute(tx);

    return {
      isFirstSignIn: priorCount === 0,
      isNewDevice: priorCount > 0,
    };
  });
}
