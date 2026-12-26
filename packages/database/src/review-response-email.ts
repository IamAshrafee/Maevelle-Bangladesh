import {
  emailButton,
  emailCallout,
  emailEyebrow,
  emailHeading,
  emailParagraph,
  emailSpacer,
  emailStack,
  renderEmailDocument,
  renderEmailText,
  sanitizeEmailUrl,
  textButton,
  textCallout,
} from './email-ui/index.js';
import type { TransactionalEmailCopy } from './email-templates.js';
import { securityEmailCopy } from './security-email-copy.js';

export const reviewResponseEmailTemplate = {
  key: 'review-response',
  version: 1,
  subject: 'Maevelle replied to your review',
  description: 'Lets a customer know their public review has a response.',
};

export interface ReviewResponseEmailContext {
  readonly responseBody?: string | null;
  readonly productTitle?: string | null;
  readonly supportEmail?: string | null;
  readonly unsubscribeUrl?: string | null;
}

export function renderReviewResponseEmail(
  productUrl: string | undefined,
  copy?: TransactionalEmailCopy,
  context?: ReviewResponseEmailContext,
) {
  const template = copy ?? securityEmailCopy('review-response');
  const safeUrl = productUrl ? sanitizeEmailUrl(productUrl) : null;
  const responseSnippet = context?.responseBody?.trim();

  const body = emailStack([
    emailEyebrow('Maevelle concierge'),
    emailHeading(template.heading),
    emailParagraph(template.message, { tone: 'muted', marginBottomPx: responseSnippet ? 18 : 22 }),
    responseSnippet
      ? emailStack([
          emailCallout({
            tone: 'brand',
            title: context?.productTitle?.trim()
              ? `Reply on ${context.productTitle.trim()}`
              : 'Our response',
            body: responseSnippet,
          }),
          emailSpacer(22),
        ])
      : null,
    safeUrl
      ? emailButton({ label: template.cta, href: safeUrl, variant: 'primary' })
      : emailParagraph('Product link omitted', { tone: 'subtle', size: 'sm', marginBottomPx: 0 }),
  ]);

  const text = renderEmailText({
    eyebrow: 'Maevelle concierge',
    body: [
      template.heading,
      template.message,
      responseSnippet
        ? textCallout(
            context?.productTitle?.trim() ? `Reply on ${context.productTitle.trim()}` : 'Our response',
            responseSnippet,
          )
        : null,
      safeUrl ? textButton(template.cta, safeUrl) : 'Product link omitted',
    ],
    footerNote: 'You received this message because you left a review on Maevelle.',
    ...(context?.supportEmail ? { supportEmail: context.supportEmail } : {}),
    ...(context?.unsubscribeUrl ? { unsubscribeUrl: context.unsubscribeUrl } : {}),
  });

  const doc = renderEmailDocument({
    title: template.subject,
    preheader: 'Maevelle has replied to your customer review.',
    headerTag: 'Review reply',
    body,
    text,
    footerNote: 'You received this message because you left a review on Maevelle.',
    ...(context?.supportEmail ? { supportEmail: context.supportEmail } : {}),
    ...(context?.unsubscribeUrl ? { unsubscribeUrl: context.unsubscribeUrl } : {}),
  });

  return {
    subject: template.subject,
    text: doc.text,
    html: doc.html,
  };
}
