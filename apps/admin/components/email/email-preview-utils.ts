/**
 * Admin Email Preview Workbench utilities.
 * Pure QA calculations are re-exported from `@maevelle/contracts` so API and
 * Admin share a single source of truth; preview-only dark-mode simulation and
 * sender-header parsing live here.
 */

export {
  EMAIL_GMAIL_CLIP_LIMIT_BYTES as GMAIL_CLIP_LIMIT_BYTES,
  EMAIL_SIZE_WARNING_BYTES as GMAIL_CLIP_WARNING_BYTES,
  EMAIL_SIZE_DANGER_BYTES as GMAIL_CLIP_DANGER_BYTES,
  measureEmailHtmlBytes as getUtf8ByteLength,
  classifyEmailHtmlSize as getGmailClipStatus,
  extractPreheaderFromHtml as extractPreheaderText,
  evaluateEmailPreviewQaWarnings as computeClientPreviewWarnings,
  type EmailHtmlSizeStatus as GmailClipStatus,
} from '@maevelle/contracts';

/** Extracts balanced CSS block inside `@media (prefers-color-scheme: dark) { ... }`. */
function extractDarkModeMediaRules(css: string): string {
  const mediaRegex = /@media[^{]*prefers-color-scheme\s*:\s*dark[^{]*\{/gi;
  const extracted: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = mediaRegex.exec(css)) !== null) {
    let depth = 1;
    let cursor = match.index + match[0].length;
    const start = cursor;
    while (cursor < css.length && depth > 0) {
      const ch = css[cursor];
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      cursor += 1;
    }
    if (depth === 0) {
      extracted.push(css.slice(start, cursor - 1));
    }
  }
  return extracted.join('\n');
}

/**
 * Preview-only transform that deterministically activates an email's
 * `@media (prefers-color-scheme: dark)` rules inside a sandboxed `srcDoc`
 * iframe regardless of the operator's OS theme.
 *
 * INVARIANT: Never mutate or overwrite the real HTML used for Copy HTML or sending.
 */
export function simulateDarkModeEmailHtml(html: string): string {
  if (!html) return html;
  const styleBlocks: string[] = [];
  const styleRegex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let match: RegExpExecArray | null;
  while ((match = styleRegex.exec(html)) !== null) {
    const inner = match[1];
    if (!inner) continue;
    const rules = extractDarkModeMediaRules(inner);
    if (rules.trim()) styleBlocks.push(rules);
  }

  const normalized = html.replace(
    /<meta\s+name=["']color-scheme["']\s+content=["'][^"']*["']\s*\/?>/i,
    '<meta name="color-scheme" content="dark">',
  );

  const overrideCss =
    styleBlocks.length > 0
      ? `/* Preview-only dark-mode simulation */:root{color-scheme:dark;}${styleBlocks.join('\n')}`
      : '/* Fallback preview simulation when email defines no dark-mode CSS */:root{color-scheme:dark;}body{background-color:#120f10!important;color:#f7efeb!important;}';

  const injection = `<style data-maevelle-preview-dark="true">${overrideCss}</style>`;
  if (/<\/head>/i.test(normalized)) {
    return normalized.replace(/<\/head>/i, `${injection}</head>`);
  }
  return `${injection}${normalized}`;
}

/** Formats a sender display header cleanly into display name + mailbox address. */
export function parseSenderParts(from: string | undefined): {
  readonly displayName: string;
  readonly address: string;
} {
  const trimmed = from?.trim() ?? '';
  const match = /^(.*?)<([^>]+)>$/.exec(trimmed);
  if (match) {
    return {
      displayName: match[1]?.trim().replace(/^["']|["']$/g, '') || 'Maevelle',
      address: match[2]?.trim() || trimmed,
    };
  }
  if (trimmed.includes('@')) {
    return { displayName: 'Maevelle', address: trimmed };
  }
  return { displayName: trimmed || 'Maevelle', address: 'Not available' };
}
