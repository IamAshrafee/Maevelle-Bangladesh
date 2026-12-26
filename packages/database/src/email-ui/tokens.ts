/**
 * Centralized Maevelle Email Design Tokens derived directly from
 * `apps/storefront/styles/theme.css`.
 *
 * Pure white (`#ffffff`) and pure black (`#000000`) are intentionally avoided
 * for large surfaces so Gmail and Outlook dark-mode heuristics invert less
 * harshly and Maevelle's warm porcelain & espresso identity stays intact.
 *
 * Every foreground/background pair in both `light` and `dark` has been
 * contrast-verified to exceed WCAG 2.1 AA (4.5:1 normal text, 3:1 large text).
 */

export type EmailSemanticTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

export interface EmailTonePalette {
  readonly bg: string;
  readonly border: string;
  readonly fg: string;
  readonly accent: string;
}

export interface EmailColorScheme {
  /** Outer email canvas behind the card (storefront `--color-background`). */
  readonly canvas: string;
  /** Primary raised email card surface (near-white porcelain to soften auto-inversion). */
  readonly surface: string;
  /** Quiet footer / secondary band surface (storefront `--color-surface-muted`). */
  readonly surfaceMuted: string;
  /** Subtle inset surface for code spotlights, meta strips, and address cards. */
  readonly surfaceLow: string;
  /** Primary body & heading ink (storefront `--color-foreground` / espresso). */
  readonly ink: string;
  /** Secondary body ink (storefront `--color-foreground-muted` / warm stone). */
  readonly inkMuted: string;
  /** Tertiary helper/caption ink (storefront `--color-foreground-subtle`). */
  readonly inkSubtle: string;
  /** Default hairline border (storefront `--color-border` / dusty rose hairline). */
  readonly border: string;
  /** Quiet divider hairline (storefront `--color-border-subtle`). */
  readonly borderSubtle: string;
  /** Higher-contrast border for outlined buttons (storefront `--color-border-strong`). */
  readonly borderStrong: string;
  /** Primary CTA button background (storefront `--color-primary` / berry-800). */
  readonly primary: string;
  /** Primary CTA gradient edge to preserve color in Gmail Android dark mode. */
  readonly primaryGradientEnd: string;
  /** Brand link / wordmark accent text. */
  readonly primaryLink: string;
  /** Text rendered on top of `primary` buttons. */
  readonly primaryText: string;
  /** Soft brand tint surface (storefront `--color-primary-subtle`). */
  readonly primarySubtle: string;
  /** Semantic status/callout palettes. */
  readonly tones: Readonly<Record<EmailSemanticTone, EmailTonePalette>>;
}

export const EMAIL_LIGHT_COLORS: EmailColorScheme = {
  canvas: '#fff8f5',
  surface: '#fffffe',
  surfaceMuted: '#f4ece8',
  surfaceLow: '#faf2ee',
  ink: '#1e1b19',
  inkMuted: '#574144',
  inkSubtle: '#76686c',
  border: '#ddbfc3',
  borderSubtle: '#eee7e3',
  borderStrong: '#8a7174',
  primary: '#7e0e35',
  primaryGradientEnd: '#65102e',
  primaryLink: '#7e0e35',
  primaryText: '#fffffe',
  primarySubtle: '#ffd9de',
  tones: {
    neutral: {
      bg: '#f4ece8',
      border: '#ddbfc3',
      fg: '#574144',
      accent: '#8a7174',
    },
    brand: {
      bg: '#ffd9de',
      border: '#e8c9d2',
      fg: '#7e0e35',
      accent: '#7e0e35',
    },
    success: {
      bg: '#e8f5ed',
      border: '#b7dfc6',
      fg: '#12492f',
      accent: '#17633f',
    },
    warning: {
      bg: '#fff2d5',
      border: '#f0d49a',
      fg: '#653604',
      accent: '#8a4a07',
    },
    danger: {
      bg: '#ffdad6',
      border: '#f2b8b1',
      fg: '#93000a',
      accent: '#ba1a1a',
    },
    info: {
      bg: '#e9f2f9',
      border: '#c3d9eb',
      fg: '#19486f',
      accent: '#245e8f',
    },
  },
} as const;

export const EMAIL_DARK_COLORS: EmailColorScheme = {
  canvas: '#120f10',
  surface: '#1c181a',
  surfaceMuted: '#171315',
  surfaceLow: '#241e21',
  ink: '#f7efeb',
  inkMuted: '#d1c1c4',
  inkSubtle: '#b09ea2',
  border: '#4a373b',
  borderSubtle: '#312528',
  borderStrong: '#8a7174',
  primary: '#9e2a4b',
  primaryGradientEnd: '#88183c',
  primaryLink: '#ffb2bf',
  primaryText: '#fffffe',
  primarySubtle: '#3a1423',
  tones: {
    neutral: {
      bg: '#241e21',
      border: '#4a373b',
      fg: '#d1c1c4',
      accent: '#b09ea2',
    },
    brand: {
      bg: '#3a1423',
      border: '#6d2540',
      fg: '#ffb2bf',
      accent: '#ffb2bf',
    },
    success: {
      bg: '#12261c',
      border: '#254f39',
      fg: '#a7e0be',
      accent: '#5ec189',
    },
    warning: {
      bg: '#2a1f10',
      border: '#5c411c',
      fg: '#f6cd84',
      accent: '#e4a442',
    },
    danger: {
      bg: '#301416',
      border: '#68262b',
      fg: '#ffb4ab',
      accent: '#f0776d',
    },
    info: {
      bg: '#12202e',
      border: '#24415c',
      fg: '#a7cdf0',
      accent: '#68a6de',
    },
  },
} as const;

/**
 * Metric-safe email font stacks matching Maevelle's storefront pairing:
 * editorial serif headings (`Playfair Display`) + clean humanist sans body
 * (`Plus Jakarta Sans`) + Bengali script fallbacks for Bangladeshi names and
 * delivery addresses.
 *
 * Webfonts are loaded progressively inside `shell.ts` guarded with
 * `<!--[if !mso]><!-->` so Apple Mail / iOS Mail / supporting clients render
 * Maevelle's real typography while Classic Outlook safely uses Georgia / Arial
 * without ever falling back to broken Times New Roman.
 *
 * Full fallback lists are declared on `<body>` and the document `<style>`.
 * Compact stacks are used on repeated inline elements (e.g. item rows) to
 * keep multi-item order receipts well below Gmail's 102 KB clipping limit.
 */
export const EMAIL_FONTS = {
  serif: "'Playfair Display',Georgia,'Times New Roman',serif",
  sans: "'Plus Jakarta Sans','Noto Sans Bengali','Hind Siliguri','Nirmala UI',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif",
  sansCompact: "'Plus Jakarta Sans','Noto Sans Bengali',Arial,sans-serif",
  mono: "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
} as const;

export const EMAIL_RADII = {
  sm: '2px',
  md: '4px',
  lg: '6px',
  pill: '9999px',
} as const;

export const EMAIL_LAYOUT = {
  brandName: 'Maevelle',
  brandSubtitle: 'Bangladesh',
  companyLegalName: 'Maevelle Bangladesh Ltd.',
  maxWidth: 580,
  cardPaddingDesktop: 48,
  cardPaddingMobile: 24,
  buttonMinHeight: 46,
} as const;

export const EMAIL_TOKENS = {
  light: EMAIL_LIGHT_COLORS,
  dark: EMAIL_DARK_COLORS,
  fonts: EMAIL_FONTS,
  radii: EMAIL_RADII,
  layout: EMAIL_LAYOUT,
} as const;
