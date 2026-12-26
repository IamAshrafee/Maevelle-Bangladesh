import {
  emailCallout,
  emailEyebrow,
  emailHeading,
  emailMetaGrid,
  emailParagraph,
  emailSpacer,
  emailStack,
  formatEmailDateTime,
  renderEmailDocument,
  renderEmailText,
  textCallout,
  textKeyValue,
} from './email-ui/index.js';
import { securityEmailCopy } from './security-email-copy.js';
import type { TransactionalEmailCopy } from './email-templates.js';

export const staffSecurityNoticeTemplate = {
  key: 'staff-security-notice',
  version: 1,
  subject: 'Staff security notice',
  description: 'Common layout for staff account and access security notices.',
};

export interface StaffSecurityNoticeOptions {
  readonly occurredAt?: string | Date | null;
  readonly organizationName?: string | null;
}

export function renderStaffSecurityNotice(
  eventSubject: string,
  eventBody: string,
  copy?: TransactionalEmailCopy,
  options?: StaffSecurityNoticeOptions,
) {
  const template = copy ?? securityEmailCopy('staff-security-notice');
  const warning =
    'If you did not expect this change, contact your organization owner immediately.';
  const formattedTime = options?.occurredAt
    ? formatEmailDateTime(options.occurredAt, { style: 'datetime' })
    : null;

  const metaEntries = [
    ...(options?.organizationName?.trim()
      ? [{ label: 'Organization', value: options.organizationName.trim() }]
      : []),
    ...(formattedTime ? [{ label: 'Recorded at', value: formattedTime }] : []),
  ];

  const body = emailStack([
    emailEyebrow('Security alert'),
    emailHeading(template.heading),
    emailParagraph(template.message, { tone: 'muted', marginBottomPx: 18 }),
    emailCallout({
      tone: 'info',
      title: eventSubject,
      body: eventBody,
    }),
    metaEntries.length > 0 ? emailStack([emailSpacer(16), emailMetaGrid(metaEntries)]) : null,
    emailSpacer(18),
    emailCallout({
      tone: 'warning',
      title: 'Unexpected activity?',
      body: warning,
    }),
  ]);

  const text = renderEmailText({
    eyebrow: 'Security alert',
    body: [
      template.heading,
      template.message,
      textCallout(eventSubject, eventBody),
      metaEntries.length > 0
        ? textKeyValue(metaEntries.map((entry) => ({ label: entry.label, value: entry.value })))
        : null,
      textCallout('Unexpected activity?', warning),
    ],
    footerNote: 'This is a mandatory security notice for your Maevelle administrator account.',
  });

  const doc = renderEmailDocument({
    title: eventSubject,
    preheader: eventBody.replace(/\s+/g, ' ').trim().slice(0, 110),
    headerTag: 'Security alert',
    body,
    text,
    footerNote: 'This is a mandatory security notice for your Maevelle administrator account.',
  });

  return { subject: eventSubject, text: doc.text, html: doc.html };
}
