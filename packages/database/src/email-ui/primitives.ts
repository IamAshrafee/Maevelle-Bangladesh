/**
 * Luxury, inbox-resilient HTML email primitives grounded in Maevelle's
 * storefront design tokens. Every primitive accepts untrusted strings safely
 * (escaping automatically) and returns branded {@link SafeHtml}.
 */

import { formatEmailMoney, formatEmailQuantity } from './format.js';
import {
  escapeHtml,
  safeHtml,
  sanitizeEmailImageUrl,
  sanitizeEmailUrl,
  stripUnsafeControlChars,
  toSafeHtml,
  toSafeHtmlParagraph,
  type EmailContent,
  type SafeHtml,
} from './security.js';
import {
  EMAIL_FONTS,
  EMAIL_LAYOUT,
  EMAIL_LIGHT_COLORS,
  EMAIL_RADII,
  type EmailSemanticTone,
} from './tokens.js';

const c = EMAIL_LIGHT_COLORS;

/** Vertical rhythm helper using explicit spacing table rows for Outlook stability. */
export function emailSpacer(heightPx: number): SafeHtml {
  const safeHeight = Math.max(0, Math.min(120, Math.round(heightPx)));
  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="height:${safeHeight}px;line-height:${safeHeight}px;font-size:1px;">&nbsp;</td></tr></table>`,
  );
}

/** Composes multiple SafeHtml fragments with optional vertical spacing between them. */
export function emailStack(
  fragments: readonly (SafeHtml | null | undefined | false)[],
  gapPx = 0,
): SafeHtml {
  const valid = fragments.filter((f): f is SafeHtml => Boolean(f));
  if (valid.length === 0) return safeHtml('');
  if (gapPx <= 0) return safeHtml(valid.map((f) => f.html).join(''));
  const spacer = emailSpacer(gapPx).html;
  return safeHtml(valid.map((f) => f.html).join(spacer));
}

/** Uppercase category eyebrow above a heading (e.g. `ORDER UPDATE`, `ACCOUNT SECURITY`). */
export function emailEyebrow(text: string): SafeHtml {
  return safeHtml(
    `<p class="mv-link" style="margin:0 0 10px 0;font-family:${EMAIL_FONTS.sans};font-size:11px;line-height:16px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${c.primaryLink};">${escapeHtml(stripUnsafeControlChars(text))}</p>`,
  );
}

export interface EmailHeadingOptions {
  readonly as?: 'h1' | 'h2';
  readonly size?: 'lg' | 'md';
  readonly marginBottomPx?: number;
}

/** Editorial serif heading paired with storefront Playfair Display / Georgia stack. */
export function emailHeading(text: string, options: EmailHeadingOptions = {}): SafeHtml {
  const tag = options.as ?? 'h1';
  const isLg = (options.size ?? (tag === 'h1' ? 'lg' : 'md')) === 'lg';
  const fontSize = isLg ? 28 : 20;
  const lineHeight = isLg ? 34 : 26;
  const mb = options.marginBottomPx ?? (isLg ? 14 : 10);
  return safeHtml(
    `<${tag} class="mv-ink ${isLg ? 'mv-heading-lg' : ''}" style="margin:0 0 ${mb}px 0;font-family:${EMAIL_FONTS.serif};font-size:${fontSize}px;line-height:${lineHeight}px;font-weight:600;letter-spacing:-0.015em;color:${c.ink};">${escapeHtml(stripUnsafeControlChars(text))}</${tag}>`,
  );
}

export interface EmailParagraphOptions {
  readonly tone?: 'default' | 'muted' | 'subtle';
  readonly size?: 'md' | 'sm';
  readonly align?: 'left' | 'center' | 'right';
  readonly marginBottomPx?: number;
  readonly strong?: boolean;
}

/** Body copy primitive with safe escaping and newline-to-`<br>` conversion. */
export function emailParagraph(
  content: EmailContent,
  options: EmailParagraphOptions = {},
): SafeHtml {
  const tone = options.tone ?? 'default';
  const size = options.size ?? 'md';
  const align = options.align ?? 'left';
  const mb = options.marginBottomPx ?? 16;
  const color = tone === 'muted' ? c.inkMuted : tone === 'subtle' ? c.inkSubtle : c.ink;
  const colorClass = tone === 'muted' ? 'mv-muted' : tone === 'subtle' ? 'mv-subtle' : 'mv-ink';
  const fontSize = size === 'sm' ? 13 : 15;
  const lineHeight = size === 'sm' ? 20 : 24;
  const weight = options.strong ? '600' : '400';

  return safeHtml(
    `<p class="${colorClass}" style="margin:0 0 ${mb}px 0;font-family:${EMAIL_FONTS.sans};font-size:${fontSize}px;line-height:${lineHeight}px;font-weight:${weight};color:${color};text-align:${align};">${toSafeHtmlParagraph(content).html}</p>`,
  );
}

/** Crisp horizontal hairline divider matching storefront subtle/default borders. */
export function emailDivider(options: { readonly subtle?: boolean; readonly marginY?: number } = {}): SafeHtml {
  const subtle = options.subtle ?? true;
  const my = options.marginY ?? 24;
  const borderColor = subtle ? c.borderSubtle : c.border;
  const borderClass = subtle ? 'mv-border-subtle' : 'mv-border';
  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding-top:${my}px;padding-bottom:${my}px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="${borderClass}" style="border-top:1px solid ${borderColor};font-size:1px;line-height:1px;height:1px;">&nbsp;</td></tr></table></td></tr></table>`,
  );
}

/** Calm pill badge matching Maevelle storefront status tokens. */
export function emailBadge(label: string, tone: EmailSemanticTone = 'neutral'): SafeHtml {
  const palette = c.tones[tone];
  return safeHtml(
    `<span class="mv-t-${tone}-bg mv-t-${tone}-fg" style="display:inline-block;padding:4px 10px;background-color:${palette.bg};border:1px solid ${palette.border};border-radius:${EMAIL_RADII.pill};font-family:${EMAIL_FONTS.sansCompact};font-size:11px;line-height:14px;font-weight:700;letter-spacing:0.03em;text-transform:uppercase;color:${palette.fg};white-space:nowrap;">${escapeHtml(stripUnsafeControlChars(label))}</span>`,
  );
}

export interface EmailButtonOptions {
  readonly label: string;
  readonly href: string;
  readonly variant?: 'primary' | 'secondary' | 'outline';
  readonly fullWidthOnMobile?: boolean;
  readonly align?: 'left' | 'center';
}

/**
 * Bulletproof, accessible CTA button using Mark Robbins' conditional-padding
 * pattern (`mso-padding-alt` + MSO inline letter-space shims). Avoids VML
 * duplication glitches in New Outlook (WebView2) while keeping full visual
 * padding and a 46px touch target across Classic Outlook, Gmail, and Apple Mail.
 */
export function emailButton(options: EmailButtonOptions): SafeHtml {
  const safeHref = sanitizeEmailUrl(options.href);
  const label = escapeHtml(stripUnsafeControlChars(options.label));
  if (!safeHref) {
    return emailParagraph(options.label, { tone: 'muted', strong: true, marginBottomPx: 0 });
  }

  const variant = options.variant ?? 'primary';
  const align = options.align ?? 'left';
  const fullMobileClass = options.fullWidthOnMobile === false ? '' : ' mv-btn-full';
  const isPrimary = variant === 'primary';
  const isOutline = variant === 'outline';

  const bgColor = isPrimary ? c.primary : isOutline ? c.surface : c.surfaceMuted;
  const bgImage = isPrimary
    ? `background-image:linear-gradient(${c.primary},${c.primaryGradientEnd});`
    : '';
  const textColor = isPrimary ? c.primaryText : isOutline ? c.ink : c.primaryLink;
  const borderColor = isPrimary ? c.primary : isOutline ? c.borderStrong : c.border;
  const buttonClass = isPrimary
    ? `mv-btn-primary${fullMobileClass}`
    : isOutline
      ? `mv-btn-outline${fullMobileClass}`
      : `mv-btn-secondary${fullMobileClass}`;

  const safeHrefAttr = escapeHtml(safeHref);
  // MSO padding-alt uses pt/px cleanly; inline zero-font-size shims preserve horizontal padding
  // and vertical breathing room inside Word-engine Classic Outlook without VML duplication.
  return safeHtml(
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="${align}" class="${fullMobileClass.trim()}" style="margin:0;"><tr><td align="center" style="border-radius:${EMAIL_RADII.md};background-color:${bgColor};${bgImage}"><a href="${safeHrefAttr}" class="${buttonClass}" style="display:inline-block;padding-top:13px;padding-right:26px;padding-bottom:13px;padding-left:26px;font-family:${EMAIL_FONTS.sans};font-size:15px;line-height:20px;font-weight:600;color:${textColor};text-decoration:none;text-align:center;border:1px solid ${borderColor};border-radius:${EMAIL_RADII.md};background-color:${bgColor};${bgImage}mso-padding-alt:0px;text-underline-color:${bgColor};"><!--[if mso]><i style="mso-font-width:150%;mso-text-raise:19pt;" hidden>&emsp;</i><span style="mso-text-raise:10pt;"><![endif]-->${label}<!--[if mso]></span><i style="mso-font-width:150%;" hidden>&emsp;&#8203;</i><![endif]--></a></td></tr></table>`,
  );
}

/** Renders one or more CTA buttons horizontally with clean spacing. */
export function emailButtonRow(
  buttons: readonly EmailButtonOptions[],
  options: { readonly align?: 'left' | 'center'; readonly marginY?: number } = {},
): SafeHtml {
  if (buttons.length === 0) return safeHtml('');
  const align = options.align ?? 'left';
  const my = options.marginY ?? 24;
  const cells = buttons
    .map(
      (btn, idx) =>
        `<td class="mv-btn-cell" style="${idx > 0 ? 'padding-left:12px;' : ''}padding-bottom:8px;vertical-align:top;">${emailButton(btn).html}</td>`,
    )
    .join('');

  return safeHtml(
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%"><tr><td align="${align}" style="padding-top:${my}px;padding-bottom:${Math.max(0, my - 8)}px;"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>${cells}</tr></table></td></tr></table>`,
  );
}

/** Graceful plain-URL copy fallback block for auth magic links and team invitations. */
export function emailFallbackUrl(
  rawUrl: string,
  label = 'If the button does not work, copy and paste this link into your browser:',
): SafeHtml {
  const safeHref = sanitizeEmailUrl(rawUrl);
  if (!safeHref) return safeHtml('');
  const escaped = escapeHtml(safeHref);
  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-surface-low mv-border-subtle" style="padding-top:14px;padding-right:16px;padding-bottom:14px;padding-left:16px;background-color:${c.surfaceLow};border:1px solid ${c.borderSubtle};border-radius:${EMAIL_RADII.md};"><p class="mv-subtle" style="margin:0 0 6px 0;font-family:${EMAIL_FONTS.sans};font-size:12px;line-height:18px;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(label))}</p><p style="margin:0;font-family:${EMAIL_FONTS.mono};font-size:12px;line-height:18px;word-break:break-all;overflow-wrap:anywhere;"><a href="${escaped}" class="mv-link" style="color:${c.primaryLink};text-decoration:underline;word-break:break-all;">${escaped}</a></p></td></tr></table>`,
  );
}

export interface EmailMetaEntry {
  readonly label: string;
  readonly value: string;
  readonly badge?: { readonly label: string; readonly tone?: EmailSemanticTone };
  readonly monospace?: boolean;
}

/** Clean two-column key-value summary grid (Order #, Order Date, Payment Method, etc.). */
export function emailMetaGrid(entries: readonly EmailMetaEntry[]): SafeHtml {
  if (entries.length === 0) return safeHtml('');
  const rows: string[] = [];
  for (let i = 0; i < entries.length; i += 2) {
    const left = entries[i]!;
    const right = entries[i + 1];
    const renderCell = (entry: EmailMetaEntry, align: 'left' | 'right') => {
      const valueStyle = entry.monospace
        ? `font-family:${EMAIL_FONTS.mono};font-size:14px;font-variant-numeric:tabular-nums;`
        : `font-family:${EMAIL_FONTS.sans};font-size:14px;font-variant-numeric:tabular-nums;`;
      const badgeHtml = entry.badge
        ? `<div style="margin-top:6px;">${emailBadge(entry.badge.label, entry.badge.tone).html}</div>`
        : '';
      return `<td width="50%" valign="top" class="mv-stack-col" style="padding-top:10px;padding-bottom:10px;${align === 'right' ? 'padding-left:12px;' : 'padding-right:12px;'}text-align:${align};"><p class="mv-subtle" style="margin:0 0 4px 0;font-family:${EMAIL_FONTS.sans};font-size:11px;line-height:14px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(entry.label))}</p><p class="mv-ink" style="margin:0;${valueStyle}line-height:20px;font-weight:600;color:${c.ink};overflow-wrap:anywhere;">${escapeHtml(stripUnsafeControlChars(entry.value))}</p>${badgeHtml}</td>`;
    };

    rows.push(
      `<tr>${renderCell(left, 'left')}${right ? renderCell(right, 'right') : '<td width="50%">&nbsp;</td>'}</tr>`,
    );
  }

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="mv-surface-low mv-border-subtle" style="background-color:${c.surfaceLow};border:1px solid ${c.borderSubtle};border-radius:${EMAIL_RADII.md};"><tr><td style="padding-top:8px;padding-right:18px;padding-bottom:8px;padding-left:18px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows.join('')}</table></td></tr></table>`,
  );
}

export interface EmailOrderItem {
  readonly title: string;
  readonly variant?: string | null;
  readonly quantity: string | number;
  readonly amount: string | number;
  readonly unitPrice?: string | number | null;
  readonly imageUrl?: string | null;
  readonly imageAlt?: string | null;
}

export interface EmailOrderItemsOptions {
  readonly currencyCode?: string | null;
  readonly sectionTitle?: string;
  readonly allowHttpImages?: boolean;
}

/**
 * Luxury order line-item table with optional retina-ready product thumbnails
 * (gracefully omitted when unavailable), variant metadata, clean quantity,
 * and right-aligned tabular-nums pricing.
 */
export function emailOrderItems(
  items: readonly EmailOrderItem[],
  options: EmailOrderItemsOptions = {},
): SafeHtml {
  if (items.length === 0) return safeHtml('');
  const currencyCode = options.currencyCode ?? 'BDT';
  const titleHtml = options.sectionTitle
    ? `<p class="mv-subtle" style="margin:0 0 10px 0;font-family:${EMAIL_FONTS.sans};font-size:11px;line-height:14px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(options.sectionTitle))}</p>`
    : '';

  const rows = items
    .map((item, index) => {
      const safeImg = sanitizeEmailImageUrl(item.imageUrl, {
        allowHttp: options.allowHttpImages ?? false,
      });
      const borderTop = index === 0 ? '' : `border-top:1px solid ${c.borderSubtle};`;
      const borderClass = index === 0 ? '' : 'mv-border-subtle';
      const thumbCell = safeImg
        ? `<td width="64" valign="top" class="${borderClass}" style="padding:12px 12px 12px 0;${borderTop}"><img src="${escapeHtml(safeImg)}" alt="${escapeHtml(stripUnsafeControlChars(item.imageAlt ?? item.title))}" width="56" height="70" style="display:block;width:56px;height:70px;object-fit:cover;border-radius:${EMAIL_RADII.sm};border:1px solid ${c.borderSubtle};background-color:${c.surfaceLow};" /></td>`
        : '';
      const variantHtml = item.variant?.trim()
        ? `<div class="mv-muted" style="font-size:13px;line-height:18px;color:${c.inkMuted};">${escapeHtml(stripUnsafeControlChars(item.variant))}</div>`
        : '';
      const qtyText = formatEmailQuantity(item.quantity);
      const unitHtml =
        item.unitPrice != null
          ? ` &middot; ${escapeHtml(formatEmailMoney(item.unitPrice, { currencyCode }))} each`
          : '';
      const priceText = escapeHtml(formatEmailMoney(item.amount, { currencyCode }));

      return `<tr>${thumbCell}<td valign="top" class="${borderClass}" style="padding:12px 12px 12px 0;${borderTop}"><div class="mv-ink" style="font-size:14px;line-height:20px;font-weight:600;color:${c.ink};">${escapeHtml(stripUnsafeControlChars(item.title))}</div>${variantHtml}<div class="mv-subtle" style="font-size:12px;line-height:16px;color:${c.inkSubtle};font-variant-numeric:tabular-nums;">Qty ${escapeHtml(qtyText)}${unitHtml}</div></td><td width="100" valign="top" align="right" class="${borderClass}" style="padding:12px 0;${borderTop}font-size:14px;line-height:20px;font-weight:600;color:${c.ink};font-variant-numeric:tabular-nums;white-space:nowrap;"><span class="mv-ink">${priceText}</span></td></tr>`;
    })
    .join('');

  return safeHtml(
    `${titleHtml}<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">${rows}</table>`,
  );
}

export interface EmailTotalsRow {
  readonly label: string;
  readonly amount: string | number;
  readonly negate?: boolean;
  readonly tone?: 'default' | 'discount' | 'total';
  readonly note?: string;
}

export interface EmailTotalsSummary {
  readonly currencyCode?: string | null;
  readonly subtotal?: string | number | null;
  readonly shipping?: string | number | null;
  readonly discount?: string | number | null;
  readonly discountLabel?: string;
  readonly tax?: string | number | null;
  readonly total: string | number;
  readonly totalLabel?: string;
  readonly paymentMethod?: string | null;
  readonly paymentStatusBadge?: { readonly label: string; readonly tone?: EmailSemanticTone };
  /** Extra custom adjustment rows rendered before the final total. */
  readonly extraRows?: readonly EmailTotalsRow[];
}

/**
 * Full financial summary table with Subtotal, Delivery Fee, Discount (highlighted),
 * Tax, Total (`tabular-nums`), and optional payment method / status pill.
 */
export function emailTotalsTable(summary: EmailTotalsSummary): SafeHtml {
  const currencyCode = summary.currencyCode ?? 'BDT';
  const rows: EmailTotalsRow[] = [];
  if (summary.subtotal != null) rows.push({ label: 'Subtotal', amount: summary.subtotal });
  if (summary.shipping != null) {
    const num = Number(summary.shipping);
    rows.push({
      label: 'Delivery fee',
      amount: summary.shipping,
      ...(Number.isFinite(num) && num === 0 ? { note: 'Free' } : {}),
    });
  }
  if (summary.discount != null) {
    const num = Number(summary.discount);
    if (!Number.isFinite(num) || num !== 0) {
      rows.push({
        label: summary.discountLabel ?? 'Discount',
        amount: summary.discount,
        negate: true,
        tone: 'discount',
      });
    }
  }
  if (summary.tax != null) {
    const num = Number(summary.tax);
    if (!Number.isFinite(num) || num !== 0) rows.push({ label: 'Tax', amount: summary.tax });
  }
  if (summary.extraRows?.length) rows.push(...summary.extraRows);

  const detailHtml = rows
    .map((row) => {
      const isDiscount = row.tone === 'discount';
      const labelClass = isDiscount ? 'mv-t-success-fg' : 'mv-muted';
      const valueClass = isDiscount ? 'mv-t-success-fg' : 'mv-ink';
      const labelColor = isDiscount ? c.tones.success.fg : c.inkMuted;
      const valueColor = isDiscount ? c.tones.success.fg : c.ink;
      const valueText = row.note
        ? escapeHtml(row.note)
        : escapeHtml(formatEmailMoney(row.amount, { currencyCode, negate: row.negate }));
      return `<tr><td class="${labelClass}" style="padding-top:6px;padding-bottom:6px;font-family:${EMAIL_FONTS.sans};font-size:14px;line-height:20px;color:${labelColor};">${escapeHtml(stripUnsafeControlChars(row.label))}</td><td align="right" class="${valueClass}" style="padding-top:6px;padding-bottom:6px;font-family:${EMAIL_FONTS.sans};font-size:14px;line-height:20px;font-weight:500;color:${valueColor};font-variant-numeric:tabular-nums;white-space:nowrap;">${valueText}</td></tr>`;
    })
    .join('');

  const totalLabel = escapeHtml(stripUnsafeControlChars(summary.totalLabel ?? 'Total'));
  const totalValue = escapeHtml(formatEmailMoney(summary.total, { currencyCode }));
  const paymentRow =
    summary.paymentMethod?.trim() || summary.paymentStatusBadge
      ? `<tr><td colspan="2" style="padding-top:12px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-subtle" style="font-family:${EMAIL_FONTS.sans};font-size:12px;line-height:18px;color:${c.inkSubtle};">${summary.paymentMethod?.trim() ? `Payment: <strong class="mv-muted" style="color:${c.inkMuted};font-weight:600;">${escapeHtml(stripUnsafeControlChars(summary.paymentMethod))}</strong>` : '&nbsp;'}</td><td align="right">${summary.paymentStatusBadge ? emailBadge(summary.paymentStatusBadge.label, summary.paymentStatusBadge.tone ?? 'neutral').html : '&nbsp;'}</td></tr></table></td></tr>`
      : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="mv-border-subtle" style="border-top:1px solid ${c.borderSubtle};padding-top:10px;">${detailHtml}<tr><td class="mv-ink mv-border" style="padding-top:12px;padding-bottom:4px;border-top:1px solid ${c.border};font-family:${EMAIL_FONTS.sans};font-size:16px;line-height:22px;font-weight:700;color:${c.ink};">${totalLabel}</td><td align="right" class="mv-ink mv-border" style="padding-top:12px;padding-bottom:4px;border-top:1px solid ${c.border};font-family:${EMAIL_FONTS.sans};font-size:18px;line-height:24px;font-weight:700;color:${c.ink};font-variant-numeric:tabular-nums;white-space:nowrap;">${totalValue}</td></tr>${paymentRow}</table>`,
  );
}

export interface EmailAddressCardOptions {
  readonly title?: string;
  readonly recipientName?: string | null;
  readonly address: string;
  readonly phone?: string | null;
}

/** Structured delivery address card with clean wrapping for long Bangladeshi/Bengali addresses. */
export function emailAddressCard(options: EmailAddressCardOptions): SafeHtml {
  const title = options.title ?? 'Delivery address';
  const nameHtml = options.recipientName?.trim()
    ? `<p class="mv-ink" style="margin:0 0 2px 0;font-family:${EMAIL_FONTS.sans};font-size:14px;line-height:20px;font-weight:600;color:${c.ink};">${escapeHtml(stripUnsafeControlChars(options.recipientName))}</p>`
    : '';
  const phoneHtml = options.phone?.trim()
    ? `<p class="mv-subtle" style="margin:6px 0 0 0;font-family:${EMAIL_FONTS.sans};font-size:13px;line-height:18px;color:${c.inkSubtle};font-variant-numeric:tabular-nums;">${escapeHtml(stripUnsafeControlChars(options.phone))}</p>`
    : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-surface-low mv-border-subtle" style="padding-top:16px;padding-right:18px;padding-bottom:16px;padding-left:18px;background-color:${c.surfaceLow};border:1px solid ${c.borderSubtle};border-radius:${EMAIL_RADII.md};"><p class="mv-subtle" style="margin:0 0 8px 0;font-family:${EMAIL_FONTS.sans};font-size:11px;line-height:14px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(title))}</p>${nameHtml}<p class="mv-muted" style="margin:0;font-family:${EMAIL_FONTS.sans};font-size:14px;line-height:21px;color:${c.inkMuted};overflow-wrap:anywhere;word-break:break-word;">${toSafeHtmlParagraph(options.address).html}</p>${phoneHtml}</td></tr></table>`,
  );
}

export interface EmailCodeSpotlightOptions {
  readonly code: string;
  readonly label?: string;
  readonly expiresNote?: string;
}

/** High-legibility monospace OTP / verification code spotlight card. */
export function emailCodeSpotlight(options: EmailCodeSpotlightOptions): SafeHtml {
  const label = options.label ?? 'Verification code';
  const safeCode = escapeHtml(stripUnsafeControlChars(options.code));
  const expiresHtml = options.expiresNote?.trim()
    ? `<p class="mv-subtle" style="margin:10px 0 0 0;font-family:${EMAIL_FONTS.sans};font-size:12px;line-height:18px;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(options.expiresNote))}</p>`
    : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" class="mv-surface-low mv-border" style="padding-top:22px;padding-right:20px;padding-bottom:22px;padding-left:20px;background-color:${c.surfaceLow};border:1px solid ${c.border};border-radius:${EMAIL_RADII.lg};"><p class="mv-subtle" style="margin:0 0 10px 0;font-family:${EMAIL_FONTS.sans};font-size:11px;line-height:14px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(label))}</p><p class="mv-ink" style="margin:0;font-family:${EMAIL_FONTS.mono};font-size:32px;line-height:38px;font-weight:700;letter-spacing:0.22em;color:${c.ink};font-variant-numeric:tabular-nums;padding-left:0.22em;">${safeCode}</p>${expiresHtml}</td></tr></table>`,
  );
}

export interface EmailCalloutOptions {
  readonly tone?: EmailSemanticTone;
  readonly title?: string;
  readonly body: EmailContent;
}

/** Calm semantic callout banner for security notices, expiry reminders, or alerts. */
export function emailCallout(options: EmailCalloutOptions): SafeHtml {
  const tone = options.tone ?? 'info';
  const palette = c.tones[tone];
  const titleHtml = options.title?.trim()
    ? `<p class="mv-t-${tone}-fg" style="margin:0 0 4px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:13px;line-height:18px;font-weight:700;color:${palette.fg};">${escapeHtml(stripUnsafeControlChars(options.title))}</p>`
    : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-t-${tone}-bg" style="padding:14px 16px;background-color:${palette.bg};border:1px solid ${palette.border};border-left:3px solid ${palette.accent};border-radius:${EMAIL_RADII.md};">${titleHtml}<p class="mv-t-${tone}-fg" style="margin:0;font-family:${EMAIL_FONTS.sansCompact};font-size:13px;line-height:20px;color:${palette.fg};">${toSafeHtmlParagraph(options.body).html}</p></td></tr></table>`,
  );
}

/** Helper to render an inline bold text span safely. */
export function emailStrong(text: string): SafeHtml {
  return safeHtml(`<strong class="mv-ink" style="font-weight:600;color:${c.ink};">${toSafeHtml(text).html}</strong>`);
}

/** Helper to render an inline branded anchor link safely. */
export function emailInlineLink(label: string, href: string): SafeHtml {
  const safeHref = sanitizeEmailUrl(href);
  const safeLabel = escapeHtml(stripUnsafeControlChars(label));
  if (!safeHref) return safeHtml(safeLabel);
  return safeHtml(
    `<a href="${escapeHtml(safeHref)}" class="mv-link" style="color:${c.primaryLink};text-decoration:underline;font-weight:500;">${safeLabel}</a>`,
  );
}

export const EMAIL_LAYOUT_DEFAULTS = EMAIL_LAYOUT;
