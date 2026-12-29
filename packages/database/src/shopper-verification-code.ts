import { randomInt } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { constantTimeEqual, hmacSha256 } from '@maevelle/security';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';

export const SHOPPER_OTP_LENGTH = 6;
export const SHOPPER_OTP_MAX_ATTEMPTS = 5;
export const SHOPPER_OTP_TTL_MINUTES = 14;

export function normalizeVerificationCode(raw: string): string {
  const bengali = '০১২৩৪৫৬৭৮৯';
  return raw
    .replace(/[০-৯]/g, (digit) => String(bengali.indexOf(digit)))
    .replace(/\D/g, '')
    .slice(0, SHOPPER_OTP_LENGTH);
}

export function generateVerificationCode(): string {
  return String(randomInt(100_000, 1_000_000));
}

export function hashShopperVerificationCode(
  secret: string,
  userId: string,
  code: string,
  purpose: 'SIGNUP_VERIFY' = 'SIGNUP_VERIFY',
): string {
  return hmacSha256(secret, `shopper-otp:v1:${userId}:${purpose}:${code}`);
}

export async function issueShopperVerificationCode(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    userId: string;
    secret: string;
    purpose?: 'SIGNUP_VERIFY';
    ttlMinutes?: number;
  },
): Promise<{ code: string; expiresAt: Date }> {
  const purpose = input.purpose ?? 'SIGNUP_VERIFY';
  const ttlMinutes = input.ttlMinutes ?? SHOPPER_OTP_TTL_MINUTES;
  const code = generateVerificationCode();
  const codeHash = hashShopperVerificationCode(input.secret, input.userId, code, purpose);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

  await db.transaction().execute(async (tx) => {
    await sql`
      update iam.shopper_email_verification_codes
      set invalidated_at = clock_timestamp()
      where organization_id = ${input.organizationId}::uuid
        and user_id = ${input.userId}::uuid
        and purpose = ${purpose}
        and consumed_at is null
        and invalidated_at is null
    `.execute(tx);
    await sql`
      insert into iam.shopper_email_verification_codes
        (organization_id, user_id, purpose, code_hash, expires_at)
      values
        (${input.organizationId}::uuid, ${input.userId}::uuid, ${purpose}, ${codeHash}, ${expiresAt})
    `.execute(tx);
  });

  return { code, expiresAt };
}

export type VerifyShopperCodeResult =
  | {
      readonly status: 'VERIFIED';
      readonly userId: string;
      readonly verifySeconds: number;
    }
  | { readonly status: 'ALREADY_VERIFIED'; readonly userId: string }
  | { readonly status: 'INVALID_CODE'; readonly attemptsRemaining: number }
  | { readonly status: 'LOCKED' }
  | { readonly status: 'EXPIRED_OR_MISSING' };

export async function verifyShopperEmailCode(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    email: string;
    code: string;
    secret: string;
  },
): Promise<VerifyShopperCodeResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const normalizedCode = normalizeVerificationCode(input.code);
  if (normalizedCode.length !== SHOPPER_OTP_LENGTH) {
    return { status: 'EXPIRED_OR_MISSING' };
  }

  return db.transaction().execute(async (tx) => {
    const user = (
      await sql<{
        id: string;
        email_verified: boolean;
        status: string;
        created_at: Date;
      }>`
        select id::text, email_verified, status, created_at
        from iam.users
        where auth_realm = 'SHOPPER'
          and shopper_organization_id = ${input.organizationId}::uuid
          and email_normalized = ${normalizedEmail}
        for update
      `.execute(tx)
    ).rows[0];

    if (!user || user.status !== 'ACTIVE') {
      return { status: 'EXPIRED_OR_MISSING' };
    }
    if (user.email_verified) {
      return { status: 'ALREADY_VERIFIED', userId: user.id };
    }

    const row = (
      await sql<{
        id: string;
        code_hash: string;
        attempts: number;
        expires_at: Date;
      }>`
        select id::text, code_hash, attempts, expires_at
        from iam.shopper_email_verification_codes
        where organization_id = ${input.organizationId}::uuid
          and user_id = ${user.id}::uuid
          and purpose = 'SIGNUP_VERIFY'
          and consumed_at is null
          and invalidated_at is null
        order by created_at desc, id desc
        limit 1
        for update
      `.execute(tx)
    ).rows[0];

    if (!row || row.expires_at.getTime() <= Date.now()) {
      if (row) {
        await sql`
          update iam.shopper_email_verification_codes
          set invalidated_at = clock_timestamp()
          where id = ${row.id}::uuid
        `.execute(tx);
      }
      return { status: 'EXPIRED_OR_MISSING' };
    }

    if (row.attempts >= SHOPPER_OTP_MAX_ATTEMPTS) {
      await sql`
        update iam.shopper_email_verification_codes
        set invalidated_at = clock_timestamp()
        where id = ${row.id}::uuid
      `.execute(tx);
      return { status: 'LOCKED' };
    }

    const expectedHash = hashShopperVerificationCode(input.secret, user.id, normalizedCode);
    if (!constantTimeEqual(row.code_hash, expectedHash)) {
      const nextAttempts = row.attempts + 1;
      const locked = nextAttempts >= SHOPPER_OTP_MAX_ATTEMPTS;
      await sql`
        update iam.shopper_email_verification_codes
        set attempts = ${nextAttempts},
            invalidated_at = case when ${locked} then clock_timestamp() else null end
        where id = ${row.id}::uuid
      `.execute(tx);
      return locked
        ? { status: 'LOCKED' }
        : { status: 'INVALID_CODE', attemptsRemaining: SHOPPER_OTP_MAX_ATTEMPTS - nextAttempts };
    }

    await sql`
      update iam.shopper_email_verification_codes
      set consumed_at = clock_timestamp()
      where id = ${row.id}::uuid
    `.execute(tx);
    await sql`
      update iam.shopper_email_verification_codes
      set invalidated_at = clock_timestamp()
      where organization_id = ${input.organizationId}::uuid
        and user_id = ${user.id}::uuid
        and purpose = 'SIGNUP_VERIFY'
        and consumed_at is null
        and invalidated_at is null
    `.execute(tx);
    await sql`
      update iam.users
      set email_verified = true,
          shopper_verified_at = coalesce(shopper_verified_at, clock_timestamp()),
          version = version + 1,
          updated_at = now()
      where id = ${user.id}::uuid
    `.execute(tx);
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: user.id,
      action: 'shopper.account.email_verified',
      targetType: 'shopper.account',
      targetId: user.id,
      metadata: { source: 'SHOPPER', method: 'OTP_CODE' },
    });

    const verifySeconds = Math.max(
      0,
      Math.min(86_400, Math.round((Date.now() - user.created_at.getTime()) / 1000)),
    );
    return { status: 'VERIFIED', userId: user.id, verifySeconds };
  });
}

export async function purgeExpiredShopperVerificationCodes(
  db: Kysely<DatabaseSchema>,
): Promise<void> {
  await sql`
    delete from iam.shopper_email_verification_codes
    where expires_at < now() - interval '1 day'
  `.execute(db);
}
