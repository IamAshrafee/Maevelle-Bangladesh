import { announcementLimits, type PublicAnnouncementDto } from '@maevelle/contracts';

function isSafeAnnouncementLink(href: string) {
  // eslint-disable-next-line no-control-regex -- Reject controls removed or normalized by URL parsing.
  if (/[\u0000-\u0020\u007f\\]/u.test(href)) return false;
  if (href.startsWith('/')) return !href.startsWith('//');
  try {
    const url = new URL(href);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Keep malformed optional marketing data from affecting the storefront header. */
export function readPublishedAnnouncements(input: unknown): PublicAnnouncementDto[] {
  if (!Array.isArray(input)) return [];
  const messages: PublicAnnouncementDto[] = [];
  const seen = new Set<string>();
  for (const value of input.slice(0, announcementLimits.visible)) {
    if (!value || typeof value !== 'object') continue;
    const { id, text, link, endsAt } = value;
    if (typeof id !== 'string' || !id || seen.has(id) || typeof text !== 'string' || !text.trim()) {
      continue;
    }
    if (endsAt !== null && (typeof endsAt !== 'string' || !Number.isFinite(Date.parse(endsAt)))) {
      continue;
    }
    const safeLink =
      typeof link?.label === 'string' &&
      link.label.trim() &&
      typeof link.href === 'string' &&
      isSafeAnnouncementLink(link.href)
        ? { label: link.label, href: link.href }
        : null;
    messages.push({ id, text, link: safeLink, endsAt });
    seen.add(id);
  }
  return messages;
}
