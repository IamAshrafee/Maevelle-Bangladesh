export type EmailTemplateCategoryKey =
  | 'orders'
  | 'shopper-auth'
  | 'staff-security'
  | 'reviews';

export interface EmailTemplateCategoryMeta {
  readonly key: EmailTemplateCategoryKey;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
}

export const EMAIL_TEMPLATE_CATEGORIES: readonly EmailTemplateCategoryMeta[] = [
  {
    key: 'orders',
    label: 'Order Lifecycle',
    shortLabel: 'Orders',
    description:
      'Transactional order, payment, dispatch, delivery, cancellation, and refund receipts. Editable by owners and notification managers.',
  },
  {
    key: 'shopper-auth',
    label: 'Shopper Authentication',
    shortLabel: 'Shopper Auth',
    description:
      'Protected verification, password reset, and email-change notices. Links and safety wording stay locked; editable by owners only.',
  },
  {
    key: 'staff-security',
    label: 'Staff Security',
    shortLabel: 'Staff Security',
    description:
      'Protected administrator verification codes and account security alerts. Codes and event details stay locked; editable by owners only.',
  },
  {
    key: 'reviews',
    label: 'Customer Reviews',
    shortLabel: 'Reviews',
    description:
      'Verified review invitations and merchant reply notifications. Unsubscribe-eligible and protected; editable by owners only.',
  },
] as const;

export interface EmailTemplateMeta {
  readonly key: string;
  readonly category: EmailTemplateCategoryKey;
  readonly categoryLabel: string;
  readonly isProtected: boolean;
  readonly supportsOrderPreview: boolean;
  readonly supportsCustomCta: boolean;
  readonly supportsCustomSubject: boolean;
  readonly supportsOrderNumberVariable: boolean;
  readonly isUnsubscribeEligible: boolean;
  readonly supportsManualSend: boolean;
}

export function classifyEmailTemplate(templateKey: string): EmailTemplateMeta {
  if (templateKey.startsWith('shopper-')) {
    return {
      key: templateKey,
      category: 'shopper-auth',
      categoryLabel: 'Shopper Auth',
      isProtected: true,
      supportsOrderPreview: false,
      supportsCustomCta: templateKey !== 'shopper-email-changed-notice',
      supportsCustomSubject: true,
      supportsOrderNumberVariable: false,
      isUnsubscribeEligible: false,
      supportsManualSend: true,
    };
  }
  if (templateKey.startsWith('staff-')) {
    return {
      key: templateKey,
      category: 'staff-security',
      categoryLabel: 'Staff Security',
      isProtected: true,
      supportsOrderPreview: false,
      supportsCustomCta: false,
      supportsCustomSubject: templateKey !== 'staff-security-notice',
      supportsOrderNumberVariable: false,
      isUnsubscribeEligible: false,
      supportsManualSend: false,
    };
  }
  if (templateKey.startsWith('review-')) {
    return {
      key: templateKey,
      category: 'reviews',
      categoryLabel: 'Reviews',
      isProtected: true,
      supportsOrderPreview: false,
      supportsCustomCta: true,
      supportsCustomSubject: true,
      supportsOrderNumberVariable: false,
      isUnsubscribeEligible: true,
      supportsManualSend: false,
    };
  }
  return {
    key: templateKey,
    category: 'orders',
    categoryLabel: 'Orders',
    isProtected: false,
    supportsOrderPreview: true,
    supportsCustomCta: true,
    supportsCustomSubject: true,
    supportsOrderNumberVariable: true,
    isUnsubscribeEligible: false,
    supportsManualSend: true,
  };
}

export interface EmailTemplateCopyDraft {
  readonly subject: string;
  readonly heading: string;
  readonly message: string;
  readonly cta: string;
}

export const EMAIL_COPY_LIMITS = {
  subject: 180,
  heading: 160,
  message: 2000,
  cta: 80,
  publishReasonMin: 3,
  publishReasonMax: 500,
} as const;

export type EmailCopyFieldErrors = Partial<Record<keyof EmailTemplateCopyDraft, string>>;

function hasUnsupportedControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
      return true;
    }
  }
  return false;
}

/**
 * Mirrors server-side `validateTransactionalEmailCopy` rules so operators get
 * immediate inline feedback before submitting a draft.
 */
export function validateTemplateCopyDraft(
  copy: EmailTemplateCopyDraft,
  meta: EmailTemplateMeta,
): EmailCopyFieldErrors {
  const errors: EmailCopyFieldErrors = {};
  const fields: readonly (keyof EmailTemplateCopyDraft)[] = ['subject', 'heading', 'message', 'cta'];

  for (const field of fields) {
    if (field === 'cta' && !meta.supportsCustomCta) continue;
    if (field === 'subject' && !meta.supportsCustomSubject) continue;

    const value = copy[field];
    const maxLength = EMAIL_COPY_LIMITS[field];
    const label = field === 'cta' ? 'Button text' : field[0]!.toUpperCase() + field.slice(1);

    if (!value.trim()) {
      errors[field] = `${label} is required.`;
      continue;
    }
    if (value.length > maxLength) {
      errors[field] = `${label} must be ${maxLength} characters or fewer.`;
      continue;
    }
    if (hasUnsupportedControlChar(value)) {
      errors[field] = `${label} contains an unsupported control character.`;
      continue;
    }
    if (field !== 'message' && /[\r\n]/.test(value)) {
      errors[field] = `${label} must be a single line.`;
      continue;
    }
    const stripped =
      field === 'subject' && meta.supportsOrderNumberVariable
        ? value.replaceAll('{{orderNumber}}', '')
        : value;
    if (/[{}]/.test(stripped)) {
      errors[field] =
        field === 'subject' && meta.supportsOrderNumberVariable
          ? 'Only {{orderNumber}} is supported in the subject line.'
          : `${label} cannot include curly-brace variables.`;
    }
  }

  return errors;
}

export function hasTemplateCopyChanges(
  draft: EmailTemplateCopyDraft | undefined,
  baseline: EmailTemplateCopyDraft | undefined,
): boolean {
  if (!draft || !baseline) return false;
  return (
    draft.subject !== baseline.subject ||
    draft.heading !== baseline.heading ||
    draft.message !== baseline.message ||
    draft.cta !== baseline.cta
  );
}
