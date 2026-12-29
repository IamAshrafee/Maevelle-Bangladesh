'use client';

import { useEffect, useState } from 'react';
import type { ShopperAuthFunnelSummary } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { PagePanel } from '@/components/ui/page-shell';
import { fetchApiData } from '@/lib/api';

function formatAvgVerify(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export function ShopperAuthFunnel() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [open, setOpen] = useState(true);
  const [summary, setSummary] = useState<ShopperAuthFunnelSummary>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    setLoading(true);
    setError('');
    void fetchApiData<ShopperAuthFunnelSummary>(
      `/admin/shopper-accounts/funnel?days=${days}`,
      { signal: abort.signal },
    )
      .then((data) => {
        if (!abort.signal.aborted) setSummary(data);
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Funnel metrics unavailable.');
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [days, open]);

  const kpis = summary
    ? [
        {
          label: 'Sign-ups',
          value: String(summary.signupsCreated),
          hint:
            summary.postCheckoutSignups > 0
              ? `${summary.postCheckoutSignups} post-checkout`
              : 'Account registrations',
        },
        {
          label: 'Verified',
          value: `${summary.verifiedTotal} (${summary.verificationRatePercent}%)`,
          hint: `${summary.verifiedByOtp} OTP · ${summary.verifiedByLink} link`,
        },
        {
          label: 'First sign-ins',
          value: String(summary.firstSignIns),
          hint: `Avg verify ${formatAvgVerify(summary.avgVerifySeconds)}`,
        },
        {
          label: 'Resends',
          value: String(summary.verificationResent),
          hint: `${summary.verificationSent} initial sent`,
        },
        {
          label: '429 limits',
          value: String(summary.rateLimitedCount),
          hint: 'Rate-limited attempts',
        },
      ]
    : [];

  return (
    <PagePanel className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Access funnel (aggregate)</h2>
          <p className="text-xs text-muted-foreground">
            Privacy-safe counts only — no emails, IPs, or personal identifiers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {open &&
            ([7, 30, 90] as const).map((windowDays) => (
              <Button
                key={windowDays}
                aria-pressed={days === windowDays}
                onClick={() => setDays(windowDays)}
                size="sm"
                type="button"
                variant={days === windowDays ? 'default' : 'outline'}
              >
                {windowDays}d
              </Button>
            ))}
          <Button
            onClick={() => setOpen((value) => !value)}
            size="sm"
            type="button"
            variant="ghost"
          >
            {open ? 'Hide' : 'Show'}
          </Button>
        </div>
      </div>

      {!open ? null : loading && !summary ? (
        <p className="text-xs text-muted-foreground" role="status">
          Loading funnel metrics…
        </p>
      ) : error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {kpis.map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-border bg-card p-3 shadow-2xs"
            >
              <p className="text-xs font-medium text-muted-foreground">{item.label}</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
                {item.value}
              </p>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {item.hint}
              </p>
            </div>
          ))}
        </div>
      )}
    </PagePanel>
  );
}
