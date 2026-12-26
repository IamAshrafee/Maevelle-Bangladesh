/**
 * Luxury minimal, inbox-resilient HTML email primitives grounded in Maevelle's
 * storefront design language. Subtraction is luxury: open air, whisper-thin
 * `1px` hairlines, editorial serif hierarchy, and restrained berry accents.
 *
 * Every primitive accepts untrusted strings safely (escaping automatically)
 * and returns branded {@link SafeHtml}.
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

/** Quiet uppercase editorial eyebrow above a heading (muted stone, no pill noise). */
export function emailEyebrow(text: string): SafeHtml {
  return safeHtml(
    `<p class="mv-subtle" style="margin:0 0 12px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:11px;line-height:15px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(text))}</p>`,
  );
}

export interface EmailHeadingOptions {
  readonly as?: 'h1' | 'h2';
  readonly size?: 'lg' | 'md';
  readonly marginBottomPx?: number;
}

/** Regular/medium-weight editorial serif heading (`Playfair Display` / `Georgia`). */
export function emailHeading(text: string, options: EmailHeadingOptions = {}): SafeHtml {
  const tag = options.as ?? 'h1';
  const isLg = (options.size ?? (tag === 'h1' ? 'lg' : 'md')) === 'lg';
  const fontSize = isLg ? 28 : 20;
  const lineHeight = isLg ? 36 : 28;
  const fontWeight = isLg ? 400 : 500;
  const mb = options.marginBottomPx ?? (isLg ? 16 : 10);
  return safeHtml(
    `<${tag} class="mv-ink mv-serif${isLg ? ' mv-heading-lg' : ''}" style="margin:0 0 ${mb}px 0;font-family:${EMAIL_FONTS.serif};font-size:${fontSize}px;line-height:${lineHeight}px;font-weight:${fontWeight};letter-spacing:-0.015em;color:${c.ink};">${escapeHtml(stripUnsafeControlChars(text))}</${tag}>`,
  );
}

export interface EmailParagraphOptions {
  readonly tone?: 'default' | 'muted' | 'subtle';
  readonly size?: 'md' | 'sm';
  readonly align?: 'left' | 'center' | 'right';
  readonly marginBottomPx?: number;
  readonly strong?: boolean;
}

/** Body copy primitive with generous editorial line-height and safe escaping. */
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
  const lineHeight = size === 'sm' ? 21 : 25;
  const weight = options.strong ? '500' : '400';

  return safeHtml(
    `<p class="${colorClass}" style="margin:0 0 ${mb}px 0;font-family:${EMAIL_FONTS.sans};font-size:${fontSize}px;line-height:${lineHeight}px;font-weight:${weight};color:${color};text-align:${align};">${toSafeHtmlParagraph(content).html}</p>`,
  );
}

/** Whisper-thin horizontal hairline divider matching storefront subtle/default borders. */
export function emailDivider(options: { readonly subtle?: boolean; readonly marginY?: number } = {}): SafeHtml {
  const subtle = options.subtle ?? true;
  const my = options.marginY ?? 28;
  const borderColor = subtle ? c.borderSubtle : c.border;
  const borderClass = subtle ? 'mv-border-subtle' : 'mv-border';
  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding-top:${my}px;padding-bottom:${my}px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="${borderClass}" style="border-top:1px solid ${borderColor};font-size:1px;line-height:1px;height:1px;">&nbsp;</td></tr></table></td></tr></table>`,
  );
}

/** Restrained architectural status label (use sparingly; prefer plain typography). */
export function emailBadge(label: string, tone: EmailSemanticTone = 'neutral'): SafeHtml {
  const palette = c.tones[tone];
  return safeHtml(
    `<span class="mv-t-${tone}-bg mv-t-${tone}-fg" style="display:inline-block;padding:3px 8px;background-color:${palette.bg};border:1px solid ${palette.border};border-radius:${EMAIL_RADII.sm};font-family:${EMAIL_FONTS.sansCompact};font-size:10px;line-height:14px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${palette.fg};white-space:nowrap;">${escapeHtml(stripUnsafeControlChars(label))}</span>`,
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
 * pattern (`mso-padding-alt` + MSO inline letter-space shims). Crisp 4px
 * architectural radius, 46px+ tap target, and Gmail dark-mode gradient defense.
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
  return safeHtml(
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="${align}" class="${fullMobileClass.trim()}" style="margin:0;"><tr><td align="center" style="border-radius:${EMAIL_RADII.md};background-color:${bgColor};${bgImage}"><a href="${safeHrefAttr}" class="${buttonClass}" style="display:inline-block;padding-top:14px;padding-right:30px;padding-bottom:14px;padding-left:30px;font-family:${EMAIL_FONTS.sansCompact};font-size:14px;line-height:18px;font-weight:600;letter-spacing:0.02em;color:${textColor};text-decoration:none;text-align:center;border:1px solid ${borderColor};border-radius:${EMAIL_RADII.md};background-color:${bgColor};${bgImage}mso-padding-alt:0px;text-underline-color:${bgColor};"><!--[if mso]><i style="mso-font-width:150%;mso-text-raise:19pt;" hidden>&emsp;</i><span style="mso-text-raise:10pt;"><![endif]-->${label}<!--[if mso]></span><i style="mso-font-width:150%;" hidden>&emsp;&#8203;</i><![endif]--></a></td></tr></table>`,
  );
}

/** Renders one or more CTA buttons horizontally with calm spacing. */
export function emailButtonRow(
  buttons: readonly EmailButtonOptions[],
  options: { readonly align?: 'left' | 'center'; readonly marginY?: number } = {},
): SafeHtml {
  if (buttons.length === 0) return safeHtml('');
  const align = options.align ?? 'left';
  const my = options.marginY ?? 28;
  const cells = buttons
    .map(
      (btn, idx) =>
        `<td class="mv-btn-cell" style="${idx > 0 ? 'padding-left:14px;' : ''}padding-bottom:8px;vertical-align:top;">${emailButton(btn).html}</td>`,
    )
    .join('');

  return safeHtml(
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%"><tr><td align="${align}" style="padding-top:${my}px;padding-bottom:${Math.max(0, my - 8)}px;"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>${cells}</tr></table></td></tr></table>`,
  );
}

/** Quiet hairline-separated plain-URL fallback note (zero inset card clutter). */
export function emailFallbackUrl(
  rawUrl: string,
  label = 'If the button does not open, paste this link into your browser:',
): SafeHtml {
  const safeHref = sanitizeEmailUrl(rawUrl);
  if (!safeHref) return safeHtml('');
  const escaped = escapeHtml(safeHref);
  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-border-subtle" style="padding-top:18px;border-top:1px solid ${c.borderSubtle};"><p class="mv-subtle" style="margin:0 0 6px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:12px;line-height:18px;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(label))}</p><p style="margin:0;font-family:${EMAIL_FONTS.mono};font-size:11px;line-height:18px;word-break:break-all;overflow-wrap:anywhere;"><a href="${escaped}" class="mv-muted" style="color:${c.inkMuted};text-decoration:underline;word-break:break-all;">${escaped}</a></p></td></tr></table>`,
  );
}

export interface EmailMetaEntry {
  readonly label: string;
  readonly value: string;
  readonly badge?: { readonly label: string; readonly tone?: EmailSemanticTone };
  readonly monospace?: boolean;
}

/**
 * Architectural hairline-bounded metadata strip (no shaded box).
 * Pairs crisp uppercase micro-labels with `tabular-nums` values separated
 * strictly by whisper-thin top and bottom hairlines.
 */
export function emailMetaGrid(entries: readonly EmailMetaEntry[]): SafeHtml {
  if (entries.length === 0) return safeHtml('');
  const rows: string[] = [];
  for (let i = 0; i < entries.length; i += 2) {
    const left = entries[i]!;
    const right = entries[i + 1];
    const rowBorder = i > 0 ? `border-top:1px solid ${c.borderSubtle};` : '';
    const rowBorderClass = i > 0 ? ' mv-border-subtle' : '';
    const renderCell = (entry: EmailMetaEntry, align: 'left' | 'right') => {
      const valueStyle = entry.monospace
        ? `font-family:${EMAIL_FONTS.mono};font-size:13px;font-variant-numeric:tabular-nums;`
        : `font-family:${EMAIL_FONTS.sansCompact};font-size:14px;font-variant-numeric:tabular-nums;`;
      const badgeHtml = entry.badge
        ? `<div style="margin-top:6px;">${emailBadge(entry.badge.label, entry.badge.tone).html}</div>`
        : '';
      return `<td width="50%" valign="top" class="mv-stack-col${rowBorderClass}" style="padding-top:14px;padding-bottom:14px;${rowBorder}${align === 'right' ? 'padding-left:16px;' : 'padding-right:16px;'}text-align:${align};"><p class="mv-subtle" style="margin:0 0 4px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:10px;line-height:14px;font-weight:500;letter-spacing:0.12em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(entry.label))}</p><p class="mv-ink" style="margin:0;${valueStyle}line-height:20px;font-weight:500;color:${c.ink};overflow-wrap:anywhere;">${escapeHtml(stripUnsafeControlChars(entry.value))}</p>${badgeHtml}</td>`;
    };

    rows.push(
      `<tr>${renderCell(left, 'left')}${right ? renderCell(right, 'right') : `<td width="50%" class="${rowBorderClass.trim()}" style="${rowBorder}">&nbsp;</td>`}</tr>`,
    );
  }

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="mv-border-subtle" style="border-top:1px solid ${c.borderSubtle};border-bottom:1px solid ${c.borderSubtle};border-collapse:collapse;">${rows.join('')}</table>`,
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
 * Boutique paper-receipt line-item list with storefront 3:4 portrait
 * thumbnails (`56×75`, gracefully omitted when unavailable), medium-weight
 * titles, smart quantity notes, and right-aligned `tabular-nums` prices.
 */
export function emailOrderItems(
  items: readonly EmailOrderItem[],
  options: EmailOrderItemsOptions = {},
): SafeHtml {
  if (items.length === 0) return safeHtml('');
  const currencyCode = options.currencyCode ?? 'BDT';
  const titleHtml = options.sectionTitle
    ? `<p class="mv-subtle" style="margin:0 0 12px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:10px;line-height:14px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(options.sectionTitle))}</p>`
    : '';

  const rows = items
    .map((item, index) => {
      const safeImg = sanitizeEmailImageUrl(item.imageUrl, {
        allowHttp: options.allowHttpImages ?? false,
      });
      const borderTop = index === 0 ? '' : `border-top:1px solid ${c.borderSubtle};`;
      const borderClass = index === 0 ? '' : 'mv-border-subtle';
      const thumbCell = safeImg
        ? `<td width="64" valign="top" class="${borderClass}" style="padding:16px 16px 16px 0;${borderTop}"><img src="${escapeHtml(safeImg)}" alt="${escapeHtml(stripUnsafeControlChars(item.imageAlt ?? item.title))}" width="56" height="75" style="display:block;width:56px;height:75px;object-fit:cover;border-radius:${EMAIL_RADII.sm};border:1px solid ${c.borderSubtle};background-color:${c.surfaceLow};" /></td>`
        : '';
      const variantHtml = item.variant?.trim()
        ? `<div class="mv-muted" style="margin-top:3px;font-size:13px;line-height:18px;color:${c.inkMuted};">${escapeHtml(stripUnsafeControlChars(item.variant))}</div>`
        : '';
      const qtyText = formatEmailQuantity(item.quantity);
      const qtyNum = Number(item.quantity);
      const showUnitPrice =
        item.unitPrice != null && Number.isFinite(qtyNum) && qtyNum > 1;
      const unitHtml = showUnitPrice
        ? ` &times; ${escapeHtml(formatEmailMoney(item.unitPrice!, { currencyCode }))}`
        : '';
      const priceText = escapeHtml(formatEmailMoney(item.amount, { currencyCode }));

      return `<tr>${thumbCell}<td valign="top" class="${borderClass}" style="padding:16px 14px 16px 0;${borderTop}"><div class="mv-ink" style="font-size:14px;line-height:20px;font-weight:500;color:${c.ink};">${escapeHtml(stripUnsafeControlChars(item.title))}</div>${variantHtml}<div class="mv-subtle" style="margin-top:4px;font-size:12px;line-height:16px;color:${c.inkSubtle};font-variant-numeric:tabular-nums;">Qty ${escapeHtml(qtyText)}${unitHtml}</div></td><td width="96" valign="top" align="right" class="${borderClass}" style="padding:16px 0;${borderTop}font-size:14px;line-height:20px;font-weight:500;color:${c.ink};font-variant-numeric:tabular-nums;white-space:nowrap;"><span class="mv-ink">${priceText}</span></td></tr>`;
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
  readonly paymentStatusText?: string | null;
  readonly paymentStatusBadge?: { readonly label: string; readonly tone?: EmailSemanticTone };
  /** Extra custom adjustment rows rendered before the final total. */
  readonly extraRows?: readonly EmailTotalsRow[];
}

/**
 * Airy boutique financial summary with whisper-thin hairlines, `tabular-nums`
 * alignment, calm espresso Total, and understated inline payment note.
 */
export function emailTotalsTable(summary: EmailTotalsSummary): SafeHtml {
  const currencyCode = summary.currencyCode ?? 'BDT';
  const rows: EmailTotalsRow[] = [];
  if (summary.subtotal != null) rows.push({ label: 'Subtotal', amount: summary.subtotal });
  if (summary.shipping != null) {
    const num = Number(summary.shipping);
    rows.push({
      label: 'Delivery',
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
    .map((row, idx) => {
      const isDiscount = row.tone === 'discount';
      const labelClass = isDiscount ? 'mv-t-success-fg' : 'mv-muted';
      const valueClass = isDiscount ? 'mv-t-success-fg' : 'mv-ink';
      const labelColor = isDiscount ? c.tones.success.fg : c.inkMuted;
      const valueColor = isDiscount ? c.tones.success.fg : c.ink;
      const topPad = idx === 0 ? 16 : 5;
      const bottomPad = idx === rows.length - 1 ? 14 : 5;
      const valueText = row.note
        ? escapeHtml(row.note)
        : escapeHtml(formatEmailMoney(row.amount, { currencyCode, negate: row.negate }));
      return `<tr><td class="${labelClass}" style="padding-top:${topPad}px;padding-bottom:${bottomPad}px;font-family:${EMAIL_FONTS.sansCompact};font-size:14px;line-height:20px;color:${labelColor};">${escapeHtml(stripUnsafeControlChars(row.label))}</td><td align="right" class="${valueClass}" style="padding-top:${topPad}px;padding-bottom:${bottomPad}px;font-family:${EMAIL_FONTS.sansCompact};font-size:14px;line-height:20px;font-weight:400;color:${valueColor};font-variant-numeric:tabular-nums;white-space:nowrap;">${valueText}</td></tr>`;
    })
    .join('');

  const totalLabel = escapeHtml(stripUnsafeControlChars(summary.totalLabel ?? 'Total'));
  const totalValue = escapeHtml(formatEmailMoney(summary.total, { currencyCode }));

  const paymentParts: string[] = [];
  if (summary.paymentMethod?.trim()) {
    paymentParts.push(escapeHtml(stripUnsafeControlChars(summary.paymentMethod.trim())));
  }
  if (summary.paymentStatusText?.trim()) {
    paymentParts.push(escapeHtml(stripUnsafeControlChars(summary.paymentStatusText.trim())));
  }

  const paymentRow =
    paymentParts.length > 0 || summary.paymentStatusBadge
      ? `<tr><td colspan="2" style="padding-top:10px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-subtle" style="font-family:${EMAIL_FONTS.sansCompact};font-size:12px;line-height:18px;color:${c.inkSubtle};">${paymentParts.length > 0 ? paymentParts.join(' &middot; ') : '&nbsp;'}</td>${summary.paymentStatusBadge ? `<td align="right">${emailBadge(summary.paymentStatusBadge.label, summary.paymentStatusBadge.tone ?? 'neutral').html}</td>` : ''}</tr></table></td></tr>`
      : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="mv-border-subtle" style="border-top:1px solid ${c.borderSubtle};border-collapse:collapse;">${detailHtml}<tr><td class="mv-ink mv-border-subtle" style="padding-top:14px;padding-bottom:2px;border-top:1px solid ${c.borderSubtle};font-family:${EMAIL_FONTS.sansCompact};font-size:15px;line-height:22px;font-weight:600;color:${c.ink};">${totalLabel}</td><td align="right" class="mv-ink mv-border-subtle" style="padding-top:14px;padding-bottom:2px;border-top:1px solid ${c.borderSubtle};font-family:${EMAIL_FONTS.sansCompact};font-size:17px;line-height:24px;font-weight:600;color:${c.ink};font-variant-numeric:tabular-nums;white-space:nowrap;">${totalValue}</td></tr>${paymentRow}</table>`,
  );
}

export interface EmailAddressCardOptions {
  readonly title?: string;
  readonly recipientName?: string | null;
  readonly address: string;
  readonly phone?: string | null;
}

/**
 * Borderless editorial delivery address section with quiet uppercase micro-label
 * and graceful wrapping for long Bangladeshi / Bengali addresses.
 */
export function emailAddressCard(options: EmailAddressCardOptions): SafeHtml {
  const title = options.title ?? 'Delivery address';
  const nameHtml = options.recipientName?.trim()
    ? `<p class="mv-ink" style="margin:0 0 3px 0;font-family:${EMAIL_FONTS.sans};font-size:14px;line-height:20px;font-weight:500;color:${c.ink};">${escapeHtml(stripUnsafeControlChars(options.recipientName))}</p>`
    : '';
  const phoneHtml = options.phone?.trim()
    ? `<p class="mv-subtle" style="margin:6px 0 0 0;font-family:${EMAIL_FONTS.sansCompact};font-size:13px;line-height:18px;color:${c.inkSubtle};font-variant-numeric:tabular-nums;">${escapeHtml(stripUnsafeControlChars(options.phone))}</p>`
    : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-border-subtle" style="padding-top:20px;border-top:1px solid ${c.borderSubtle};"><p class="mv-subtle" style="margin:0 0 8px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:10px;line-height:14px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(title))}</p>${nameHtml}<p class="mv-muted" style="margin:0;font-family:${EMAIL_FONTS.sans};font-size:14px;line-height:22px;color:${c.inkMuted};overflow-wrap:anywhere;word-break:break-word;">${toSafeHtmlParagraph(options.address).html}</p>${phoneHtml}</td></tr></table>`,
  );
}

export interface EmailCodeSpotlightOptions {
  readonly code: string;
  readonly label?: string;
  readonly expiresNote?: string;
}

/**
 * Architectural centered verification code frame — the single intentional
 * subtle-tinted focal plane in OTP emails for effortless 1-second scannability.
 */
export function emailCodeSpotlight(options: EmailCodeSpotlightOptions): SafeHtml {
  const label = options.label ?? 'Verification code';
  const safeCode = escapeHtml(stripUnsafeControlChars(options.code));
  const expiresHtml = options.expiresNote?.trim()
    ? `<p class="mv-subtle" style="margin:14px 0 0 0;font-family:${EMAIL_FONTS.sansCompact};font-size:12px;line-height:18px;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(options.expiresNote))}</p>`
    : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" class="mv-surface-low mv-border" style="padding-top:30px;padding-right:20px;padding-bottom:28px;padding-left:20px;background-color:${c.surfaceLow};border:1px solid ${c.border};border-radius:${EMAIL_RADII.md};"><p class="mv-subtle" style="margin:0 0 12px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:10px;line-height:14px;font-weight:500;letter-spacing:0.16em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(label))}</p><p class="mv-ink mv-code-digits" style="margin:0;font-family:${EMAIL_FONTS.mono};font-size:32px;line-height:40px;font-weight:600;letter-spacing:0.28em;color:${c.ink};font-variant-numeric:tabular-nums;padding-left:0.28em;">${safeCode}</p>${expiresHtml}</td></tr></table>`,
  );
}

export interface EmailCalloutOptions {
  readonly tone?: EmailSemanticTone;
  readonly title?: string;
  readonly body: EmailContent;
}

/**
 * Calm editorial note styled with a whisper-thin `2px` left accent rule on an
 * open background — zero loud 4-sided SaaS toast boxes.
 */
export function emailCallout(options: EmailCalloutOptions): SafeHtml {
  const tone = options.tone ?? 'info';
  const palette = c.tones[tone];
  const isNeutral = tone === 'neutral';
  const titleColor = isNeutral ? c.ink : palette.fg;
  const titleClass = isNeutral ? 'mv-ink' : `mv-t-${tone}-fg`;
  const bodyColor = isNeutral ? c.inkMuted : c.inkMuted;
  const titleHtml = options.title?.trim()
    ? `<p class="${titleClass}" style="margin:0 0 4px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:12px;line-height:18px;font-weight:600;letter-spacing:0.03em;color:${titleColor};">${escapeHtml(stripUnsafeControlChars(options.title))}</p>`
    : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-t-${tone}-accent" style="padding:2px 0 2px 16px;border-left:2px solid ${palette.accent};">${titleHtml}<p class="mv-muted" style="margin:0;font-family:${EMAIL_FONTS.sans};font-size:13px;line-height:21px;color:${bodyColor};">${toSafeHtmlParagraph(options.body).html}</p></td></tr></table>`,
  );
}

export interface EmailQuoteOptions {
  readonly label?: string;
  readonly body: EmailContent;
}

/**
 * Warm editorial concierge quote accented by a delicate `2px` Maevelle berry
 * left hairline (used for personal merchant replies instead of shaded boxes).
 */
export function emailQuote(options: EmailQuoteOptions): SafeHtml {
  const labelHtml = options.label?.trim()
    ? `<p class="mv-subtle" style="margin:0 0 8px 0;font-family:${EMAIL_FONTS.sansCompact};font-size:10px;line-height:14px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:${c.inkSubtle};">${escapeHtml(stripUnsafeControlChars(options.label))}</p>`
    : '';

  return safeHtml(
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="mv-quote" style="padding:4px 0 4px 20px;border-left:2px solid ${c.primary};">${labelHtml}<p class="mv-ink mv-serif" style="margin:0;font-family:${EMAIL_FONTS.serif};font-size:16px;line-height:26px;font-weight:400;color:${c.ink};">${toSafeHtmlParagraph(options.body).html}</p></td></tr></table>`,
  );
}

/** Helper to render an inline medium-weight text span safely. */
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
