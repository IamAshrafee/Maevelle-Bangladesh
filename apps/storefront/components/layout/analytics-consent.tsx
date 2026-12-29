'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { StorefrontMeasurement } from '@/components/analytics/storefront-measurement';
import { Button } from '@/components/ui/button';
import { CheckIcon } from '@/components/ui/icons';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Notice } from '@/components/ui/notice';
import { Spinner } from '@/components/ui/spinner';
import {
  PrivacyChoiceNotice,
  privacyDockPlacement,
} from '@/features/privacy/privacy-choice-notice';
import { PrivacyPreferencesForm } from '@/features/privacy/privacy-preferences-form';
import { usePrivacyPreferences } from '@/features/privacy/use-privacy-preferences';
import {
  loadPrivacyPreferences,
  privacySnapshotKey,
  savePrivacyChoices,
} from '@/lib/analytics/consent';
import { openPrivacyChoicesEvent, privacyDialogId } from './privacy-choices';

const deferralKey = 'maevelle_privacy_notice_deferred_v1';
const deferralTtlMs = 30 * 24 * 60 * 60 * 1000;
const privacyPolicyPath = '/policies/privacy';

function previousDeferral(): string | null {
  try {
    const raw = window.localStorage.getItem(deferralKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { policy?: unknown; expiresAt?: unknown };
    if (
      typeof parsed?.policy === 'string' &&
      typeof parsed?.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      return parsed.policy;
    }
    window.localStorage.removeItem(deferralKey);
    return null;
  } catch {
    return null;
  }
}

export function AnalyticsConsent() {
  const pathname = usePathname();
  const state = usePrivacyPreferences();
  const notice = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const dismissedDuringSave = useRef(false);
  const [open, setOpen] = useState(false);
  const [quickPolicy, setQuickPolicy] = useState<string | null>(null);
  const [deferred, setDeferred] = useState(previousDeferral);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const reopen = () => setOpen(true);
    window.addEventListener(openPrivacyChoicesEvent, reopen);
    return () => window.removeEventListener(openPrivacyChoicesEvent, reopen);
  }, []);

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 5500);
    return () => window.clearTimeout(timer);
  }, [saved]);

  const { snapshot, message, phase } = state;
  const saving = phase === 'saving';
  const pendingRead = phase === 'loading' || phase === 'unresolved';
  const status = saving ? 'Saving your choices…' : pendingRead ? 'Loading your choices…' : '';
  const problem = phase === 'conflict' || phase === 'unavailable' ? message : undefined;
  const quickProblem = quickPolicy && problem ? problem : undefined;
  const policy = snapshot?.policyVersion ?? quickPolicy;
  const undecided =
    snapshot &&
    Object.values(snapshot.purposes).some(
      ({ effectiveDecision }) => effectiveDecision === 'UNKNOWN',
    );
  const showNotice =
    policy && deferred !== policy && (undecided || quickProblem || (quickPolicy && status));

  useEffect(() => {
    if (open && problem && document.activeElement === document.body) {
      feedback.current?.focus({ preventScroll: true });
    }
  }, [open, problem]);

  function releaseNoticeFocus() {
    if (notice.current?.contains(document.activeElement)) {
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }
  }

  function defer() {
    if (!policy) return;
    dismissedDuringSave.current = true;
    releaseNoticeFocus();
    setDeferred(policy);
    setQuickPolicy(null);
    try {
      window.localStorage.setItem(
        deferralKey,
        JSON.stringify({ policy, expiresAt: Date.now() + deferralTtlMs }),
      );
    } catch {
      // The current page still remembers the deferral.
    }
  }

  async function save(analytics: boolean, advertising: boolean) {
    dismissedDuringSave.current = false;
    setSaved(false);
    if (!(await savePrivacyChoices(analytics, advertising))) return;
    releaseNoticeFocus();
    setOpen(false);
    setQuickPolicy(null);
    if (!dismissedDuringSave.current) setSaved(true);
  }

  return (
    <>
      <StorefrontMeasurement />
      <div
        aria-atomic="true"
        className={saved && !open && !showNotice ? privacyDockPlacement : 'sr-only'}
        role="status"
      >
        {saved && !open && !showNotice ? (
          <div className="flex w-fit items-center gap-2 rounded-full border border-border-subtle bg-surface-container-lowest/96 px-3.5 py-2 text-caption font-medium text-on-surface shadow-floating backdrop-blur-md">
            <span
              aria-hidden="true"
              className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
            >
              <CheckIcon size={12} strokeWidth="3" />
            </span>
            <span>Privacy choices saved.</span>
          </div>
        ) : !open && quickPolicy && status ? (
          status
        ) : null}
      </div>
      {showNotice ? (
        <PrivacyChoiceNotice
          advertisingAvailable={snapshot?.externalDispatchEnabled === true}
          pending={status}
          issue={quickProblem}
          onCustomize={() => {
            setOpen(true);
            if (phase === 'unavailable') void loadPrivacyPreferences();
          }}
          onDefer={defer}
          onSave={(analytics, advertising) => {
            setQuickPolicy(policy);
            void save(analytics, advertising);
          }}
          surfaceRef={notice}
        />
      ) : null}
      <ModalDialog
        description="Choose what Maevelle can measure. Your preferences never affect shopping or checkout."
        fallbackFocusSelector="#main-content"
        id={privacyDialogId}
        onClose={() => setOpen(false)}
        open={open}
        title="Privacy choices"
      >
        {open ? (
          <div className="space-y-4">
            {problem ? (
              <Notice
                className="focus:outline-none"
                ref={feedback}
                role="status"
                tabIndex={-1}
                variant="warning"
              >
                {problem}
              </Notice>
            ) : state.locallyPaused && snapshot ? (
              <Notice icon={null} variant="neutral">
                Optional measurement is paused on this page. Save your choices to apply them.
              </Notice>
            ) : null}
            {status ? (
              <p
                className="flex items-center gap-2 text-caption text-on-surface-variant"
                role="status"
              >
                <Spinner aria-hidden="true" size="sm" />
                <span>{status}</span>
              </p>
            ) : null}
            {phase === 'unavailable' ? (
              <Button
                className="w-full rounded-full sm:w-auto"
                onClick={() => void loadPrivacyPreferences()}
                variant="outline"
              >
                Reload privacy choices
              </Button>
            ) : null}
            {snapshot ? (
              <PrivacyPreferencesForm
                key={privacySnapshotKey(snapshot)}
                onSave={(analytics, advertising) => void save(analytics, advertising)}
                saving={saving}
                snapshot={snapshot}
              />
            ) : null}
            {pathname !== privacyPolicyPath ? (
              <div className="border-t border-border-subtle pt-3">
                <Link
                  className="inline-flex min-h-9 items-center rounded-sm text-caption font-medium text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
                  href={privacyPolicyPath}
                  onNavigate={() => setOpen(false)}
                >
                  Read our full privacy policy
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </ModalDialog>
    </>
  );
}
