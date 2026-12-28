import type { FastifyBaseLogger } from 'fastify';

type AlertWindow = { until: number; count: number; accounts: Set<string>; cooldown: boolean };
const minute = 60_000;

export class TrafficAlerts {
  private readonly windows = new Map<string, AlertWindow>();

  shouldNotify(event: string, threshold: number, account?: string, now = Date.now()) {
    const previous = this.windows.get(event);
    const window =
      previous && previous.until > now
        ? previous
        : { until: now + 5 * minute, count: 0, accounts: new Set<string>(), cooldown: false };
    if (window.cooldown) return false;
    window.count++;
    if (account && window.accounts.size < 100) window.accounts.add(account);
    this.windows.set(event, window);
    if (window.count < threshold || (account && window.accounts.size < 5)) return false;
    this.windows.set(event, {
      until: now + 30 * minute,
      count: 0,
      accounts: new Set(),
      cooldown: true,
    });
    return true;
  }
}

export function dispatchTrafficAlert(event: string, logger: FastifyBaseLogger) {
  const endpoint = process.env.SECURITY_ALERT_WEBHOOK_URL;
  if (!endpoint) return;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return;
  }
  const slack =
    ['hooks.slack.com', 'hooks.slack-gov.com'].includes(url.hostname) &&
    url.pathname.startsWith('/services/');
  const discord = url.hostname === 'discord.com' && url.pathname.startsWith('/api/webhooks/');
  if (url.protocol !== 'https:' || url.username || url.password || url.port || (!slack && !discord))
    return;
  const message = 'Maevelle security alert: ' + event.replaceAll('_', ' ');
  void fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(2500),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(discord ? { content: message } : { text: message }),
  })
    .then((response) => {
      if (!response.ok)
        logger.warn({ event, status: response.status }, 'Security webhook delivery failed');
    })
    .catch(() => logger.warn({ event }, 'Security webhook delivery failed'));
}
