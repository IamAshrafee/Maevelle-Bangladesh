import { sql, type DatabaseClient } from '@maevelle/database';
import {
  auditShopperSecurity,
  shopperSecurityTransaction,
  type ShopperSecurityOwner,
} from '@maevelle/database/shopper';
import { revokeShopperStorageValue } from '@maevelle/database/shopper-session-fence';
import { getAuthStorageValues, setAuthStorageValue } from '@maevelle/database/platform';
import { decryptSecret, encryptSecret, hmacSha256 } from '@maevelle/security';
import type { ShopperActiveSession } from '@maevelle/contracts';
import { CheckoutError } from '@maevelle/database/checkout';
import { createAuthSecondaryStorage, type AuthStorageOptions } from './secondary-storage.js';

type Session = {
  id: string;
  userId: string;
  shopperSessionVersion: number;
  expiresAt: string;
  updatedAt?: string;
  userAgent?: string | null;
};
type SessionPayload = { session?: Session };
type Index = { token: string; expiresAt: number }[];

export function shopperDeviceLabel(agent: string | null | undefined) {
  if (!agent) return 'Unknown browser';
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Firefox\//.test(agent)
      ? 'Firefox'
      : /Chrome\//.test(agent)
        ? 'Chrome'
        : /Safari\//.test(agent)
          ? 'Safari'
          : 'Browser';
  const device = /Android/.test(agent)
    ? 'Android'
    : /iPhone/.test(agent)
      ? 'iPhone'
      : /iPad/.test(agent)
        ? 'iPad'
        : /Windows/.test(agent)
          ? 'Windows'
          : /Macintosh/.test(agent)
            ? 'Mac'
            : /Linux/.test(agent)
              ? 'Linux'
              : '';
  return device ? browser + ' on ' + device : browser;
}

function parse<T>(value: unknown): T | undefined {
  if (typeof value !== 'string') return;
  try {
    return JSON.parse(value) as T;
  } catch {
    return;
  }
}

export async function readShopperSessions(
  options: AuthStorageOptions,
  owner: { userId: string; sessionVersion?: number },
) {
  const storage = createAuthSecondaryStorage(options);
  const index = parse<Index>(await storage.get('active-sessions-' + owner.userId)) ?? [];
  const now = Date.now();
  const candidates = index.filter(({ expiresAt }) => expiresAt > now);
  if (!candidates.length) return [];

  const hashByToken = new Map(
    candidates.map(({ token }) => [token, hmacSha256(options.hmacSecret, token)]),
  );
  const encryptedByHash = await getAuthStorageValues(options.database.db, [
    ...hashByToken.values(),
  ]);
  const key = { id: 'v1', value: options.encryptionKey };

  const active: { session: Session; keyHash: string }[] = [];
  for (const { token } of candidates) {
    const keyHash = hashByToken.get(token)!;
    const encrypted = encryptedByHash.get(keyHash);
    if (!encrypted) continue;
    let raw: string;
    try {
      raw = decryptSecret(encrypted.toString('utf8'), key);
    } catch {
      continue;
    }
    const session = parse<SessionPayload>(raw)?.session;
    if (
      !session?.id ||
      session.userId !== owner.userId ||
      session.shopperSessionVersion !== owner.sessionVersion ||
      !(Date.parse(session.expiresAt) > now)
    )
      continue;
    active.push({ session, keyHash });
  }
  return active;
}

export function listShopperSecuritySessions(
  options: AuthStorageOptions,
  owner: ShopperSecurityOwner,
) {
  return shopperSecurityTransaction(
    options.database.db,
    owner,
    false,
    async (tx): Promise<ShopperActiveSession[]> => {
      const known = await readShopperSessions(
        { ...options, database: { ...options.database, db: tx } },
        owner,
      );
      return known
        .map(({ session, keyHash }) => ({
          id: session.id,
          label: shopperDeviceLabel(session.userAgent),
          current: keyHash === owner.sessionKeyHash,
          lastActiveAt: session.updatedAt ?? null,
          expiresAt: session.expiresAt,
        }))
        .sort(
          (a, b) =>
            Number(b.current) - Number(a.current) ||
            (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? '') ||
            a.id.localeCompare(b.id),
        );
    },
  );
}

export function revokeShopperSecuritySession(
  options: AuthStorageOptions,
  owner: ShopperSecurityOwner,
  id: string,
) {
  return shopperSecurityTransaction(options.database.db, owner, false, async (tx) => {
    const known = await readShopperSessions(
      { ...options, database: { ...options.database, db: tx } },
      owner,
    );
    const target = known.find(({ session }) => session.id === id);
    if (!target || target.keyHash === owner.sessionKeyHash)
      throw new CheckoutError('NOT_FOUND', 'This other session is no longer active.');
    await revokeShopperStorageValue(tx, target.keyHash);
    await auditShopperSecurity(tx, owner, 'session_revoked');
  });
}

export function revokeOtherShopperSecuritySessions(
  database: DatabaseClient,
  options: AuthStorageOptions,
  owner: ShopperSecurityOwner,
) {
  return shopperSecurityTransaction(
    database.db,
    owner,
    true,
    async (tx) => {
      const stored = (
        await sql<{ encrypted_value: Buffer; expires_at: Date }>`
      select encrypted_value,expires_at from iam.auth_kv_store where key_hash=${owner.sessionKeyHash}`.execute(
          tx,
        )
      ).rows[0]!;
      const key = { id: 'v1', value: options.encryptionKey };
      const payload = parse<SessionPayload>(
        decryptSecret(stored.encrypted_value.toString('utf8'), key),
      );
      if (
        !payload?.session ||
        payload.session.userId !== owner.userId ||
        payload.session.shopperSessionVersion !== owner.sessionVersion
      )
        throw new CheckoutError('SESSION_EXPIRED', 'Sign in again to manage your sessions.');
      const next = (
        await sql<{ shopper_session_version: number }>`
      update iam.users set shopper_session_version=shopper_session_version+1,version=version+1,updated_at=now()
      where id=${owner.userId} returning shopper_session_version`.execute(tx)
      ).rows[0]!;
      const refreshed = {
        ...payload,
        session: { ...payload.session, shopperSessionVersion: next.shopper_session_version },
      };
      await setAuthStorageValue(
        tx,
        owner.sessionKeyHash,
        Buffer.from(encryptSecret(JSON.stringify(refreshed), key), 'utf8'),
        stored.expires_at,
      );
      await auditShopperSecurity(tx, owner, 'other_sessions_revoked');
    },
    true,
  );
}
