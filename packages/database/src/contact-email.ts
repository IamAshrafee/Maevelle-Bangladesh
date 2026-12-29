import {
  emailButton,
  emailCallout,
  emailDivider,
  emailEyebrow,
  emailHeading,
  emailMetaGrid,
  emailParagraph,
  emailQuote,
  emailStack,
  formatEmailDateTime,
  renderEmailDocument,
  sanitizeEmailHeaderValue,
  sanitizeEmailUrl,
} from './email-ui/index.js';

export interface ContactStaffAlertEmailInput {
  readonly reference: string;
  readonly fullName: string;
  readonly email: string;
  readonly topic?: string | null;
  readonly orderRef?: string | null;
  readonly message: string;
  readonly submittedAt: Date;
  readonly adminUrl?: string | null;
  readonly supportEmail?: string | null;
}

export interface ContactCustomerAckEmailInput {
  readonly reference: string;
  readonly fullName: string;
  readonly subject: string;
  readonly body: string;
  readonly responseTimeLabel: string;
  readonly storefrontBaseUrl?: string | null;
  readonly supportEmail?: string | null;
}

export interface ContactStaffReplyEmailInput {
  readonly reference: string;
  readonly fullName: string;
  readonly subject: string;
  readonly replyBody: string;
  readonly storefrontBaseUrl?: string | null;
  readonly supportEmail?: string | null;
}

export interface RenderedContactEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export function renderContactStaffAlertEmail(
  input: ContactStaffAlertEmailInput,
): RenderedContactEmail {
  const safeName = sanitizeEmailHeaderValue(input.fullName).slice(0, 120);
  const subject = `[${input.reference}] New contact inquiry from ${safeName}`;
  const timestamp = formatEmailDateTime(input.submittedAt);
  const metaRows = [
    { label: 'Reference', value: input.reference },
    { label: 'Name', value: input.fullName },
    { label: 'Email', value: input.email },
    ...(input.topic ? [{ label: 'Topic', value: input.topic }] : []),
    ...(input.orderRef ? [{ label: 'Order ref', value: input.orderRef }] : []),
    { label: 'Received', value: timestamp },
  ];
  const safeAdminUrl = input.adminUrl ? sanitizeEmailUrl(input.adminUrl) : null;
  const previewSnippet = input.message.replace(/\s+/g, ' ').trim().slice(0, 110);

  const html = renderEmailDocument({
    title: subject,
    preheader: `${input.reference} · ${safeName}: ${previewSnippet}`,
    headerTag: 'Customer inquiry',
    body: emailStack([
      emailEyebrow('Contact Us submission'),
      emailHeading('New message received'),
      emailParagraph(
        'A visitor submitted an inquiry through the storefront Contact Us form. Replying to this email addresses the sender directly via Reply-To.',
        { tone: 'muted', size: 'sm' },
      ),
      emailMetaGrid(metaRows),
      emailDivider(),
      emailQuote({ body: input.message, label: `Message from ${safeName}` }),
      safeAdminUrl
        ? emailButton({ label: 'Open in Admin Portal', href: safeAdminUrl })
        : null,
    ]),
    footerNote: 'Operational notification sent by Maevelle Contact Us.',
    ...(input.supportEmail?.trim() ? { supportEmail: input.supportEmail.trim() } : {}),
  }).html;

  const textLines = [
    `New Contact Us Inquiry (${input.reference})`,
    '',
    `Name: ${input.fullName}`,
    `Email: ${input.email}`,
    ...(input.topic ? [`Topic: ${input.topic}`] : []),
    ...(input.orderRef ? [`Order ref: ${input.orderRef}`] : []),
    `Received: ${timestamp}`,
    '',
    'Message:',
    input.message,
    ...(safeAdminUrl ? ['', `Open in Admin Portal: ${safeAdminUrl}`] : []),
  ];

  return { subject, html, text: textLines.join('\n') };
}

/**
 * Intentionally does NOT echo back the arbitrary submitted message body so the
 * public form cannot be abused to relay spam or phishing links to third parties.
 */
export function renderContactCustomerAckEmail(
  input: ContactCustomerAckEmailInput,
): RenderedContactEmail {
  const safeSubject = sanitizeEmailHeaderValue(input.subject).slice(0, 160);
  const subject = `${safeSubject} (${input.reference})`;
  const trackUrl = input.storefrontBaseUrl
    ? sanitizeEmailUrl(`${input.storefrontBaseUrl.replace(/\/+$/u, '')}/orders/track`)
    : null;
  const firstName = input.fullName.trim().split(/\s+/u)[0] || 'there';

  const html = renderEmailDocument({
    title: subject,
    preheader: `Inquiry ${input.reference} received. ${input.responseTimeLabel}`,
    headerTag: 'Customer care',
    body: emailStack([
      emailEyebrow('Inquiry received'),
      emailHeading(`Thank you, ${firstName}`),
      emailParagraph(input.body),
      emailCallout({
        title: `Reference: ${input.reference}`,
        body: input.responseTimeLabel,
        tone: 'info',
      }),
      trackUrl ? emailButton({ label: 'Track an Order', href: trackUrl, variant: 'secondary' }) : null,
      emailParagraph(
        'If you did not submit this inquiry, you can safely ignore this email.',
        { tone: 'subtle', size: 'sm' },
      ),
    ]),
    footerNote: 'You received this confirmation because an inquiry was submitted at Maevelle.',
    ...(input.supportEmail?.trim() ? { supportEmail: input.supportEmail.trim() } : {}),
  }).html;

  const textLines = [
    `Thank you, ${firstName}.`,
    '',
    input.body,
    '',
    `Reference: ${input.reference}`,
    input.responseTimeLabel,
    ...(trackUrl ? ['', `Track an Order: ${trackUrl}`] : []),
    '',
    'If you did not submit this inquiry, you can safely ignore this email.',
  ];

  return { subject, html, text: textLines.join('\n') };
}

export function renderContactStaffReplyEmail(
  input: ContactStaffReplyEmailInput,
): RenderedContactEmail {
  const safeSubject = sanitizeEmailHeaderValue(input.subject).slice(0, 180);
  const subject = safeSubject.includes(input.reference)
    ? safeSubject
    : `${safeSubject} (${input.reference})`;
  const contactUrl = input.storefrontBaseUrl
    ? sanitizeEmailUrl(`${input.storefrontBaseUrl.replace(/\/+$/u, '')}/contact`)
    : null;
  const firstName = input.fullName.trim().split(/\s+/u)[0] || 'there';

  const html = renderEmailDocument({
    title: subject,
    preheader: input.replyBody.replace(/\s+/g, ' ').trim().slice(0, 110),
    headerTag: 'Support reply',
    body: emailStack([
      emailEyebrow(`Inquiry ${input.reference}`),
      emailHeading(`Hello ${firstName}`),
      emailParagraph(input.replyBody),
      emailDivider(),
      emailParagraph(
        'Feel free to reply directly to this email if you need any further help.',
        { tone: 'muted', size: 'sm' },
      ),
      contactUrl ? emailButton({ label: 'Visit Contact Page', href: contactUrl, variant: 'secondary' }) : null,
    ]),
    footerNote: 'Sent by Maevelle Customer Care in reply to your inquiry.',
    ...(input.supportEmail?.trim() ? { supportEmail: input.supportEmail.trim() } : {}),
  }).html;

  const textLines = [
    `Hello ${firstName},`,
    '',
    input.replyBody,
    '',
    `Reference: ${input.reference}`,
    'Feel free to reply directly to this email if you need any further help.',
    ...(contactUrl ? ['', `Contact Page: ${contactUrl}`] : []),
  ];

  return { subject, html, text: textLines.join('\n') };
}
