import { presentMoney } from '@maevelle/contracts';
import { fetchApiData, ApiRequestError } from '@/lib/api';
export { ApiRequestError };
export type PaymentOwner = { organizationId: string; actorId: string };
export interface PaymentIntent {
  readonly path: string;
  readonly body: string;
  readonly key: string;
  readonly owner: string;
}
export const paymentOwnerKey = (owner: PaymentOwner) => `${owner.organizationId}:${owner.actorId}`;
export function paymentIntent(path: string, body: unknown, owner: PaymentOwner): PaymentIntent {
  const key = crypto.randomUUID();
  const request = path.startsWith('/admin/finance/')
    ? { ...(body as Record<string, unknown>), idempotencyKey: key }
    : body;
  return Object.freeze({ path, body: JSON.stringify(request), key, owner: paymentOwnerKey(owner) });
}
export function sendPaymentIntent<T>(intent: PaymentIntent, owner: PaymentOwner) {
  if (intent.owner !== paymentOwnerKey(owner))
    throw new Error('Payment context changed. Reload the authorized record.');
  return fetchApiData<T>(intent.path, {
    method: 'POST',
    headers: { 'idempotency-key': intent.key, 'x-organization-id': owner.organizationId },
    body: intent.body,
  });
}
export function paymentError(error: unknown): string {
  if (
    error instanceof ApiRequestError &&
    (error.status >= 500 || error.code === 'INVALID_RESPONSE')
  )
    return 'The result is uncertain. Retry the exact request or reload the authorized record before another action.';
  if (error instanceof ApiRequestError) {
    const messages: Record<string, string> = {
      FORBIDDEN: 'Your permission changed or this action is not permitted. Reload your access.',
      DUPLICATE_EXTERNAL_TRANSACTION:
        'This transfer already has financial history. Reconcile the existing receipt; do not verify it again.',
      CONFLICT: 'The record changed or this transition is unavailable. Refresh before acting.',
      IDEMPOTENCY_CONFLICT:
        'These details differ from an existing submission. Reconcile the original operation.',
      POLICY_BLOCKED:
        'This action is blocked by financial or provider policy. Review readiness and the record.',
      NOT_FOUND: 'This record is unavailable in the current organization.',
    };
    return (
      messages[error.code] ??
      'The server rejected this operation. Check the details and refresh the record.'
    );
  }
  return 'The result is uncertain. Keep this dialog open and retry the exact same request, or reconcile the authorized record after reload.';
}
export const uncertainPaymentResult = (error: unknown) =>
  !(error instanceof ApiRequestError) || error.status >= 500 || error.code === 'INVALID_RESPONSE';
/** Retail payments keep every significant decimal without manufacturing cash. */
export function paymentMoney(value: string, currency = 'BDT'): string {
  return presentMoney(value, { currency }).text;
}
export const paymentLabel = (value: string) =>
  value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());

export function formatPaymentMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return String(minutes);
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole} min`;
  const days = Math.floor(whole / 1440);
  const remAfterDays = whole % 1440;
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  return `${whole} min (${parts.join(' ')})`;
}
