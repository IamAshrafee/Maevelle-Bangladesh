'use client';

import { AccountSupportButton } from '../account-support-button';
import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { cartStore } from '@/features/cart/browser-runtime';
import { profileConfirmationHref, profilePath } from '../account-routes';
import { ShopperAccountAccess } from '../shopper-account-access';
import { profileRequest } from './profile-api';

export function EmailChangeConfirmation({ requestId }: { requestId?: string | undefined }) {
  const path = profileConfirmationHref(requestId);
  if (!path || !requestId)
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <h1 className="font-serif text-3xl font-semibold">Email change link unavailable</h1>
        <p className="mt-3">
          Open the confirmation link from your new inbox or request a fresh link.
        </p>
        <Link
          className="mt-4 inline-flex min-h-12 items-center text-primary underline"
          href={profilePath}
        >
          Profile &amp; Security
        </Link>
        <div className="mt-3">
          <AccountSupportButton />
        </div>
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
    <section className="min-w-0 rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-6">
      <h1 className="font-serif text-3xl font-semibold">Confirm email change</h1>
      <p className="my-4">
        After confirming, sign in with your new email address. Your other sessions will be signed
        out.
      </p>
      {error && (
        <p className="mb-4 text-error" role="alert">
          {error}
        </p>
      )}
      <Button loading={busy} onClick={() => void confirm()}>
        Confirm email change
      </Button>
    </section>
  );
}
