import type { FastifyRequest } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import { sql } from '@maevelle/database';
import type { ShopperPrincipal } from '@maevelle/database/shopper';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import { hashToken } from '@maevelle/security';
import type { AccountCartAuthority } from '@maevelle/database/cart';
import { hasShopperSessionCookie, shopperPartition } from '../auth/shopper-partition.js';
import type { CartOwnerDto } from '@maevelle/contracts';

export class CartRequestError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly contexts?: readonly string[],
  ) {
    super(message);
  }
}
type ResolvedCartOwner =
  Extract<CartOwnerDto, { kind: 'GUEST' }> | (AccountCartAuthority & { readonly kind: 'ACCOUNT' });

export function requireAccountCartOwner(owner: ResolvedCartOwner | null): AccountCartAuthority {
  if (owner?.kind !== 'ACCOUNT')
    throw new CartRequestError(
      'SHOPPER_SESSION_REQUIRED',
      401,
      'Sign in to access your account Cart.',
    );
  return owner;
}

export type CartShopperResolver = (
  request: FastifyRequest,
  strict?: boolean,
) => Promise<ShopperPrincipal | null>;
export const guestCookiePrefix = (secure: boolean) =>
  secure ? '__Host-maevelle_cart_' : 'maevelle_cart_';

/**
 * Extracts only the exact cookie slot token for a known guest Cart ID without
 * failing on unrelated malformed, legacy, or excess cookies. This preserves
 * Checkout creation, quote reads, and idempotent replay resilience.
 */
export function singleCartCookieToken(
  request: FastifyRequest,
  cartId: string,
  secure: boolean,
): string | undefined {
  const name = `${guestCookiePrefix(secure)}${cartId.toLowerCase().replaceAll('-', '')}`;
  const matches = (request.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`));
  if (matches.length !== 1) return undefined;
  const token = matches[0]!.slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined;
}

export function cartCookies(request: FastifyRequest, secure: boolean): string[] {
  const values: string[] = [];
  const names = new Set<string>();
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [name = '', ...rest] = part.trim().split('=');
    // No independent proof exists for fixed-cookie ownership. Never adopt it.
    if (name === 'maevelle_cart')
      throw new CartRequestError('SESSION_EXPIRED', 401, 'Your guest Cart session is unavailable.');
    if (!name.startsWith('maevelle_cart_') && !name.startsWith('__Host-maevelle_cart_')) continue;
    if (!new RegExp(`^${guestCookiePrefix(secure)}[0-9a-f]{32}$`).test(name))
      throw new CartRequestError('INVALID_SESSION', 401, 'Invalid Cart credential.');
    if (names.has(name))
      throw new CartRequestError('INVALID_SESSION', 401, 'Ambiguous Cart cookie.');
    names.add(name);
    const token = rest.join('=');
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new CartRequestError('INVALID_SESSION', 401, 'Invalid Cart credential.');
    values.push(token);
  }
  if (values.length > 32)
    throw new CartRequestError(
      'CART_CONTEXT_LIMIT',
      409,
      'Too many guest contexts. Resolve existing contexts before continuing.',
    );
  return values;
}

export async function resolveCartRequest(
  database: DatabaseClient,
  config: RuntimeConfig,
  request: FastifyRequest,
  resolveShopper: CartShopperResolver,
  accountOnly = false,
  allowConvertedCleanup = false,
): Promise<{
  context: { organizationId: string; currency: string };
  owner: ResolvedCartOwner | null;
  token?: string;
  tokens: readonly string[];
  clearedCookies?: readonly string[];
}> {
  const context = await resolveStorefrontContext(database.db, config.storefrontOrganizationCode);
  if (!context)
    throw new CartRequestError(
      'INVALID_CONFIGURATION',
      503,
      'Storefront Cart configuration is unavailable.',
    );
  // Unavailable or invalid authenticated state is never anonymous Cart authority.
  const hasShopperCookie = hasShopperSessionCookie(request.headers.cookie);
  const shopper = await resolveShopper(request, true);
  if (shopper) {
    if (shopper.organizationId !== context.organizationId)
      throw new CartRequestError('INVALID_OWNERSHIP', 403, 'Cart ownership could not be resolved.');
    const partition = request.headers['x-shopper-partition'];
    if (
      accountOnly &&
      partition !== undefined &&
      partition !== shopperPartition(config.betterAuthSecret, shopper)
    )
      throw new CartRequestError(
        'OWNER_CHANGED',
        409,
        'Your account changed. Check your bag again.',
      );
    return {
      context,
      tokens: [],
      owner: {
        kind: 'ACCOUNT',
        ...shopper,
        currency: context.currency,
      },
    };
  }
  if (hasShopperCookie)
    throw new CartRequestError('SESSION_EXPIRED', 401, 'Sign in again before accessing your Cart.');
  if (accountOnly) return { context, owner: null, tokens: [] };
  const secure = config.nodeEnv === 'production';
  const prefix = guestCookiePrefix(secure);
  const tokens = cartCookies(request, secure);
  if (!tokens.length) return { context, owner: null, tokens };
  const rows = await sql<{
    id: string;
    owner_context: string;
    public_token_hash: string;
    status: string;
    expired: boolean;
  }>`
    select id::text,owner_context::text,public_token_hash,status,(expires_at<=clock_timestamp()) as expired
    from cart.carts
    where organization_id=${context.organizationId} and currency_code=${context.currency}
      and credential_state='SLOT_V1' and owner_account_id is null
      and status in ('ACTIVE','CONVERTED')
      and public_token_hash=any(${tokens.map(hashToken)})
    order by id`.execute(database.db);
  // A valid hash in a different cookie slot cannot substitute another authority.
  const cookiePairs = (request.headers.cookie ?? '').split(';').map((part) => part.trim());
  const matched = rows.rows.filter((row) =>
    cookiePairs.some(
      (part) =>
        part ===
        `${prefix}${row.id.replaceAll('-', '')}=${tokens.find((token) => hashToken(token) === row.public_token_hash)}`,
    ),
  );
  if (matched.length !== tokens.length)
    throw new CartRequestError('INVALID_SESSION', 401, 'Invalid Cart credential.');
  const expiredActive = matched.filter((row) => row.status === 'ACTIVE' && row.expired);
  const converted = matched.filter((row) => row.status === 'CONVERTED');
  const active = matched.filter((row) => row.status === 'ACTIVE' && !row.expired);
  const clearedCookies =
    allowConvertedCleanup && converted.length > 0
      ? converted.map(
          (row) =>
            `${prefix}${row.id.replaceAll('-', '')}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
        )
      : undefined;
  if (expiredActive.length > 0) {
    if (clearedCookies?.length) {
      // Allow callers that can emit Set-Cookie to self-heal stale converted slots
      // before surfacing the expired session error.
      const error = new CartRequestError(
        'SESSION_EXPIRED',
        401,
        'Your guest Cart session is unavailable.',
      );
      (error as CartRequestError & { clearedCookies?: readonly string[] }).clearedCookies =
        clearedCookies;
      throw error;
    }
    throw new CartRequestError('SESSION_EXPIRED', 401, 'Your guest Cart session is unavailable.');
  }
  if (!active.length) {
    if (allowConvertedCleanup && converted.length > 0) {
      return {
        context,
        owner: null,
        tokens: [],
        ...(clearedCookies ? { clearedCookies } : {}),
      };
    }
    throw new CartRequestError('SESSION_EXPIRED', 401, 'Your guest Cart session is unavailable.');
  }
  const activeTokens = active.map(
    (row) => tokens.find((candidate) => hashToken(candidate) === row.public_token_hash)!,
  );
  const bodyContext = (request.body as { ownerContext?: string } | undefined)?.ownerContext;
  if (
    request.headers['x-cart-context'] !== undefined &&
    (typeof request.headers['x-cart-context'] !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        request.headers['x-cart-context'],
      ))
  )
    throw new CartRequestError('INVALID_REQUEST', 400, 'Cart context must be a UUID.');
  const selected = request.headers['x-cart-context'] ?? bodyContext;
  if (typeof selected === 'string' && bodyContext && selected !== bodyContext)
    throw new CartRequestError('OWNER_CHANGED', 409, 'Cart context preconditions disagree.');
  if (!selected && active.length > 1)
    throw new CartRequestError(
      'CART_CONTEXT_REQUIRED',
      409,
      'Choose an established Cart context before continuing.',
      active.map((row) => row.owner_context),
    );
  const row = selected
    ? active.find((candidate) => candidate.owner_context === selected)
    : active[0];
  if (!row)
    throw new CartRequestError(
      'OWNER_CHANGED',
      409,
      'Cart owner changed. Resolve the current context.',
    );
  const token = activeTokens.find((candidate) => hashToken(candidate) === row.public_token_hash)!;
  return {
    context,
    tokens: activeTokens,
    token,
    ...(clearedCookies ? { clearedCookies } : {}),
    owner: {
      kind: 'GUEST',
      organizationId: context.organizationId,
      cartId: row.id,
      ownerContext: row.owner_context,
      currency: context.currency,
    },
  };
}
