import { currentCommerceConsent, permitsAnalytics } from './consent';

/** Creates the pseudonymous per-tab key used for funnel denominators. */
export function storefrontAnalyticsSessionId(): string {
  if (!permitsAnalytics(currentCommerceConsent())) return crypto.randomUUID();
  const key = 'maevelle_analytics_session';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}
