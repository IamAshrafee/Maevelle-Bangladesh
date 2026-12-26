'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { cartStore } from '@/features/cart/browser-runtime';
import { profileConfirmationHref, profilePath } from '../account-routes';
import { AccountSupportButton } from '../account-support-button';
import { ShopperAccountAccess } from '../shopper-account-access';
import { profileRequest } from './profile-api';

export function EmailChangeConfirmation({ requestId }: { requestId?: string | undefined }) {
  const path = profileConfirmationHref(requestId);
  if (!path || !requestId)
    return (
      <main className="mx-auto min-h-[65svh] max-w-md px-4 py-10 sm:px-6 sm:py-16">
        <section className="rounded-3xl border border-border-subtle bg-surface-container-lowest p-6 sm:p-8">
          <h1 className="font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
            Link unavailable
          </h1>
          <Notice className="mt-4" variant="warning">
            Open the confirmation link from your new inbox or request a fresh link from Profile &amp; Security.
          </Notice>
          <div className="mt-5 flex justify-center">
            <Link
              className="inline-flex min-h-11 items-center text-body-sm font-semibold text-primary underline underline-offset-4 press-link"
              href={profilePath}
            >
              Go to Profile &amp; Security
            </Link>
          </div>
          <div className="mt-5 flex justify-center border-t border-border-subtle pt-5">
            <AccountSupportButton />
          </div>
        </section>
      </main>
    );
  return (
    <ShopperAccountAccess
      title="Confirm email change"
      purpose="confirm your new email"
      path={path}
      section="profile"
    >
      {(partition) => <Confirmation partition={partition} requestId={requestId} />}
    </ShopperAccountAccess>
  );
}

function Confirmation({ partition, requestId }: { partition: string; requestId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await profileRequest(partition, '/email-change/confirmation', {
        method: 'POST',
        data: { request: requestId },
      });
      cartStore.ownerTransition('settled', true);
      window.location.assign('/account?notice=email-changed');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Email change could not be confirmed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="min-w-0 max-w-lg rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-6">
      <h1 className="font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
        Confirm email change
      </h1>
      <p className="my-4 text-body-sm text-on-surface-variant">
        After confirming, sign in with your new email address. Your other sessions will be signed out.
      </p>
      {error && (
        <Notice className="mb-4" variant="danger">
          {error}
        </Notice>
      )}
      <Button className="rounded-full" loading={busy} onClick={() => void confirm()}>
        Confirm email change
      </Button>
    </section>
  );
}
