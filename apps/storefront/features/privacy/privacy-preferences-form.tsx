'use client';

import { useId, useState } from 'react';
import type { PrivacyPreferencesDto } from '@maevelle/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/selection-control';

const expiryFormat = new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium' });

export function PrivacyPreferencesForm({
  snapshot,
  saving,
  onSave,
}: {
  snapshot: PrivacyPreferencesDto;
  saving: boolean;
  onSave(analytics: boolean, advertising: boolean): void;
}) {
  const detailsId = useId();
  const advertisingAvailable = snapshot.externalDispatchEnabled;
  const savedAnalytics = snapshot.purposes.ANALYTICS.effectiveDecision === 'GRANTED';
  const savedAdvertising =
    advertisingAvailable && snapshot.purposes.ADVERTISING.effectiveDecision === 'GRANTED';
  const [analytics, setAnalytics] = useState(savedAnalytics);
  const [advertising, setAdvertising] = useState(savedAdvertising);
  const changed = analytics !== savedAnalytics || advertising !== savedAdvertising;

  const activeExpiries = Object.entries(snapshot.purposes).filter(
    ([purpose, { effectiveDecision, expiresAt }]) =>
      !(purpose === 'ADVERTISING' && !advertisingAvailable) &&
      effectiveDecision !== 'UNKNOWN' &&
      Boolean(expiresAt) &&
      Date.parse(expiresAt!) > Date.now(),
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) onSave(analytics, advertising);
      }}
    >
      {/* Essential category */}
      <div className="rounded-2xl border border-border-subtle bg-surface-container-low/75 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-body-sm font-semibold text-on-surface">Essential features</p>
          <Badge variant="neutral">Always active</Badge>
        </div>
        <p className="mt-1 text-caption leading-relaxed text-on-surface-variant">
          Required for security, your shopping bag, checkout, and order tracking.
        </p>
      </div>

      {/* Optional measurement categories */}
      <fieldset className="min-w-0" disabled={saving}>
        <legend className="mb-2 px-0.5 text-caption font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
          Optional measurement
        </legend>
        <div className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-lowest">
          <Checkbox
            aria-describedby={`${detailsId}-analytics`}
            aria-label="Store analytics"
            checked={analytics}
            className="min-h-14 px-4 py-3.5 transition-colors hover:bg-surface-container-low/40 has-[:focus-visible]:z-10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
            description={
              <span id={`${detailsId}-analytics`}>
                Helps us understand what shoppers love and improve speed, layout, and stock.
              </span>
            }
            label="Store analytics"
            name="analytics"
            onChange={(event) => setAnalytics(event.target.checked)}
          />
          {advertisingAvailable ? (
            <Checkbox
              aria-describedby={`${detailsId}-advertising`}
              aria-label="Advertising measurement"
              checked={advertising}
              className="min-h-14 px-4 py-3.5 transition-colors hover:bg-surface-container-low/40 has-[:focus-visible]:z-10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
              description={
                <span id={`${detailsId}-advertising`}>
                  Helps measure how Maevelle’s ads perform.
                </span>
              }
              label="Advertising measurement"
              name="advertising"
              onChange={(event) => setAdvertising(event.target.checked)}
            />
          ) : (
            <div className="px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="text-body-sm font-medium text-on-surface-variant">
                  Advertising measurement
                </p>
                <Badge variant="neutral">Not active</Badge>
              </div>
              <p className="mt-1 text-caption leading-relaxed text-on-surface-variant/85">
                Maevelle is not currently using third-party ad measurement.
              </p>
            </div>
          )}
        </div>
      </fieldset>

      {/* Scope & unsaved cue */}
      <div className="space-y-1 text-caption text-on-surface-variant">
        <p>
          {snapshot.scope === 'ACCOUNT'
            ? 'Applies to your account and this browser. Other devices may ask you to confirm.'
            : 'Applies to this browser only. You can change this anytime from the footer.'}
        </p>
        {changed ? (
          <p className="font-semibold text-primary">
            Unsaved changes — tap Save choices to apply.
          </p>
        ) : null}
      </div>

      {/* Balanced rounded-full actions (stacked on narrow mobile, side-by-side on sm+) */}
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center">
        <Button
          aria-disabled={saving || undefined}
          className="min-h-11 w-full rounded-full px-5 whitespace-normal aria-disabled:opacity-55 sm:flex-1"
          onClick={() => {
            if (!saving) onSave(false, false);
          }}
          type="button"
          variant="outline"
        >
          Use essentials only
        </Button>
        <Button
          aria-disabled={saving || undefined}
          className="min-h-11 w-full rounded-full px-5 whitespace-normal aria-disabled:opacity-55 sm:flex-1"
          loading={saving}
          loadingLabel="Saving…"
          type="submit"
        >
          Save choices
        </Button>
      </div>

      {activeExpiries.length > 0 ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-on-surface-variant/80">
          {activeExpiries.map(([purpose, { expiresAt }]) => (
            <p key={purpose}>
              {purpose === 'ANALYTICS' ? 'Analytics' : 'Advertising'} choice renews{' '}
              <time dateTime={expiresAt!}>{expiryFormat.format(new Date(expiresAt!))}</time>
            </p>
          ))}
        </div>
      ) : null}
    </form>
  );
}
