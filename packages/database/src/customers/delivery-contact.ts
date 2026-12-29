import type {
  CheckoutBillingInput,
  CheckoutDeliveryInput,
  CheckoutDeliverySnapshot,
} from '@maevelle/contracts';
import { normalizeCustomerPhone } from '../customer-identities.js';
import { CustomerIdentityValidationError } from '../customer-identities.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Preserve Bangla shaping/joiners; reject control characters, bidi overrides and lone surrogates. */
export function contactText(value: unknown, maximum: number, required = true): string | null {
  if (value == null && !required) return null;
  if (typeof value !== 'string')
    throw new CustomerIdentityValidationError('Invalid delivery text.');
  const normalized = value.normalize('NFC').trim();
  if (
    (required && !normalized) ||
    [...normalized].length > maximum ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069\p{Cs}]/u.test(normalized)
  )
    throw new CustomerIdentityValidationError('Invalid delivery text.');
  return normalized || null;
}

/** Allow newlines inside gift messages while blocking other control/bidi characters. */
export function giftNoteText(value: unknown, maximum = 300): string | null {
  if (value == null) return null;
  if (typeof value !== 'string')
    throw new CustomerIdentityValidationError('Invalid gift message.');
  const normalized = value.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return null;
  if (
    [...normalized].length > maximum ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069\p{Cs}]/u.test(normalized.replace(/\n/g, ''))
  )
    throw new CustomerIdentityValidationError('Invalid gift message.');
  return normalized;
}

function normalizeBdMobile(raw: unknown): string {
  const mobileInput = contactText(raw, 40)!;
  // libphonenumber is the existing identity authority; Checkout additionally requires BD mobile.
  const mobile = normalizeCustomerPhone(
    mobileInput.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6)),
  );
  if (!/^\+8801[3-9][0-9]{8}$/.test(mobile))
    throw new CustomerIdentityValidationError('A valid Bangladesh mobile is required.');
  return mobile;
}

export function normalizeBillingAddress(
  input: CheckoutBillingInput | null | undefined,
): CheckoutBillingInput | null {
  if (!input) return null;
  const geographyNodeId = input.geographyNodeId?.trim() || null;
  if (geographyNodeId && !uuidPattern.test(geographyNodeId)) {
    throw new CustomerIdentityValidationError('Select a valid billing area.');
  }
  const addressLine1 = contactText(input.addressLine1, 500)!;
  if (addressLine1.length < 3) {
    throw new CustomerIdentityValidationError('Enter a complete billing address.');
  }
  return {
    recipientName: contactText(input.recipientName, 120)!,
    mobile: normalizeBdMobile(input.mobile),
    geographyNodeId: geographyNodeId ? geographyNodeId.toLowerCase() : null,
    addressLine1,
    addressLine2: contactText(input.addressLine2, 300, false),
  };
}

export function normalizeDeliveryContact(input: CheckoutDeliveryInput): CheckoutDeliverySnapshot {
  const mobile = normalizeBdMobile(input.mobile);
  if (!uuidPattern.test(input.geographyNodeId))
    throw new CustomerIdentityValidationError('Select a delivery area.');
  const emailRaw = contactText(input.email, 160, false);
  const email = emailRaw ? emailRaw.toLowerCase() : null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new CustomerIdentityValidationError('Enter a valid email address.');
  const isGift = input.isGift === true;
  const giftMessage = isGift ? giftNoteText(input.giftMessage, 300) : null;
  const hidePricesOnParcel = isGift && input.hidePricesOnParcel === true;
  const billingSameAsDelivery = input.billingSameAsDelivery !== false;
  const billingAddress = billingSameAsDelivery
    ? null
    : normalizeBillingAddress(input.billingAddress);
  if (!billingSameAsDelivery && !billingAddress) {
    throw new CustomerIdentityValidationError('Enter billing address details.');
  }
  return {
    recipientName: contactText(input.recipientName, 120)!,
    mobile,
    email,
    geographyNodeId: input.geographyNodeId.toLowerCase(),
    countryCode: 'BD',
    addressLine1: contactText(input.addressLine1, 500)!,
    addressLine2: contactText(input.addressLine2, 300, false),
    instructions: contactText(input.instructions, 500, false),
    isGift,
    giftMessage,
    hidePricesOnParcel,
    billingSameAsDelivery,
    billingAddress,
  };
}
