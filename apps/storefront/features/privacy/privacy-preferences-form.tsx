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

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) onSave(analytics, advertising);
      }}
    >
      <div className="rounded-xl bg-surface-container-low px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-body-sm font-semibold">Essential features</p>
          <Badge variant="neutral">Always on</Badge>
        </div>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          Keep the store secure and make your bag, checkout, and order support work.
        </p>
      </div>

      <fieldset className="min-w-0" disabled={saving}>
        <legend className="mb-2 text-body-sm font-semibold">Optional measurement</legend>
        <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle">
          <Checkbox
            aria-describedby={`${detailsId}-analytics`}
            aria-label="Store analytics"
            checked={analytics}
            className="min-h-12 px-4 py-3 has-[:focus-visible]:z-10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
            description={
              <span id={`${detailsId}-analytics`}>
                Help Maevelle understand how shoppers use the store and what to improve.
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
              className="min-h-12 px-4 py-3 has-[:focus-visible]:z-10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
              description={
                <span id={`${detailsId}-advertising`}>
                  Help measure how Maevelle’s ads perform.
                </span>
              }
              label="Advertising measurement"
              name="advertising"
              onChange={(event) => setAdvertising(event.target.checked)}
            />
          ) : (
            <div className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="text-body-sm font-semibold">Advertising measurement</p>
                <Badge variant="neutral">Currently off</Badge>
              </div>
              <p className="mt-1 text-body-sm text-on-surface-variant">
                Maevelle hasn’t enabled this feature.
              </p>
            </div>
          )}
        </div>
      </fieldset>

      <p className="text-body-sm text-on-surface-variant">
        {snapshot.scope === 'ACCOUNT'
          ? 'Choices apply to your account and this browser. Other browsers may ask you to confirm.'
          : 'Choices apply to this browser.'}
      </p>
      {changed ? (
        <p className="text-body-sm font-semibold text-on-surface">Save to apply your changes.</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          aria-disabled={saving || undefined}
          className="min-w-0 flex-1 whitespace-normal aria-disabled:opacity-55"
          onClick={() => {
            if (!saving) onSave(false, false);
          }}
          variant="outline"
        >
          Use essentials only
        </Button>
        <Button
          aria-disabled={saving || undefined}
          className="min-w-0 flex-1 whitespace-normal aria-disabled:opacity-55"
          type="submit"
        >
          Save choices
        </Button>
      </div>

      {Object.entries(snapshot.purposes).map(([purpose, { effectiveDecision, expiresAt }]) => {
        if (
          (purpose === 'ADVERTISING' && !advertisingAvailable) ||
          effectiveDecision === 'UNKNOWN' ||
          !expiresAt ||
          Date.parse(expiresAt) <= Date.now()
        )
          return null;
        return (
          <p className="text-caption text-on-surface-variant" key={purpose}>
            {purpose === 'ANALYTICS' ? 'Analytics' : 'Advertising'} choice expires{' '}
            <time dateTime={expiresAt}>{expiryFormat.format(new Date(expiresAt))}</time>.
          </p>
        );
      })}
    </form>
  );
}
