import {
  emailAddressCard,
  emailButtonRow,
  emailCallout,
  emailEyebrow,
  emailHeading,
  emailMetaGrid,
  emailOrderItems,
  emailParagraph,
  emailSpacer,
  emailStack,
  emailTotalsTable,
  formatEmailDateTime,
  formatEmailMoney,
  renderEmailDocument,
  renderEmailText,
  sanitizeEmailUrl,
  stripUnsafeControlChars,
  textButton,
  textCallout,
  textKeyValue,
  textLineItemList,
  textSection,
  textTotals,
  type EmailMetaEntry,
  type EmailSemanticTone,
  type PlainTextTotalLine,
} from './email-ui/index.js';

export type TransactionalEmailTemplateKey =
  | 'order-received'
  | 'order-confirmed'
  | 'payment-confirmed'
  | 'order-shipped'
  | 'order-delivered'
  | 'order-cancelled'
  | 'refund-completed';

export interface TransactionalEmailItem {
  readonly title: string;
  readonly variant?: string | null;
  readonly quantity: string;
  readonly amount: string;
  readonly unitPrice?: string | null;
  readonly imageUrl?: string | null;
}

export interface TransactionalEmailModel {
  readonly customerName: string;
  readonly orderNumber: string;
  readonly currencyCode: string;
  readonly totalAmount: string;
  readonly subtotalAmount?: string | null;
  readonly discountAmount?: string | null;
  readonly deliveryAmount?: string | null;
  readonly taxAmount?: string | null;
  readonly orderDate?: string | Date | null;
  readonly paymentMethod?: string | null;
  readonly paymentStatusLabel?: string | null;
  readonly deliveryAddress?: string | null;
  readonly deliveryRecipientName?: string | null;
  readonly deliveryPhone?: string | null;
  readonly isGift?: boolean;
  readonly giftMessage?: string | null;
  readonly hidePricesOnParcel?: boolean;
  readonly courierName?: string | null;
  readonly trackingNumber?: string | null;
  readonly courierTrackingUrl?: string | null;
  readonly refundNumber?: string | null;
  readonly refundAmount?: string | null;
  readonly trackingUrl: string;
  readonly supportEmail: string;
  readonly storefrontUrl?: string | null;
  readonly environmentLabel?: string;
  readonly items?: readonly TransactionalEmailItem[];
}

export interface RenderedTransactionalEmail {
  readonly templateKey: TransactionalEmailTemplateKey;
  readonly templateVersion: number;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

/** Plain text controlled by an operator; markup and links stay in the trusted layout. */
export interface TransactionalEmailCopy {
  readonly subject: string;
  readonly heading: string;
  readonly message: string;
  readonly cta: string;
}

const version = 1;

const copy: Record<TransactionalEmailTemplateKey, TransactionalEmailCopy> = {
  'order-received': {
    subject: 'We received order {{orderNumber}}',
    heading: 'Thank you for your order',
    message: 'We have received your order and will let you know as soon as it is confirmed.',
    cta: 'Track order',
  },
  'order-confirmed': {
    subject: 'Order {{orderNumber}} is confirmed',
    heading: 'Your order is confirmed',
    message: 'We are carefully preparing your Maevelle order for delivery.',
    cta: 'View order status',
  },
  'payment-confirmed': {
    subject: 'Payment confirmed for order {{orderNumber}}',
    heading: 'Your payment is confirmed',
    message: 'We have recorded your payment successfully and moved your order forward.',
    cta: 'View order status',
  },
  'order-shipped': {
    subject: 'Order {{orderNumber}} is on the way',
    heading: 'Your order is on its way',
    message: 'Your parcel has been handed to our delivery partner and is moving through the network.',
    cta: 'Track delivery',
  },
  'order-delivered': {
    subject: 'Order {{orderNumber}} was delivered',
    heading: 'Your order has been delivered',
    message: 'We hope you love your Maevelle pieces. Thank you for shopping with us.',
    cta: 'View order',
  },
  'order-cancelled': {
    subject: 'Order {{orderNumber}} was cancelled',
    heading: 'Your order was cancelled',
    message: 'This order is no longer being prepared. Any applicable refund is handled separately.',
    cta: 'View order status',
  },
  'refund-completed': {
    subject: 'Refund completed for order {{orderNumber}}',
    heading: 'Your refund is complete',
    message: 'Maevelle has completed the refund recorded for this order.',
    cta: 'View order status',
  },
};

interface StageMeta {
  readonly eyebrow: string;
  readonly badgeLabel: string;
  readonly badgeTone: EmailSemanticTone;
  readonly preheader: (orderNumber: string, total: string, model: TransactionalEmailModel) => string;
  readonly callout?: (model: TransactionalEmailModel) => { tone: EmailSemanticTone; title: string; body: string } | undefined;
}

const stageMeta: Record<TransactionalEmailTemplateKey, StageMeta> = {
  'order-received': {
    eyebrow: 'Order received',
    badgeLabel: 'Received',
    badgeTone: 'info',
    preheader: (orderNumber, total) => `We received order ${orderNumber} (${total}). We will confirm it shortly.`,
  },
  'order-confirmed': {
    eyebrow: 'Order confirmed',
    badgeLabel: 'Confirmed',
    badgeTone: 'success',
    preheader: (orderNumber, total) => `Order ${orderNumber} (${total}) is confirmed and being prepared for dispatch.`,
  },
  'payment-confirmed': {
    eyebrow: 'Payment confirmed',
    badgeLabel: 'Paid',
    badgeTone: 'success',
    preheader: (orderNumber, total) => `Payment of ${total} for order ${orderNumber} has been verified.`,
  },
  'order-shipped': {
    eyebrow: 'Shipped',
    badgeLabel: 'In transit',
    badgeTone: 'brand',
    preheader: (orderNumber, _total, model) =>
      model.courierName
        ? `Order ${orderNumber} is on the way with ${model.courierName}.`
        : `Order ${orderNumber} has been handed over for delivery.`,
  },
  'order-delivered': {
    eyebrow: 'Delivered',
    badgeLabel: 'Delivered',
    badgeTone: 'success',
    preheader: (orderNumber) => `Order ${orderNumber} has been delivered. We hope you love your pieces.`,
  },
  'order-cancelled': {
    eyebrow: 'Order cancelled',
    badgeLabel: 'Cancelled',
    badgeTone: 'neutral',
    preheader: (orderNumber) => `Order ${orderNumber} has been cancelled. Any eligible refund is processed separately.`,
    callout: () => ({
      tone: 'warning',
      title: 'About refunds',
      body: 'If you already submitted a payment for this order, our team handles the refund separately and will notify you once it is complete.',
    }),
  },
  'refund-completed': {
    eyebrow: 'Refund completed',
    badgeLabel: 'Refunded',
    badgeTone: 'info',
    preheader: (orderNumber, total, model) =>
      model.refundAmount
        ? `Your refund of ${formatEmailMoney(model.refundAmount, { currencyCode: model.currencyCode })} for order ${orderNumber} is complete.`
        : `Your refund for order ${orderNumber} (${total}) is complete.`,
    callout: (model) =>
      model.refundAmount
        ? {
            tone: 'success',
            title: model.refundNumber ? `Refund ${model.refundNumber}` : 'Refund settled',
            body: `Amount refunded: ${formatEmailMoney(model.refundAmount, { currencyCode: model.currencyCode })}. Depending on your bank or mobile wallet, it may take a short time to reflect on your statement.`,
          }
        : undefined,
  },
};

function formatPaymentMethod(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  switch (raw.trim().toUpperCase()) {
    case 'COD':
      return 'Cash on Delivery';
    case 'BKASH_MANUAL':
      return 'bKash';
    case 'NAGAD_MANUAL':
      return 'Nagad';
    default:
      return raw.trim().replaceAll('_', ' ');
  }
}

function subject(template: string, orderNumber: string): string {
  return `Maevelle: ${template.replaceAll('{{orderNumber}}', orderNumber)}`;
}

export function getTransactionalEmailCopy(
  templateKey: TransactionalEmailTemplateKey,
): TransactionalEmailCopy {
  return { ...copy[templateKey] };
}

export function validateTransactionalEmailCopy(value: TransactionalEmailCopy): void {
  for (const [field, maxLength] of [
    ['subject', 180],
    ['heading', 160],
    ['message', 2000],
    ['cta', 80],
  ] as const) {
    const text = value[field];
    if (typeof text !== 'string' || !text.trim() || text.length > maxLength)
      throw new Error(`${field} must contain between 1 and ${maxLength} characters.`);
    if (stripUnsafeControlChars(text) !== text)
      throw new Error(`${field} contains an unsupported control character.`);
    if (/[\r\n]/.test(text) && field !== 'message')
      throw new Error(`${field} must be a single line.`);
    const withoutAllowedVariables =
      field === 'subject' ? text.replaceAll('{{orderNumber}}', '') : text;
    if (/[{}]/.test(withoutAllowedVariables))
      throw new Error(`${field} contains an unsupported variable.`);
  }
}

export function listTransactionalEmailTemplates() {
  return (Object.keys(copy) as TransactionalEmailTemplateKey[]).map((key) => ({
    key,
    version,
    subject: copy[key].subject,
    description: copy[key].message,
  }));
}

export function isTransactionalEmailTemplateKey(
  value: string,
): value is TransactionalEmailTemplateKey {
  return Object.hasOwn(copy, value);
}

export function renderTransactionalEmail(
  templateKey: TransactionalEmailTemplateKey,
  model: TransactionalEmailModel,
  published?: { readonly copy: TransactionalEmailCopy; readonly version: number },
): RenderedTransactionalEmail {
  const template = published?.copy ?? copy[templateKey];
  if (published) validateTransactionalEmailCopy(template);

  const stage = stageMeta[templateKey];
  const customerName = model.customerName.trim() || 'Customer';
  const formattedTotal = formatEmailMoney(model.totalAmount, { currencyCode: model.currencyCode });
  const renderedSubject = subject(template.subject, model.orderNumber);
  const paymentMethodLabel = formatPaymentMethod(model.paymentMethod);
  const formattedOrderDate = model.orderDate
    ? formatEmailDateTime(model.orderDate, { style: 'datetime' })
    : null;
  const effectivePaymentStatusText =
    templateKey === 'payment-confirmed'
      ? 'Paid'
      : templateKey === 'refund-completed'
        ? 'Refunded'
        : model.paymentStatusLabel?.trim() || null;

  const metaEntries: EmailMetaEntry[] = [
    {
      label: 'Order number',
      value: model.orderNumber,
      monospace: true,
    },
    ...(formattedOrderDate
      ? [{ label: 'Placed on', value: formattedOrderDate }]
      : [{ label: 'Order total', value: formattedTotal }]),
  ];
  if (paymentMethodLabel) {
    metaEntries.push({
      label: 'Payment',
      value:
        effectivePaymentStatusText && !formattedOrderDate
          ? `${paymentMethodLabel} · ${effectivePaymentStatusText}`
          : paymentMethodLabel,
    });
  }
  if (model.courierName?.trim() || model.trackingNumber?.trim()) {
    metaEntries.push({
      label: 'Delivery partner',
      value: [model.courierName?.trim(), model.trackingNumber?.trim()].filter(Boolean).join(' · '),
      monospace: Boolean(model.trackingNumber?.trim() && !model.courierName?.trim()),
    });
  }
  if (templateKey === 'refund-completed' && model.refundNumber?.trim()) {
    metaEntries.push({
      label: 'Refund reference',
      value: model.refundNumber.trim(),
      monospace: true,
    });
  }

  const stageCallout = stage.callout?.(model);
  const giftNoteText = model.giftMessage ? stripUnsafeControlChars(model.giftMessage).trim() : '';
  const giftCallout =
    model.isGift && (templateKey === 'order-received' || templateKey === 'order-confirmed')
      ? {
          tone: 'brand' as const,
          title: model.hidePricesOnParcel
            ? 'Gift order — prices hidden on parcel'
            : 'Gift order',
          body: [
            model.deliveryRecipientName
              ? `Delivering to ${model.deliveryRecipientName}. This receipt is emailed only to you.`
              : 'This receipt is emailed only to you.',
            giftNoteText ? `Gift note: "${giftNoteText}"` : null,
          ]
            .filter(Boolean)
            .join(' '),
        }
      : null;
  const safeCourierUrl = sanitizeEmailUrl(model.courierTrackingUrl);
  const ctaButtons = [
    { label: template.cta, href: model.trackingUrl, variant: 'primary' as const },
    ...(templateKey === 'order-shipped' && safeCourierUrl
      ? [{ label: 'Courier tracking', href: safeCourierUrl, variant: 'outline' as const }]
      : []),
  ];

  const hasFinancialBreakdown =
    model.subtotalAmount != null ||
    model.deliveryAmount != null ||
    model.discountAmount != null ||
    model.taxAmount != null;

  const items = model.items ?? [];
  const body = emailStack([
    emailEyebrow(stage.eyebrow),
    emailHeading(template.heading),
    emailParagraph(`Hello ${customerName},`, { marginBottomPx: 10 }),
    emailParagraph(template.message, { tone: 'muted', marginBottomPx: 28 }),
    stageCallout
      ? emailStack([
          emailCallout({
            tone: stageCallout.tone,
            title: stageCallout.title,
            body: stageCallout.body,
          }),
          emailSpacer(28),
        ])
      : null,
    giftCallout
      ? emailStack([
          emailCallout({
            tone: giftCallout.tone,
            title: giftCallout.title,
            body: giftCallout.body,
          }),
          emailSpacer(28),
        ])
      : null,
    emailMetaGrid(metaEntries),
    items.length > 0
      ? emailStack([
          emailSpacer(28),
          emailOrderItems(items, {
            sectionTitle: items.length === 1 ? 'Your piece' : 'Your pieces',
            currencyCode: model.currencyCode,
          }),
        ])
      : emailSpacer(20),
    hasFinancialBreakdown || items.length > 0
      ? emailStack([
          emailSpacer(items.length > 0 ? 8 : 0),
          emailTotalsTable({
            currencyCode: model.currencyCode,
            ...(model.subtotalAmount != null ? { subtotal: model.subtotalAmount } : {}),
            ...(model.deliveryAmount != null ? { shipping: model.deliveryAmount } : {}),
            ...(model.discountAmount != null ? { discount: model.discountAmount } : {}),
            ...(model.taxAmount != null ? { tax: model.taxAmount } : {}),
            total: model.totalAmount,
            ...(paymentMethodLabel ? { paymentMethod: paymentMethodLabel } : {}),
            ...(effectivePaymentStatusText ? { paymentStatusText: effectivePaymentStatusText } : {}),
          }),
        ])
      : null,
    model.deliveryAddress?.trim()
      ? emailStack([
          emailSpacer(28),
          emailAddressCard({
            title: 'Delivery address',
            ...(model.deliveryRecipientName?.trim()
              ? { recipientName: model.deliveryRecipientName }
              : {}),
            address: model.deliveryAddress,
            ...(model.deliveryPhone?.trim() ? { phone: model.deliveryPhone } : {}),
          }),
        ])
      : null,
    emailButtonRow(ctaButtons, { marginY: 32 }),
  ]);

  const textTotalsLines: PlainTextTotalLine[] = [];
  if (model.subtotalAmount != null) {
    textTotalsLines.push({
      label: 'Subtotal',
      amount: model.subtotalAmount,
      currencyCode: model.currencyCode,
    });
  }
  if (model.deliveryAmount != null) {
    textTotalsLines.push({
      label: 'Delivery fee',
      amount: model.deliveryAmount,
      currencyCode: model.currencyCode,
    });
  }
  if (model.discountAmount != null && Number(model.discountAmount) !== 0) {
    textTotalsLines.push({
      label: 'Discount',
      amount: model.discountAmount,
      currencyCode: model.currencyCode,
      negate: true,
    });
  }
  if (model.taxAmount != null && Number(model.taxAmount) !== 0) {
    textTotalsLines.push({
      label: 'Tax',
      amount: model.taxAmount,
      currencyCode: model.currencyCode,
    });
  }
  textTotalsLines.push({
    label: 'Total',
    amount: model.totalAmount,
    currencyCode: model.currencyCode,
    emphasis: 'total',
  });

  const text = renderEmailText({
    ...(model.environmentLabel ? { environmentLabel: model.environmentLabel } : {}),
    eyebrow: stage.eyebrow,
    body: [
      `Hello ${customerName},`,
      template.heading,
      template.message,
      stageCallout ? textCallout(stageCallout.title, stageCallout.body) : null,
      giftCallout ? textCallout(giftCallout.title, giftCallout.body) : null,
      textKeyValue([
        { label: 'Order', value: model.orderNumber },
        { label: 'Placed on', value: formattedOrderDate },
        { label: 'Payment', value: paymentMethodLabel },
        { label: 'Courier', value: model.courierName },
        { label: 'Tracking number', value: model.trackingNumber },
        { label: 'Refund reference', value: model.refundNumber },
      ]),
      items.length > 0 ? textSection('Items', [textLineItemList(items, model.currencyCode)]) : null,
      textTotals(textTotalsLines),
      model.deliveryAddress?.trim()
        ? textSection('Delivery address', [
            model.deliveryRecipientName,
            model.deliveryAddress,
            model.deliveryPhone,
          ])
        : null,
      textButton(template.cta, model.trackingUrl),
      templateKey === 'order-shipped' && safeCourierUrl
        ? textButton('Courier tracking', safeCourierUrl)
        : null,
    ],
    footerNote: `This is a transactional message about order ${model.orderNumber}.`,
    supportEmail: model.supportEmail,
    ...(model.storefrontUrl ? { storefrontUrl: model.storefrontUrl } : {}),
  });

  const doc = renderEmailDocument({
    title: renderedSubject,
    preheader: stage.preheader(model.orderNumber, formattedTotal, model),
    headerTag: stage.eyebrow,
    ...(model.environmentLabel ? { environmentLabel: model.environmentLabel } : {}),
    body,
    text,
    footerNote: `This is a transactional message about order ${model.orderNumber}.`,
    supportEmail: model.supportEmail,
    ...(model.storefrontUrl ? { storefrontUrl: model.storefrontUrl } : {}),
  });

  return {
    templateKey,
    templateVersion: published?.version ?? version,
    subject: renderedSubject,
    html: doc.html,
    text: doc.text,
  };
}
