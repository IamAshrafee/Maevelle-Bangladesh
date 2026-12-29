import {
  checkoutDeliveryAreas,
  cleanBdPhoneInput,
  isLikelyValidBdPhone,
  isValidNonNegativeDecimal,
  normalizeBanglaDigits,
  sanitizeDecimalInput,
  type CreateManualOrderInputDto,
  type ManualOrderCustomerCandidateDto,
  type ManualOrderVariantOptionDto,
} from '@maevelle/contracts';

export {
  cleanBdPhoneInput,
  isLikelyValidBdPhone,
  isValidNonNegativeDecimal,
  normalizeBanglaDigits,
  sanitizeDecimalInput,
};

export type ManualOrderSalesChannel = CreateManualOrderInputDto['salesChannel'];
export type ManualOrderDiscountType = 'FIXED_AMOUNT' | 'PERCENTAGE';

export interface EditableOrderLine {
  readonly key: string;
  readonly variant: ManualOrderVariantOptionDto;
  readonly quantity: string;
  /** Editable unit price text — pre-filled with catalog price, edited freely with no reason required. */
  readonly unitPrice: string;
  readonly catalogUnitPrice: string | null;
}

export interface EditableDiscount {
  readonly key: string;
  readonly label: string;
  readonly type: ManualOrderDiscountType;
  readonly value: string;
  readonly couponCode: string;
  readonly couponStatus?: 'idle' | 'valid' | 'invalid' | undefined;
  readonly couponMessage?: string | undefined;
}

export interface EditableAdvancePayment {
  readonly enabled: boolean;
  readonly customerReference: string;
  readonly payerReference: string;
  readonly claimedAmount: string;
}

export interface ManualOrderDeliveryFormState {
  readonly recipientName: string;
  readonly phone: string;
  readonly geographyNodeId: string;
  readonly geographyNodeLabel: string;
  readonly addressLine1: string;
  readonly addressLine2: string;
  readonly instructions: string;
  readonly area: string;
  readonly city: string;
  readonly district: string;
  readonly postalCode: string;
  readonly saveToCustomer: boolean;
}

export const EMPTY_ADDRESS: ManualOrderDeliveryFormState = {
  recipientName: '',
  phone: '',
  geographyNodeId: '',
  geographyNodeLabel: '',
  addressLine1: '',
  addressLine2: '',
  instructions: '',
  area: '',
  city: '',
  district: '',
  postalCode: '',
  saveToCustomer: false,
};

export const EMPTY_ADVANCE_PAYMENT: EditableAdvancePayment = {
  enabled: false,
  customerReference: '',
  payerReference: '',
  claimedAmount: '',
};

export const SALES_CHANNELS: readonly {
  readonly value: ManualOrderSalesChannel;
  readonly label: string;
  readonly shortLabel: string;
}[] = [
  { value: 'FACEBOOK', label: 'Facebook', shortLabel: 'FB' },
  { value: 'INSTAGRAM', label: 'Instagram', shortLabel: 'IG' },
  { value: 'WHATSAPP', label: 'WhatsApp', shortLabel: 'WA' },
  { value: 'PHONE', label: 'Phone Call', shortLabel: 'Phone' },
  { value: 'ADMIN', label: 'Admin Entry', shortLabel: 'Admin' },
  { value: 'EXTERNAL_API', label: 'External API', shortLabel: 'API' },
  { value: 'IMPORT', label: 'Import', shortLabel: 'Import' },
];

export const DISCOUNT_PRESETS: readonly {
  readonly label: string;
  readonly type: ManualOrderDiscountType;
  readonly value: string;
}[] = [
  { label: 'VIP Customer', type: 'PERCENTAGE', value: '5' },
  { label: '10% Campaign', type: 'PERCENTAGE', value: '10' },
  { label: 'Repeat Buyer', type: 'FIXED_AMOUNT', value: '100' },
  { label: 'Combo Deal', type: 'FIXED_AMOUNT', value: '150' },
  { label: 'Eid Offer', type: 'PERCENTAGE', value: '15' },
  { label: 'Negotiated Off', type: 'FIXED_AMOUNT', value: '50' },
];

// ---------------------------------------------------------------------------
// Exact decimal-4 helpers matching packages/database/src/orders/types.ts
// ---------------------------------------------------------------------------

export function parseDecimal4(value: string | null | undefined): bigint {
  const trimmed = value?.trim() ?? '';
  if (!isValidNonNegativeDecimal(trimmed)) return 0n;
  const [whole = '0', fraction = ''] = trimmed.split('.');
  return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

export function formatDecimal4Plain(minor: bigint): string {
  const sign = minor < 0n ? '-' : '';
  const abs = minor < 0n ? -minor : minor;
  const whole = abs / 10_000n;
  const fraction = (abs % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}

export function multiplyDecimal4Minor(qty: string, unitPrice: string): bigint {
  const scaled = parseDecimal4(qty) * parseDecimal4(unitPrice);
  return (scaled + 5_000n) / 10_000n;
}

export function computeDiscountMinor(
  subtotalMinor: bigint,
  discount: Pick<EditableDiscount, 'type' | 'value'>,
): bigint {
  const trimmed = discount.value.trim();
  if (!isValidNonNegativeDecimal(trimmed)) return 0n;
  const rawMinor = parseDecimal4(trimmed);
  if (rawMinor <= 0n) return 0n;
  if (discount.type === 'PERCENTAGE') {
    if (rawMinor > 100n * 10_000n) return (subtotalMinor * 100n * 10_000n + 500_000n) / 1_000_000n;
    return (subtotalMinor * rawMinor + 500_000n) / 1_000_000n;
  }
  return rawMinor;
}

export function formatBdtFromMinor(minor: bigint, currency = 'BDT'): string {
  const num = Number(minor) / 10_000;
  return new Intl.NumberFormat('en-BD', {
    style: 'currency',
    currency,
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatBdtAmount(value: string | number | null | undefined, currency = 'BDT'): string {
  const num = typeof value === 'string' ? Number(value) : (value ?? 0);
  if (!Number.isFinite(num)) return currency === 'BDT' ? '৳0' : `${currency} 0`;
  return new Intl.NumberFormat('en-BD', {
    style: 'currency',
    currency,
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function getMatchBadgeLabel(
  reason: ManualOrderCustomerCandidateDto['matchReason'],
): string | null {
  switch (reason) {
    case 'EXACT_PHONE':
      return 'Exact phone match';
    case 'DISPLAY_ID':
      return 'Display ID match';
    case 'PHONE':
      return 'Phone match';
    case 'EMAIL':
      return 'Email match';
    case 'NAME':
      return 'Name match';
    default:
      return null;
  }
}

export function formatRestrictionLabel(restriction: string): string {
  switch (restriction) {
    case 'ORDERING_BLOCKED':
      return 'Ordering Blocked';
    case 'COD_RESTRICTED':
      return 'COD Restricted';
    default:
      return restriction.replaceAll('_', ' ');
  }
}

export interface ParsedSocialOrder {
  readonly name: string;
  readonly phone: string;
  readonly address: string;
  readonly geographyNodeId: string;
  readonly geographyNodeLabel: string;
  readonly city: string;
  readonly note: string;
}

const DHAKA_KEYWORDS = [
  'dhaka',
  'ঢাকা',
  'dhanmondi',
  'ধানমন্ডি',
  'gulshan',
  'গুলশান',
  'banani',
  'বনানী',
  'uttara',
  'উত্তরা',
  'mirpur',
  'মিরপুর',
  'mohammadpur',
  'মোহাম্মদপুর',
  'badda',
  'বাড্ডা',
  'bashundhara',
  'বসুন্ধরা',
  'motijheel',
  'মতিঝিল',
  'rampura',
  'রামপুরা',
  'khilgaon',
  'খিলগাঁও',
  'farmgate',
  'ফার্মগেট',
  'jatrabari',
  'যাত্রাবাড়ী',
  'wari',
  'ওয়ারী',
  'niketan',
  'নিকেতন',
  'mohakhali',
  'মহাখালী',
];

const OUTSIDE_DHAKA_KEYWORDS = [
  'outside dhaka',
  'chattogram',
  'chittagong',
  'চট্টগ্রাম',
  'sylhet',
  'সিলেট',
  'rajshahi',
  'রাজশাহী',
  'khulna',
  'খুলনা',
  'barishal',
  'barisal',
  'বরিশাল',
  'rangpur',
  'রংপুর',
  'mymensingh',
  'ময়মনসিংহ',
  'cumilla',
  'comilla',
  'কুমিল্লা',
  'gazipur',
  'গাজীপুর',
  'narayanganj',
  'নারায়ণগঞ্জ',
  'savar',
  'সাভার',
  'bogura',
  'বগুড়া',
  'cox',
  'jessore',
  'jashore',
  'যশোর',
];

/** Best-effort parser for messy Facebook / WhatsApp order messages pasted by BD operators. */
export function parseSocialOrderMessage(raw: string): ParsedSocialOrder {
  const normalized = normalizeBanglaDigits(raw).trim();
  if (!normalized) {
    return {
      name: '',
      phone: '',
      address: '',
      geographyNodeId: '',
      geographyNodeLabel: '',
      city: '',
      note: '',
    };
  }

  let phone = '';
  const phoneMatch = normalized.match(/(?:\+?88)?\s*(01[3-9][\d\s-]{8,11})/);
  if (phoneMatch) {
    const digits = phoneMatch[0].replace(/\D/g, '');
    if (digits.startsWith('8801') && digits.length >= 13) phone = digits.slice(2, 13);
    else if (digits.startsWith('01') && digits.length >= 11) phone = digits.slice(0, 11);
  }

  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let name = '';
  let address = '';
  let note = '';
  const unclaimed: string[] = [];

  for (const line of lines) {
    const nameLabel = line.match(/^(?:name|নাম|customer|buyer)\s*[:：-]\s*(.+)$/i);
    if (nameLabel && !name) {
      name = nameLabel[1]!.trim();
      continue;
    }
    const phoneLabel = line.match(/^(?:phone|mobile|cell|number|no|ফোন|মোবাইল|নম্বর)\s*[:：-]\s*(.+)$/i);
    if (phoneLabel) {
      const digits = phoneLabel[1]!.replace(/\D/g, '');
      if (digits.startsWith('8801') && digits.length >= 13) phone = digits.slice(2, 13);
      else if (digits.startsWith('01') && digits.length >= 11) phone = digits.slice(0, 11);
      continue;
    }
    const addressLabel = line.match(/^(?:address|addr|location|ঠিকানা|এড্রেস)\s*[:：-]\s*(.+)$/i);
    if (addressLabel) {
      address = address ? `${address}, ${addressLabel[1]!.trim()}` : addressLabel[1]!.trim();
      continue;
    }
    const noteLabel = line.match(/^(?:note|notes|instruction|comment|নোট|নির্দেশনা)\s*[:：-]\s*(.+)$/i);
    if (noteLabel) {
      note = note ? `${note}; ${noteLabel[1]!.trim()}` : noteLabel[1]!.trim();
      continue;
    }
    // Skip lines that only contained the matched phone number
    if (phone && line.replace(/\D/g, '').includes(phone) && line.replace(/[\d\s+\-():：a-zA-Z]/g, '').length === 0) {
      continue;
    }
    unclaimed.push(line);
  }

  if (!name && unclaimed.length > 0 && unclaimed[0]!.length <= 50 && !/\d{3,}/.test(unclaimed[0]!)) {
    name = unclaimed.shift()!;
  }
  if (!address && unclaimed.length > 0) {
    address = unclaimed.join(', ').replace(/(?:\+?88)?\s*01[3-9][\d\s-]{8,11}/g, '').replace(/\s*,\s*,/g, ', ').replace(/^,\s*|,\s*$/g, '').trim();
  }

  const lowerAll = normalized.toLowerCase();
  const isOutside = OUTSIDE_DHAKA_KEYWORDS.some((kw) => lowerAll.includes(kw));
  const isDhaka = !isOutside && DHAKA_KEYWORDS.some((kw) => lowerAll.includes(kw));

  return {
    name,
    phone,
    address,
    geographyNodeId: isOutside
      ? checkoutDeliveryAreas.nationwide.id
      : isDhaka
        ? checkoutDeliveryAreas.dhaka.id
        : '',
    geographyNodeLabel: isOutside
      ? 'Outside Dhaka'
      : isDhaka
        ? 'Inside Dhaka City'
        : '',
    city: isDhaka ? 'Dhaka' : '',
    note,
  };
}
