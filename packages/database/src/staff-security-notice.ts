import { securityEmailCopy } from './security-email-copy.js';
import type { TransactionalEmailCopy } from './email-templates.js';

export const staffSecurityNoticeTemplate = { key: 'staff-security-notice', version: 1,
  subject: 'Staff security notice', description: 'Common layout for staff account and access security notices.' };

export function renderStaffSecurityNotice(eventSubject: string, eventBody: string, copy?: TransactionalEmailCopy) {
  const template = copy ?? securityEmailCopy('staff-security-notice');
  const warning = 'If you did not expect this change, contact your organization owner immediately.';
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  return { subject: eventSubject, text: `${template.heading}\n\n${template.message}\n\n${eventBody}\n\n${warning}`,
    html: `<h1>${escape(template.heading)}</h1><p>${escape(template.message)}</p><p>${escape(eventBody)}</p><p>${warning}</p>` };
}
