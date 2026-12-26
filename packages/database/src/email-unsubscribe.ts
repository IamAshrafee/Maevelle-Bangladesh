/**
 * RFC 8058 One-Click Unsubscribe token signing/verification, policy eligibility,
 * Resend category tagging, and scanner-safe confirmation page rendering.
 */

import { constantTimeEqual, hmacSha256 } from '@maevelle/security';
import {
  EMAIL_FONTS,
  EMAIL_LIGHT_COLORS,
  EMAIL_RADII,
  escapeHtml,
  sanitizeEmailAddress,
  sanitizeEmailUrl,
} from './email-ui/index.js';

const TOKEN_VERSION = 1;
const TOKEN_PURPOSE = 'maevelle:email-unsubscribe:v1';
/** 180-day validity window so recipients clicking older optional emails can still opt out cleanly. */
export const DEFAULT_UNSUBSCRIBE_TOKEN_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

export interface EmailUnsubscribePayload {
  readonly organizationId: string;
  readonly customerId: string;
  readonly notificationType: string;
  readonly channel: 'EMAIL';
  readonly issuedAt: number;
}

interface WireUnsubscribePayload {
  readonly v: number;
  readonly o: string;
  readonly c: string;
  readonly t: string;
  readonly ch: 'EMAIL';
  readonly iat: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPE_REGEX = /^[A-Z][A-Z0-9_]{1,100}$/;

function deriveSigningKey(secret: string): string {
  return hmacSha256(secret, TOKEN_PURPOSE);
}

export function createEmailUnsubscribeToken(
  input: {
    readonly organizationId: string;
    readonly customerId: string;
    readonly notificationType: string;
    readonly issuedAtSeconds?: number;
  },
  secret: string,
): string {
  if (!secret.trim()) throw new Error('Unsubscribe signing secret is required.');
  if (!UUID_REGEX.test(input.organizationId) || !UUID_REGEX.test(input.customerId)) {
    throw new Error('Unsubscribe token requires valid UUID identifiers.');
  }
  if (!TYPE_REGEX.test(input.notificationType)) {
    throw new Error('Invalid notification type for unsubscribe token.');
  }
  const wire: WireUnsubscribePayload = {
    v: TOKEN_VERSION,
    o: input.organizationId,
    c: input.customerId,
    t: input.notificationType,
    ch: 'EMAIL',
    iat: Math.floor(input.issuedAtSeconds ?? Date.now() / 1000),
  };
  const encoded = Buffer.from(JSON.stringify(wire), 'utf8').toString('base64url');
  const signature = hmacSha256(deriveSigningKey(secret), encoded);
  return `${encoded}.${signature}`;
}

export function verifyEmailUnsubscribeToken(
  token: string | null | undefined,
  secret: string,
  options: { readonly nowSeconds?: number; readonly maxAgeSeconds?: number } = {},
): EmailUnsubscribePayload | null {
  if (!token || !secret.trim()) return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig || encoded.length > 512 || providedSig.length > 128) return null;

  const expectedSig = hmacSha256(deriveSigningKey(secret), encoded);
  if (!constantTimeEqual(providedSig, expectedSig)) return null;

  let parsed: Partial<WireUnsubscribePayload>;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<WireUnsubscribePayload>;
  } catch {
    return null;
  }

  if (
    parsed.v !== TOKEN_VERSION ||
    parsed.ch !== 'EMAIL' ||
    typeof parsed.o !== 'string' ||
    !UUID_REGEX.test(parsed.o) ||
    typeof parsed.c !== 'string' ||
    !UUID_REGEX.test(parsed.c) ||
    typeof parsed.t !== 'string' ||
    !TYPE_REGEX.test(parsed.t) ||
    typeof parsed.iat !== 'number' ||
    !Number.isFinite(parsed.iat)
  ) {
    return null;
  }

  const nowSeconds = Math.floor(options.nowSeconds ?? Date.now() / 1000);
  const maxAge = options.maxAgeSeconds ?? DEFAULT_UNSUBSCRIBE_TOKEN_MAX_AGE_SECONDS;
  // Reject tokens older than maxAge or issued unreasonably far in the future (> 5 min clock skew).
  if (nowSeconds - parsed.iat > maxAge || parsed.iat - nowSeconds > 300) return null;

  return {
    organizationId: parsed.o,
    customerId: parsed.c,
    notificationType: parsed.t,
    channel: 'EMAIL',
    issuedAt: parsed.iat,
  };
}

/**
 * Builds an RFC 8058 HTTPS unsubscribe URL. Returns `null` when the base URL is
 * missing or not HTTPS (RFC 8058 requires HTTPS endpoints).
 */
export function buildEmailUnsubscribeUrl(
  publicBaseUrl: string | null | undefined,
  token: string,
): string | null {
  if (!publicBaseUrl?.trim()) return null;
  try {
    const url = new URL('/public/email/unsubscribe', publicBaseUrl.trim());
    if (url.protocol !== 'https:') return null;
    url.searchParams.set('token', token);
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Mandatory transactional, order, auth, and security emails must never offer
 * one-click unsubscribe headers. Only OPTIONAL customer emails (and MARKETING
 * category emails) are eligible.
 */
export function isUnsubscribableNotificationPolicy(input: {
  readonly deliveryRequirement?: string | null;
  readonly category?: string | null;
  readonly notificationType: string;
}): boolean {
  if (input.notificationType.startsWith('IAM_') || input.notificationType.startsWith('SHOPPER_')) {
    return false;
  }
  if (input.category === 'SECURITY') return false;
  return input.deliveryRequirement === 'OPTIONAL' || input.category === 'MARKETING';
}

/** Maps a notification type / category to an accurate Resend `category` tag. */
export function emailCategoryTagForNotification(input: {
  readonly notificationType: string;
  readonly category?: string | null;
}): string {
  if (input.notificationType === 'REVIEW_REQUEST' || input.notificationType === 'REVIEW_RESPONSE') {
    return 'review';
  }
  if (input.notificationType === 'IAM_TEAM_INVITATION') {
    return 'team_invitation';
  }
  if (
    input.category === 'SECURITY' ||
    input.notificationType.startsWith('IAM_') ||
    input.notificationType.startsWith('SHOPPER_')
  ) {
    return 'security';
  }
  if (input.category === 'MARKETING') {
    return 'marketing';
  }
  return 'transactional';
}

function humanizeNotificationType(notificationType: string): string {
  switch (notificationType) {
    case 'REVIEW_REQUEST':
      return 'review invitations';
    case 'REVIEW_RESPONSE':
      return 'review reply alerts';
    case 'ORDER_CANCELLED':
      return 'order cancellation updates';
    case 'DELIVERY_ATTEMPT_FAILED':
      return 'delivery attempt updates';
    default:
      return notificationType.toLowerCase().replaceAll('_', ' ');
  }
}

/**
 * Renders a lightweight, luxury porcelain-and-berry HTML page for human clicks
 * on the email footer unsubscribe link (zero JS, scanner-safe confirmation flow).
 */
export function renderUnsubscribePageHtml(input: {
  readonly state: 'confirm' | 'unsubscribed' | 'invalid';
  readonly notificationType?: string;
  readonly actionUrl?: string;
  readonly supportEmail?: string | null;
  readonly storefrontUrl?: string | null;
}): string {
  const c = EMAIL_LIGHT_COLORS;
  const label = input.notificationType
    ? humanizeNotificationType(input.notificationType)
    : 'optional emails';
  const safeSupport = sanitizeEmailAddress(input.supportEmail);
  const safeStorefront = sanitizeEmailUrl(input.storefrontUrl);
  const safeAction = sanitizeEmailUrl(input.actionUrl, { allowMailto: false, allowTel: false });

  let heading = 'Unsubscribe from Maevelle emails';
  let bodyHtml = `<p style="margin:0 0 24px 0;color:${c.inkMuted};font-size:15px;line-height:24px;">Confirm below to stop receiving <strong>${escapeHtml(label)}</strong> from Maevelle. Essential order and account security emails are unaffected.</p>`;
  let actionHtml = '';

  if (input.state === 'confirm' && safeAction) {
    actionHtml = `<form method="POST" action="${escapeHtml(safeAction)}" style="margin:0;"><input type="hidden" name="List-Unsubscribe" value="One-Click" /><button type="submit" style="display:inline-block;padding:13px 28px;background-color:${c.primary};color:${c.primaryText};border:1px solid ${c.primary};border-radius:${EMAIL_RADII.md};font-family:${EMAIL_FONTS.sans};font-size:15px;font-weight:600;cursor:pointer;">Confirm unsubscribe</button></form>`;
  } else if (input.state === 'unsubscribed') {
    heading = 'You are unsubscribed';
    bodyHtml = `<p style="margin:0 0 24px 0;color:${c.inkMuted};font-size:15px;line-height:24px;">We have updated your preference. You will no longer receive <strong>${escapeHtml(label)}</strong> from Maevelle. Essential order confirmations and account security emails will still be delivered.</p>`;
    if (safeStorefront) {
      actionHtml = `<a href="${escapeHtml(safeStorefront)}" style="display:inline-block;padding:12px 24px;background-color:${c.surfaceMuted};color:${c.primaryLink};border:1px solid ${c.border};border-radius:${EMAIL_RADII.md};font-size:14px;font-weight:600;text-decoration:none;">Return to Maevelle</a>`;
    }
  } else {
    heading = 'Link expired or invalid';
    bodyHtml = `<p style="margin:0 0 20px 0;color:${c.inkMuted};font-size:15px;line-height:24px;">This unsubscribe link could not be verified or has expired. If you still wish to opt out, please contact our support team.</p>`;
  }

  const supportFooter = safeSupport
    ? `<p style="margin:12px 0 0 0;font-size:12px;color:${c.inkSubtle};">Need help? <a href="mailto:${escapeHtml(safeSupport)}" style="color:${c.primaryLink};text-decoration:underline;">${escapeHtml(safeSupport)}</a></p>`
    : '';

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${escapeHtml(heading)} | Maevelle</title></head><body style="margin:0;padding:48px 16px;background-color:${c.canvas};color:${c.ink};font-family:${EMAIL_FONTS.sans};"><main style="max-width:520px;margin:0 auto;background-color:${c.surface};border:1px solid ${c.borderSubtle};border-radius:${EMAIL_RADII.lg};overflow:hidden;"><div style="padding:28px 36px 20px;border-bottom:1px solid ${c.borderSubtle};font-family:${EMAIL_FONTS.serif};font-size:24px;font-weight:600;color:${c.primaryLink};">Maevelle</div><div style="padding:32px 36px;"><p style="margin:0 0 10px 0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${c.primaryLink};">Email preferences</p><h1 style="margin:0 0 14px 0;font-family:${EMAIL_FONTS.serif};font-size:26px;line-height:32px;font-weight:600;color:${c.ink};">${escapeHtml(heading)}</h1>${bodyHtml}${actionHtml}</div><div style="padding:20px 36px;background-color:${c.surfaceMuted};border-top:1px solid ${c.borderSubtle};font-size:12px;color:${c.inkMuted};">&copy; ${new Date().getUTCFullYear()} Maevelle Bangladesh Ltd.${supportFooter}</div></main></body></html>`;
}
