/**
 * Resilient clipboard and external-navigation utilities hardened for iOS WKWebView,
 * Android WebView, and Meta In-App Browsers (Instagram, Facebook, Messenger).
 */

function fallbackExecCommandCopy(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  textarea.style.width = '1px';
  textarea.style.height = '1px';
  textarea.style.padding = '0';
  textarea.style.border = '0';
  textarea.style.opacity = '0';
  // Keep font-size >= 16px so focusing this temporary field never triggers iOS WKWebView auto-zoom.
  textarea.style.fontSize = '16px';

  const previouslyFocused =
    typeof HTMLElement !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const scrollX = typeof window !== 'undefined' ? window.scrollX : 0;
  const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;

  let copied = false;
  try {
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    copied = typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    textarea.remove();
    try {
      previouslyFocused?.focus({ preventScroll: true });
    } catch {
      // Ignore focus restore failures on detached elements.
    }
    if (typeof window !== 'undefined' && (window.scrollX !== scrollX || window.scrollY !== scrollY)) {
      try {
        window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
      } catch {
        window.scrollTo(scrollX, scrollY);
      }
    }
  }
  return copied;
}

/**
 * Copies plain text without throwing. Falls back to `execCommand('copy')` whenever
 * `navigator.clipboard.writeText` is missing OR rejects (common inside Meta IABs).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy selection-based copy for restricted WebViews.
    }
  }
  return fallbackExecCommandCopy(text);
}

/**
 * Safely opens an external URL in a new tab when allowed, falling back to same-window
 * navigation if an embedded WebView blocks `window.open` (returns `null`).
 */
export function safeOpenExternalUrl(url: string, options?: { fallbackSameWindow?: boolean }): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (opened) {
      opened.opener = null;
      return true;
    }
  } catch {
    // Popup API may throw in restricted WebViews.
  }
  if (options?.fallbackSameWindow) {
    window.location.assign(url);
    return true;
  }
  return false;
}
