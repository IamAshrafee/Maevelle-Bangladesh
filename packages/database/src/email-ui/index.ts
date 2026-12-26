/**
 * Maevelle Email Design System & Bulletproof UI Kit (`@maevelle/database/email-ui`).
 *
 * Zero-dependency, strongly-typed, inbox-hardened primitives derived directly
 * from `apps/storefront/styles/theme.css` and `@maevelle/contracts#presentMoney`.
 */

export {
  EMAIL_TOKENS,
  EMAIL_LIGHT_COLORS,
  EMAIL_DARK_COLORS,
  EMAIL_FONTS,
  EMAIL_RADII,
  EMAIL_LAYOUT,
  type EmailSemanticTone,
  type EmailTonePalette,
  type EmailColorScheme,
} from './tokens.js';

export {
  escapeHtml,
  escapeHtmlWithLineBreaks,
  stripUnsafeControlChars,
  sanitizeEmailHeaderValue,
  safeHtml,
  isSafeHtml,
  toSafeHtml,
  toSafeHtmlParagraph,
  joinSafeHtml,
  sanitizeEmailUrl,
  sanitizeEmailImageUrl,
  sanitizeEmailAddress,
  type SafeHtml,
  type EmailContent,
  type SanitizeUrlOptions,
} from './security.js';

export {
  DEFAULT_EMAIL_CURRENCY,
  DEFAULT_EMAIL_TIMEZONE,
  presentEmailMoney,
  formatEmailMoney,
  formatEmailQuantity,
  formatEmailDateTime,
  type FormatEmailMoneyOptions,
  type FormatEmailDateTimeOptions,
  type EmailDateFormatStyle,
} from './format.js';

export {
  emailSpacer,
  emailStack,
  emailEyebrow,
  emailHeading,
  emailParagraph,
  emailDivider,
  emailBadge,
  emailButton,
  emailButtonRow,
  emailFallbackUrl,
  emailMetaGrid,
  emailOrderItems,
  emailTotalsTable,
  emailAddressCard,
  emailCallout,
  emailCodeSpotlight,
  emailQuote,
  emailStrong,
  emailInlineLink,
  type EmailHeadingOptions,
  type EmailParagraphOptions,
  type EmailButtonOptions,
  type EmailMetaEntry,
  type EmailOrderItem,
  type EmailOrderItemsOptions,
  type EmailTotalsRow,
  type EmailTotalsSummary,
  type EmailAddressCardOptions,
  type EmailCodeSpotlightOptions,
  type EmailCalloutOptions,
  type EmailQuoteOptions,
} from './primitives.js';

export {
  renderEmailDocument,
  type EmailLogoOptions,
  type EmailFooterLink,
  type EmailDocumentOptions,
  type RenderedEmailDocument,
} from './shell.js';

export {
  cleanPlainText,
  textDivider,
  textHeading,
  textSection,
  textKeyValue,
  textButton,
  textCallout,
  textCodeBlock,
  textLineItemList,
  textTotals,
  renderEmailText,
  type PlainTextOrderItem,
  type PlainTextTotalLine,
  type TextDocumentOptions,
} from './text.js';
