import type { TransactionalEmailCopy } from './email-templates.js';
import { securityEmailCopy } from './security-email-copy.js';

export const reviewResponseEmailTemplate = { key: 'review-response', version: 1,
  subject: 'Maevelle replied to your review', description: 'Lets a customer know their public review has a response.' };

export function renderReviewResponseEmail(productUrl: string | undefined, copy?: TransactionalEmailCopy) {
  const text = copy ?? securityEmailCopy('review-response');
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const action = productUrl ?? 'Product link omitted';
  return { subject: text.subject, text: `Maevelle\n\n${text.heading}\n\n${text.message}\n\n${action}`,
    html: `<h1>${escape(text.heading)}</h1><p>${escape(text.message).replace(/\r\n|\r|\n/g, '<br>')}</p><p>${productUrl ? `<a href="${escape(productUrl)}">${escape(text.cta)}</a>` : escape(action)}</p>` };
}
