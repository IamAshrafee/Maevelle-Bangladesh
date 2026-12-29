import {
  emailButtonRow,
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
  sanitizeEmailUrl,
  textButton,
  textCallout,
  textKeyValue,
} from './email-ui/index.js';

export const returnRequestEmailTemplate = {
  key: 'return-request-submitted',
  version: 1,
  subject: 'Return request received for order {{orderNumber}}',
  description: 'Confirms receipt of a customer-submitted return or exchange request.',
};

export interface ReturnRequestEmailModel {
  readonly customerName: string;
  readonly orderNumber: string;
  readonly returnNumber: string;
  readonly preferredResolution: 'EXCHANGE' | 'REFUND' | 'STORE_CREDIT';
  readonly reasonLabel: string;
  readonly customerNote?: string | null;
  readonly isGift?: boolean;
  readonly orderUrl: string;
  readonly supportEmail: string;
  readonly storefrontUrl?: string | null;
  readonly submittedAt?: string | Date | null;
  readonly environmentLabel?: string;
}

const resolutionLabel: Record<ReturnRequestEmailModel['preferredResolution'], string> = {
  EXCHANGE: 'Size / item exchange',
  REFUND: 'Refund',
  STORE_CREDIT: 'Store credit',
};

export function renderReturnRequestSubmittedEmail(model: ReturnRequestEmailModel) {
  const safeOrderUrl = sanitizeEmailUrl(model.orderUrl);
  const customerName = model.customerName.trim() || 'Customer';
  const note = model.customerNote?.trim() || null;
  const submittedLabel = model.submittedAt
    ? formatEmailDateTime(model.submittedAt, { style: 'datetime' })
    : null;
  const subject = `Return request ${model.returnNumber} received`;
  const preheader = `We received your return/exchange request ${model.returnNumber} for order ${model.orderNumber}.`;

  const body = emailStack([
    emailEyebrow('Return & exchange request'),
    emailHeading('We received your request'),
    emailParagraph(
      `Hi ${customerName}, our team has received your ${resolutionLabel[model.preferredResolution].toLowerCase()} request for order ${model.orderNumber}. We will review it shortly and share pickup or courier instructions.`,
      { tone: 'muted', marginBottomPx: 20 },
    ),
    emailMetaGrid([
      { label: 'Return reference', value: model.returnNumber, monospace: true },
      { label: 'Order number', value: model.orderNumber, monospace: true },
      { label: 'Preferred resolution', value: resolutionLabel[model.preferredResolution] },
      { label: 'Reason', value: model.reasonLabel },
      ...(submittedLabel ? [{ label: 'Submitted', value: submittedLabel }] : []),
    ]),
    model.isGift
      ? emailStack([
          emailSpacer(16),
          emailCallout({
            tone: 'warning',
            title: 'Gift order pickup note',
            body: 'Because this was a gift order, courier pickup coordinates with the recipient delivery address. Please confirm pickup timing with them before handover.',
          }),
        ])
      : null,
    note
      ? emailStack([
          emailSpacer(16),
          emailCallout({
            tone: 'neutral',
            title: 'Your note',
            body: note,
          }),
        ])
      : null,
    safeOrderUrl
      ? emailButtonRow([{ label: 'View order & return status', href: safeOrderUrl }], {
          marginY: 24,
        })
      : null,
    emailSpacer(8),
    emailParagraph(
      'You can cancel this request from your order page anytime before our team approves it.',
      { tone: 'muted', marginBottomPx: 0 },
    ),
  ]);

  const text = renderEmailText({
    ...(model.environmentLabel ? { environmentLabel: model.environmentLabel } : {}),
    eyebrow: 'Return & exchange request',
    body: [
      `Hello ${customerName},`,
      'We received your request',
      `Our team has received your ${resolutionLabel[model.preferredResolution].toLowerCase()} request for order ${model.orderNumber}. We will review it shortly and share pickup or courier instructions.`,
      textKeyValue([
        { label: 'Return reference', value: model.returnNumber },
        { label: 'Order number', value: model.orderNumber },
        { label: 'Preferred resolution', value: resolutionLabel[model.preferredResolution] },
        { label: 'Reason', value: model.reasonLabel },
        ...(submittedLabel ? [{ label: 'Submitted', value: submittedLabel }] : []),
      ]),
      model.isGift
        ? textCallout(
            'Gift order pickup note',
            'Because this was a gift order, courier pickup coordinates with the recipient delivery address. Please confirm pickup timing with them before handover.',
          )
        : null,
      note ? textCallout('Your note', note) : null,
      safeOrderUrl ? textButton('View order & return status', safeOrderUrl) : null,
      'You can cancel this request from your order page anytime before our team approves it.',
    ],
    footerNote: `This is a transactional message about order ${model.orderNumber}.`,
    supportEmail: model.supportEmail,
    ...(model.storefrontUrl ? { storefrontUrl: model.storefrontUrl } : {}),
  });

  const doc = renderEmailDocument({
    title: subject,
    preheader,
    headerTag: 'Return & exchange',
    ...(model.environmentLabel ? { environmentLabel: model.environmentLabel } : {}),
    body,
    text,
    footerNote: `This is a transactional message about order ${model.orderNumber}.`,
    supportEmail: model.supportEmail,
    ...(model.storefrontUrl ? { storefrontUrl: model.storefrontUrl } : {}),
  });

  return {
    templateKey: returnRequestEmailTemplate.key,
    templateVersion: returnRequestEmailTemplate.version,
    subject,
    html: doc.html,
    text: doc.text,
  };
}
