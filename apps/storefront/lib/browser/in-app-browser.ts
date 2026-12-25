/**
 * Minimal, defensive In-App Browser (IAB) / embedded WebView detector.
 *
 * Standards-first CSS/APIs handle ~90% of WebView quirks for every mobile browser.
 * Reserve this helper strictly for genuine embedded-WebView constraints (such as
 * avoiding dead `target="_blank"` popups inside Meta IAB or tailoring OAuth fallbacks).
 * Never use it to show site-wide "Open in Safari" nag banners on normal browsing.
 */

export type InAppBrowserApp =
  | 'instagram'
  | 'facebook'
  | 'messenger'
  | 'tiktok'
  | 'whatsapp'
  | 'line'
  | 'other';

export type InAppBrowserPlatform = 'ios' | 'android' | 'other';

export type InAppBrowserInfo = {
  readonly isInAppBrowser: boolean;
  readonly app: InAppBrowserApp | null;
  readonly platform: InAppBrowserPlatform;
};

const NON_IAB: InAppBrowserInfo = {
  isInAppBrowser: false,
  app: null,
  platform: 'other',
};

function detectPlatform(ua: string): InAppBrowserPlatform {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export function detectInAppBrowser(userAgent?: string): InAppBrowserInfo {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
        ? navigator.userAgent
        : '';

  if (!ua) return NON_IAB;

  const platform = detectPlatform(ua);

  // Meta apps (order matters: Messenger sometimes includes FBAN/FBAV alongside Orca).
  if (/\bInstagram\b/i.test(ua)) {
    return { isInAppBrowser: true, app: 'instagram', platform };
  }
  if (/\bMessenger\b|\bOrca-Android\b|\bFB_IAB\/MESSENGER\b/i.test(ua)) {
    return { isInAppBrowser: true, app: 'messenger', platform };
  }
  if (/\bFBAN\b|\bFBAV\b|\bFB_IAB\b|\bFBIOS\b/i.test(ua)) {
    return { isInAppBrowser: true, app: 'facebook', platform };
  }

  // Adjacent social/messaging WebViews.
  if (/\bTikTok\b|\bBytedanceWebview\b|\bmusical_ly\b/i.test(ua)) {
    return { isInAppBrowser: true, app: 'tiktok', platform };
  }
  if (/\bWhatsApp\b/i.test(ua)) {
    return { isInAppBrowser: true, app: 'whatsapp', platform };
  }
  if (/\bLine\//i.test(ua)) {
    return { isInAppBrowser: true, app: 'line', platform };
  }

  // Generic Android WebView (`; wv)`) or iOS WKWebView without Safari token.
  if (/;\s*wv\)/i.test(ua)) {
    return { isInAppBrowser: true, app: 'other', platform };
  }
  if (platform === 'ios' && /\bAppleWebKit\b/i.test(ua) && !/\bSafari\b/i.test(ua) && !/\bCriOS\b|\bFxiOS\b|\bEdgiOS\b/i.test(ua)) {
    return { isInAppBrowser: true, app: 'other', platform };
  }

  return { isInAppBrowser: false, app: null, platform };
}
