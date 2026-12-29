import type { CheckoutBillingInput, CheckoutDeliveryInput } from '@maevelle/contracts';
import {
  safeReadStorage,
  safeRemoveStorage,
  safeRemoveStorageByPrefix,
  safeWriteStorage,
} from '@/lib/browser/safe-storage';

export const CHECKOUT_DELIVERY_DRAFT_PREFIX = 'maevelle:checkout-delivery-draft:';
const DRAFT_SCHEMA_VERSION = 1;
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DRAFT_DEBOUNCE_MS = 240;

type DraftEnvelope = {
  readonly v: typeof DRAFT_SCHEMA_VERSION;
  readonly updatedAt: number;
  readonly data: CheckoutDeliveryInput;
};

function clampString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

function clampNullableString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const clamped = value.slice(0, maxLength);
  return clamped.length > 0 ? clamped : null;
}

function sanitizeBillingAddress(raw: unknown): CheckoutBillingInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const geographyNodeId = clampNullableString(source.geographyNodeId, 100);
  return {
    recipientName: clampString(source.recipientName, 120),
    mobile: clampString(source.mobile, 40),
    geographyNodeId,
    addressLine1: clampString(source.addressLine1, 500),
    addressLine2: clampNullableString(source.addressLine2, 300),
  };
}

/**
 * Strict allow-list projection of non-sensitive contact and delivery fields only.
 * Payment instruments, card numbers, CVVs, passwords, OTPs, and tokens are never stored.
 */
export function sanitizeCheckoutDeliveryDraft(raw: unknown): CheckoutDeliveryInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const isGift = source.isGift === true;
  const billingSameAsDelivery = source.billingSameAsDelivery !== false;
  return {
    recipientName: clampString(source.recipientName, 120),
    mobile: clampString(source.mobile, 40),
    email: clampNullableString(source.email, 160),
    geographyNodeId: clampString(source.geographyNodeId, 100),
    addressLine1: clampString(source.addressLine1, 500),
    addressLine2: clampNullableString(source.addressLine2, 300),
    instructions: clampNullableString(source.instructions, 500),
    isGift,
    giftMessage: isGift ? clampNullableString(source.giftMessage, 300) : null,
    hidePricesOnParcel: isGift && source.hidePricesOnParcel === true,
    billingSameAsDelivery,
    billingAddress: billingSameAsDelivery ? null : sanitizeBillingAddress(source.billingAddress),
  };
}

export function hasCheckoutDeliveryDraftContent(draft: CheckoutDeliveryInput): boolean {
  return Boolean(
    draft.recipientName.trim() ||
      draft.mobile.trim() ||
      (draft.email ?? '').trim() ||
      draft.geographyNodeId.trim() ||
      draft.addressLine1.trim() ||
      (draft.addressLine2 ?? '').trim() ||
      (draft.instructions ?? '').trim(),
  );
}

export function checkoutDeliveryDraftKey(
  partition: string | null,
  draftId: string | undefined,
): string | null {
  if (!draftId) return null;
  return `${CHECKOUT_DELIVERY_DRAFT_PREFIX}${partition ?? 'guest'}:${draftId}`;
}

export function readCheckoutDeliveryDraft(
  key: string | null,
  now = Date.now(),
): CheckoutDeliveryInput | null {
  if (!key) return null;
  const raw = safeReadStorage('session', key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;

    // Versioned envelope (current format)
    if (record.v === DRAFT_SCHEMA_VERSION && record.data && typeof record.data === 'object') {
      const updatedAt = typeof record.updatedAt === 'number' ? record.updatedAt : 0;
      if (updatedAt > 0 && now - updatedAt > DRAFT_MAX_AGE_MS) {
        safeRemoveStorage('session', key);
        return null;
      }
      return sanitizeCheckoutDeliveryDraft(record.data);
    }

    // Legacy flat JSON format written before versioned envelopes
    if (
      'recipientName' in record ||
      'mobile' in record ||
      'addressLine1' in record ||
      'geographyNodeId' in record
    ) {
      return sanitizeCheckoutDeliveryDraft(record);
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCheckoutDeliveryDraft(
  key: string | null,
  value: CheckoutDeliveryInput,
  now = Date.now(),
): boolean {
  if (!key) return false;
  const sanitized = sanitizeCheckoutDeliveryDraft(value);
  if (!sanitized || !hasCheckoutDeliveryDraftContent(sanitized)) {
    return safeRemoveStorage('session', key);
  }
  const envelope: DraftEnvelope = {
    v: DRAFT_SCHEMA_VERSION,
    updatedAt: now,
    data: sanitized,
  };
  return safeWriteStorage('session', key, JSON.stringify(envelope));
}

export function clearCheckoutDeliveryDraft(key: string | null): void {
  if (!key) return;
  safeRemoveStorage('session', key);
}

export function clearPartitionCheckoutDeliveryDrafts(partition: string): number {
  return safeRemoveStorageByPrefix('session', `${CHECKOUT_DELIVERY_DRAFT_PREFIX}${partition}:`);
}

export function clearAllCheckoutDeliveryDrafts(): number {
  return safeRemoveStorageByPrefix('session', CHECKOUT_DELIVERY_DRAFT_PREFIX);
}

/**
 * Debounced draft writer with explicit flush() for pagehide/visibilitychange
 * so mobile tab eviction preserves the latest typed characters without writing on every keystroke.
 */
export function createDebouncedDraftWriter(delayMs = DRAFT_DEBOUNCE_MS) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { key: string; value: CheckoutDeliveryInput } | null = null;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return;
    const { key, value } = pending;
    pending = null;
    writeCheckoutDeliveryDraft(key, value);
  };

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  };

  const schedule = (key: string | null, value: CheckoutDeliveryInput) => {
    if (!key) return;
    pending = { key, value };
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  };

  return { schedule, flush, cancel };
}
