/**
 * Canonical Maevelle Email Document Shell.
 *
 * Guarantees every transactional, auth, security, review, and invitation email
 * shares one unmistakable luxury aesthetic and survives Apple Mail, Gmail
 * (Web/iOS/Android), Outlook (Classic Word, New WebView2, Outlook.com), and
 * Yahoo Mail — plus sandboxed `srcDoc` previewing inside the Admin Portal.
 */

import {
  escapeHtml,
  sanitizeEmailAddress,
  sanitizeEmailHeaderValue,
  sanitizeEmailImageUrl,
  sanitizeEmailUrl,
  stripUnsafeControlChars,
  type SafeHtml,
} from './security.js';
import {
  EMAIL_DARK_COLORS,
  EMAIL_FONTS,
  EMAIL_LAYOUT,
  EMAIL_LIGHT_COLORS,
  EMAIL_RADII,
  type EmailSemanticTone,
} from './tokens.js';

const light = EMAIL_LIGHT_COLORS;
const dark = EMAIL_DARK_COLORS;

/**
 * Controlled whitespace padding appended after preheader text so Gmail and
 * iOS Mail do not pull the brand wordmark or body greeting into the inbox
 * snippet. Kept compact (16 iterations) to protect HTML size and screen readers.
 */
const PREHEADER_PADDING = '&#847;&zwnj;&nbsp;&#8199;&shy;'.repeat(16);

export interface EmailLogoOptions {
  readonly src: string;
  readonly darkSrc?: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
}

export interface EmailFooterLink {
  readonly label: string;
  readonly href: string;
}

export interface EmailDocumentOptions {
  /** Subject line (used for `<title>` and accessibility context). */
  readonly title: string;
  /** Short inbox snippet (35–90 chars recommended). */
  readonly preheader?: string;
  /** Trusted HTML body produced by email-ui primitives. */
  readonly body: SafeHtml;
  /** Optional plain-text counterpart returned alongside `html`. */
  readonly text?: string;
  /** Optional HTML `lang` attribute. Defaults to `'en'`. */
  readonly lang?: string;
  /** Optional text direction. Defaults to `'ltr'`. */
  readonly dir?: 'ltr' | 'rtl';
  /** Brand wordmark text. Defaults to `'Maevelle'`. */
  readonly brandName?: string;
  /** Optional future raster logo; typographic wordmark remains the safe default. */
  readonly logo?: EmailLogoOptions;
  /** Optional category eyebrow displayed beside/below the header wordmark. */
  readonly headerTag?: string;
  /** Optional non-production banner label (e.g. `'DEVELOPMENT'`, `'TEST'`). */
  readonly environmentLabel?: string;
  /** Optional contextual footer explanation (e.g. transactional reason). */
  readonly footerNote?: string;
  /** Optional support email address rendered as a `mailto:` link. */
  readonly supportEmail?: string;
  /** Optional storefront home URL rendered in the footer. */
  readonly storefrontUrl?: string;
  /** Optional policy links (Shipping, Returns, Privacy, Terms). */
  readonly footerLinks?: readonly EmailFooterLink[];
  /** Optional notification preference center URL for retention emails. */
  readonly preferencesUrl?: string;
  /** Optional unsubscribe URL for optional/marketing emails. */
  readonly unsubscribeUrl?: string;
  /** Legal copyright holder name. Defaults to `'Maevelle Bangladesh Ltd.'`. */
  readonly companyLegalName?: string;
  /** Override copyright year (useful for deterministic snapshot tests). */
  readonly year?: number;
}

export interface RenderedEmailDocument {
  readonly html: string;
  readonly text: string;
  readonly byteLength: number;
}

function buildDarkModeRules(prefix: string, scopeBackgrounds: boolean): string {
  const toneRules = (Object.keys(dark.tones) as EmailSemanticTone[])
    .map((tone) => {
      const t = dark.tones[tone];
      return scopeBackgrounds
        ? `${prefix}.mv-t-${tone}-bg{background-color:${t.bg}!important;border-color:${t.border}!important;}${prefix}.mv-t-${tone}-fg{color:${t.fg}!important;}`
        : `${prefix}.mv-t-${tone}-fg{color:${t.fg}!important;}`;
    })
    .join('');

  const bgRules = scopeBackgrounds
    ? `${prefix}.mv-canvas{background-color:${dark.canvas}!important;}${prefix}.mv-surface{background-color:${dark.surface}!important;}${prefix}.mv-surface-low{background-color:${dark.surfaceLow}!important;}${prefix}.mv-surface-muted{background-color:${dark.surfaceMuted}!important;}${prefix}.mv-btn-primary{background-color:${dark.primary}!important;background-image:linear-gradient(${dark.primary},${dark.primaryGradientEnd})!important;border-color:${dark.primary}!important;color:${dark.primaryText}!important;}${prefix}.mv-btn-secondary{background-color:${dark.surfaceMuted}!important;border-color:${dark.border}!important;color:${dark.primaryLink}!important;}${prefix}.mv-btn-outline{background-color:${dark.surface}!important;border-color:${dark.borderStrong}!important;color:${dark.ink}!important;}`
    : '';

  const textRules = scopeBackgrounds
    ? `${prefix}.mv-ink{color:${dark.ink}!important;}${prefix}.mv-muted{color:${dark.inkMuted}!important;}${prefix}.mv-subtle{color:${dark.inkSubtle}!important;}${prefix}.mv-link{color:${dark.primaryLink}!important;}${prefix}.mv-border{border-color:${dark.border}!important;}${prefix}.mv-border-subtle{border-color:${dark.borderSubtle}!important;}${prefix}.mv-logo-light{display:none!important;}${prefix}.mv-logo-dark{display:block!important;}`
    : `${prefix}.mv-ink{color:${dark.ink}!important;}${prefix}.mv-muted{color:${dark.inkMuted}!important;}${prefix}.mv-subtle{color:${dark.inkSubtle}!important;}${prefix}.mv-link{color:${dark.primaryLink}!important;}`;

  return `${bgRules}${textRules}${toneRules}`;
}

function buildEmbeddedStyles(): string {
  // Note: Gmail ignores `[data-ogsc]`/`[data-ogsb]` and `@media (prefers-color-scheme: dark)`
  // cleanly without stripping the `<style>` block, as long as syntax stays simple and valid.
  // Every selector in Outlook dark-mode overrides carries the attribute prefix individually.
  const mediaDark = buildDarkModeRules('', true);
  const ogsbDark = buildDarkModeRules('[data-ogsb] ', true);
  const ogscDark = buildDarkModeRules('[data-ogsc] ', false);

  return [
    'body,table,td,p,a,li,blockquote{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}',
    'table,td{mso-table-lspace:0pt;mso-table-rspace:0pt;}',
    'img{-ms-interpolation-mode:bicubic;border:0;outline:none;text-decoration:none;}',
    'a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;font-size:inherit!important;font-family:inherit!important;font-weight:inherit!important;line-height:inherit!important;}',
    'u + #mv-body a{color:inherit;text-decoration:none;font-size:inherit;font-family:inherit;font-weight:inherit;line-height:inherit;}',
    '.mv-logo-dark{display:none;max-height:0;overflow:hidden;}',
    '@media only screen and (max-width:600px){',
    '.mv-container{width:100%!important;max-width:100%!important;border-radius:0!important;border-left:0!important;border-right:0!important;}',
    `.mv-px{padding-left:${EMAIL_LAYOUT.cardPaddingMobile}px!important;padding-right:${EMAIL_LAYOUT.cardPaddingMobile}px!important;}`,
    '.mv-outer-pad{padding:0!important;}',
    '.mv-heading-lg{font-size:24px!important;line-height:30px!important;}',
    '.mv-btn-full{width:100%!important;display:block!important;box-sizing:border-box!important;}',
    '.mv-btn-cell{display:block!important;width:100%!important;padding-left:0!important;}',
    '.mv-stack-col{display:block!important;width:100%!important;padding-left:0!important;padding-right:0!important;text-align:left!important;}',
    '}',
    `@media (prefers-color-scheme:dark){${mediaDark}}`,
    ogsbDark,
    ogscDark,
  ].join('');
}

function renderHeader(options: EmailDocumentOptions): string {
  const brand = escapeHtml(stripUnsafeControlChars(options.brandName ?? EMAIL_LAYOUT.brandName));
  const tagHtml = options.headerTag?.trim()
    ? `<td align="right" valign="middle" style="padding-left:12px;"><span class="mv-subtle" style="font-family:${EMAIL_FONTS.sans};font-size:10px;line-height:14px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${light.inkSubtle};white-space:nowrap;">${escapeHtml(stripUnsafeControlChars(options.headerTag))}</span></td>`
    : '';

  let brandMarkHtml = `<span class="mv-link" style="font-family:${EMAIL_FONTS.serif};font-size:24px;line-height:28px;font-weight:600;letter-spacing:-0.02em;color:${light.primaryLink};">${brand}</span>`;

  if (options.logo) {
    const lightSrc = sanitizeEmailImageUrl(options.logo.src);
    if (lightSrc) {
      const darkSrc = sanitizeEmailImageUrl(options.logo.darkSrc);
      const w = Math.max(16, Math.min(260, Math.round(options.logo.width)));
      const h = Math.max(16, Math.min(120, Math.round(options.logo.height)));
      const alt = escapeHtml(stripUnsafeControlChars(options.logo.alt));
      brandMarkHtml = darkSrc
        ? `<img src="${escapeHtml(lightSrc)}" alt="${alt}" width="${w}" height="${h}" class="mv-logo-light" style="display:block;width:${w}px;height:${h}px;border:0;font-family:${EMAIL_FONTS.serif};font-size:22px;font-weight:600;color:${light.primaryLink};" /><img src="${escapeHtml(darkSrc)}" alt="${alt}" width="${w}" height="${h}" class="mv-logo-dark" style="display:none;max-height:0;overflow:hidden;width:${w}px;height:${h}px;border:0;" />`
        : `<img src="${escapeHtml(lightSrc)}" alt="${alt}" width="${w}" height="${h}" style="display:block;width:${w}px;height:${h}px;border:0;font-family:${EMAIL_FONTS.serif};font-size:22px;font-weight:600;color:${light.primaryLink};" />`;
    }
  }

  return `<tr><td class="mv-px mv-border-subtle" style="padding-top:28px;padding-right:${EMAIL_LAYOUT.cardPaddingDesktop}px;padding-bottom:22px;padding-left:${EMAIL_LAYOUT.cardPaddingDesktop}px;border-bottom:1px solid ${light.borderSubtle};"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="left" valign="middle">${brandMarkHtml}</td>${tagHtml}</tr></table></td></tr>`;
}

function renderFooter(options: EmailDocumentOptions): string {
  const brand = escapeHtml(stripUnsafeControlChars(options.brandName ?? EMAIL_LAYOUT.brandName));
  const legalName = escapeHtml(
    stripUnsafeControlChars(options.companyLegalName ?? EMAIL_LAYOUT.companyLegalName),
  );
  const year = options.year ?? new Date().getUTCFullYear();
  const safeSupport = sanitizeEmailAddress(options.supportEmail);
  const safeStorefront = sanitizeEmailUrl(options.storefrontUrl);
  const safePrefs = sanitizeEmailUrl(options.preferencesUrl);
  const safeUnsub = sanitizeEmailUrl(options.unsubscribeUrl);

  const noteHtml = options.footerNote?.trim()
    ? `<p class="mv-muted" style="margin:0 0 12px 0;font-family:${EMAIL_FONTS.sans};font-size:12px;line-height:19px;color:${light.inkMuted};">${escapeHtml(stripUnsafeControlChars(options.footerNote))}</p>`
    : '';

  const supportHtml = safeSupport
    ? `<p class="mv-muted" style="margin:0 0 12px 0;font-family:${EMAIL_FONTS.sans};font-size:12px;line-height:19px;color:${light.inkMuted};">Questions? Reach us at <a href="mailto:${escapeHtml(safeSupport)}" class="mv-link" style="color:${light.primaryLink};text-decoration:underline;">${escapeHtml(safeSupport)}</a>.</p>`
    : '';

  const linkItems: string[] = [];
  if (safeStorefront) {
    linkItems.push(
      `<a href="${escapeHtml(safeStorefront)}" class="mv-muted" style="color:${light.inkMuted};text-decoration:underline;">Visit ${brand}</a>`,
    );
  }
  for (const link of options.footerLinks ?? []) {
    const safeHref = sanitizeEmailUrl(link.href);
    if (safeHref) {
      linkItems.push(
        `<a href="${escapeHtml(safeHref)}" class="mv-muted" style="color:${light.inkMuted};text-decoration:underline;">${escapeHtml(stripUnsafeControlChars(link.label))}</a>`,
      );
    }
  }
  if (safePrefs) {
    linkItems.push(
      `<a href="${escapeHtml(safePrefs)}" class="mv-muted" style="color:${light.inkMuted};text-decoration:underline;">Notification preferences</a>`,
    );
  }
  if (safeUnsub) {
    linkItems.push(
      `<a href="${escapeHtml(safeUnsub)}" class="mv-muted" style="color:${light.inkMuted};text-decoration:underline;">Unsubscribe</a>`,
    );
  }

  const linksHtml =
    linkItems.length > 0
      ? `<p class="mv-subtle" style="margin:0 0 12px 0;font-family:${EMAIL_FONTS.sans};font-size:12px;line-height:20px;color:${light.inkSubtle};">${linkItems.join(' &nbsp;&middot;&nbsp; ')}</p>`
      : '';

  return `<tr><td class="mv-px mv-surface-muted mv-border-subtle" style="padding-top:24px;padding-right:${EMAIL_LAYOUT.cardPaddingDesktop}px;padding-bottom:28px;padding-left:${EMAIL_LAYOUT.cardPaddingDesktop}px;background-color:${light.surfaceMuted};border-top:1px solid ${light.borderSubtle};">${noteHtml}${supportHtml}${linksHtml}<p class="mv-muted" style="margin:0;font-family:${EMAIL_FONTS.sans};font-size:11px;line-height:16px;color:${light.inkMuted};">&copy; ${year} ${legalName}</p></td></tr>`;
}

/**
 * Wraps trusted body markup into Maevelle's canonical, inbox-hardened HTML
 * document and returns compiled HTML, plain text, and UTF-8 byte length.
 */
export function renderEmailDocument(options: EmailDocumentOptions): RenderedEmailDocument {
  const lang = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(options.lang ?? 'en')
    ? (options.lang ?? 'en')
    : 'en';
  const dir = options.dir === 'rtl' ? 'rtl' : 'ltr';
  const safeTitle = escapeHtml(sanitizeEmailHeaderValue(options.title));
  const preheaderText = options.preheader?.trim()
    ? `${escapeHtml(sanitizeEmailHeaderValue(options.preheader))}${PREHEADER_PADDING}`
    : '';
  const preheaderHtml = preheaderText
    ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">${preheaderText}</div>`
    : '';

  const envBannerHtml = options.environmentLabel?.trim()
    ? `<tr><td class="mv-px mv-t-warning-bg" style="padding-top:10px;padding-right:${EMAIL_LAYOUT.cardPaddingDesktop}px;padding-bottom:10px;padding-left:${EMAIL_LAYOUT.cardPaddingDesktop}px;background-color:${light.tones.warning.bg};border-bottom:1px solid ${light.tones.warning.border};text-align:center;"><span class="mv-t-warning-fg" style="font-family:${EMAIL_FONTS.sans};font-size:11px;line-height:16px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${light.tones.warning.fg};">${escapeHtml(sanitizeEmailHeaderValue(options.environmentLabel))} EMAIL &middot; Intended for testing only</span></td></tr>`
    : '';

  const html = [
    `<!DOCTYPE html>`,
    `<html lang="${lang}" dir="${dir}" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1.0">`,
    `<meta http-equiv="X-UA-Compatible" content="IE=edge">`,
    `<meta name="x-apple-disable-message-reformatting">`,
    `<meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">`,
    `<meta name="color-scheme" content="light dark">`,
    `<meta name="supported-color-schemes" content="light dark">`,
    `<title>${safeTitle}</title>`,
    `<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->`,
    `<style>${buildEmbeddedStyles()}</style>`,
    `</head>`,
    `<body id="mv-body" class="mv-canvas" style="margin:0;padding:0;width:100%;background-color:${light.canvas};color:${light.ink};font-family:${EMAIL_FONTS.sans};-webkit-font-smoothing:antialiased;">`,
    preheaderHtml,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="mv-canvas" style="width:100%;background-color:${light.canvas};border-collapse:collapse;">`,
    `<tr><td align="center" class="mv-outer-pad" style="padding-top:32px;padding-right:12px;padding-bottom:32px;padding-left:12px;">`,
    `<!--[if mso]><table role="presentation" width="${EMAIL_LAYOUT.maxWidth}" cellspacing="0" cellpadding="0" border="0" align="center"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="mv-container mv-surface mv-border-subtle" style="width:100%;max-width:${EMAIL_LAYOUT.maxWidth}px;background-color:${light.surface};border:1px solid ${light.borderSubtle};border-radius:${EMAIL_RADII.lg};border-collapse:separate;overflow:hidden;">`,
    envBannerHtml,
    renderHeader(options),
    `<tr><td class="mv-px" style="padding-top:32px;padding-right:${EMAIL_LAYOUT.cardPaddingDesktop}px;padding-bottom:32px;padding-left:${EMAIL_LAYOUT.cardPaddingDesktop}px;font-family:${EMAIL_FONTS.sans};font-size:15px;line-height:24px;color:${light.ink};">${options.body.html}</td></tr>`,
    renderFooter(options),
    `</table>`,
    `<!--[if mso]></td></tr></table><![endif]-->`,
    `</td></tr>`,
    `</table>`,
    `</body>`,
    `</html>`,
  ].join('');

  return {
    html,
    text: options.text ?? '',
    byteLength: Buffer.byteLength(html, 'utf8'),
  };
}
