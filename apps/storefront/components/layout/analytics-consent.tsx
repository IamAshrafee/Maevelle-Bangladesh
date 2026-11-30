'use client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { PrivacyPreferencesForm } from '@/features/privacy/privacy-preferences-form';
import { usePrivacyPreferences } from '@/features/privacy/use-privacy-preferences';
import {
  loadPrivacyPreferences,
  currentObservationAuthority,
  savePrivacyChoices,
} from '@/lib/analytics/consent';
import { StorefrontMeasurement } from '@/components/analytics/storefront-measurement';

export function AnalyticsConsent() {
  const state = usePrivacyPreferences();
  const [open, setOpen] = useState(false),
    [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    const reopen = () => {
      setOpen(true);
      void loadPrivacyPreferences();
    };
    window.addEventListener('maevelle:open-consent', reopen);
    return () => window.removeEventListener('maevelle:open-consent', reopen);
  }, []);
  const undecided =
    state.snapshot &&
    Object.values(state.snapshot.purposes).some((v) => v.effectiveDecision === 'UNKNOWN');
  const key = state.snapshot
    ? `${state.snapshot.context}:${state.snapshot.purposes.ANALYTICS.revision}:${state.snapshot.purposes.ANALYTICS.browserRevision}:${state.snapshot.purposes.ADVERTISING.revision}:${state.snapshot.purposes.ADVERTISING.browserRevision}`
    : 'loading';
  return (
    <>
      <StorefrontMeasurement />
      {!open && (
        <span className="sr-only" role="status" aria-live="polite">
          {state.message}
        </span>
      )}
      {!open && !dismissed && undecided ? (
        <aside
          aria-label="Privacy choices"
          className="pointer-events-auto max-h-[42dvh] w-full max-w-lg self-center overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface-container-lowest p-3 shadow-lg min-[35rem]:col-start-1 min-[35rem]:row-start-1 min-[35rem]:justify-self-center"
        >
          <p className="text-body-md font-semibold">Your privacy choices</p>
          <p className="mt-0.5 text-body-sm text-on-surface-variant">
            Optional measurement stays off until you choose.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              className="min-h-12"
              size="sm"
              variant="outline"
              onClick={() => void savePrivacyChoices(false, false)}
            >
              Decline optional purposes
            </Button>
            <Button className="min-h-12" size="sm" variant="outline" onClick={() => setOpen(true)}>
              Choose preferences
            </Button>
            <Button
              className="min-h-12"
              size="sm"
              variant="ghost"
              onClick={() => setDismissed(true)}
            >
              Not now
            </Button>
          </div>
        </aside>
      ) : null}
      <ModalDialog
        open={open}
        fallbackFocusSelector="[data-privacy-entry]"
        title="Privacy preferences"
        onClose={() => {
          setOpen(false);
          setDismissed(true);
        }}
        description="Choose analytics and advertising independently. Unknown choices keep optional measurement off."
      >
        <div className="space-y-4">
          {state.message ? (
            <p
              role="status"
              aria-live="polite"
              className="rounded-xl border border-border bg-surface-container-low p-3 text-body-sm"
            >
              {state.message}
            </p>
          ) : null}
          {state.phase === 'loading' || state.phase === 'unresolved' ? (
            <p role="status">Loading your current choices…</p>
          ) : null}
          {state.phase === 'unavailable' ? (
            <Button variant="outline" onClick={() => void loadPrivacyPreferences()}>
              Reload privacy choices
            </Button>
          ) : null}
          {state.snapshot ? (
            <PrivacyPreferencesForm
              key={key}
              snapshot={state.snapshot}
              busy={state.phase === 'saving'}
            />
          ) : null}
          {state.snapshot ? (
            <p className="text-caption text-on-surface-variant">
              {currentObservationAuthority()
                ? 'Optional first-party analytics is permitted for this session.'
                : 'Optional analytics is paused or not permitted here.'}{' '}
              {state.snapshot.externalDispatchEnabled
                ? 'Browser provider measurement follows your choices.'
                : 'Third-party measurement is inactive.'}
            </p>
          ) : null}
        </div>
      </ModalDialog>
    </>
  );
}
