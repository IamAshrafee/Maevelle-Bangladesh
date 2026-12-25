'use client';

import { AccountSupportButton } from './account-support-button';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cartStore } from '@/features/cart/browser-runtime';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { advanceFocusOnEnter } from '@/lib/forms/mobile-form-utils';

export function ShopperEmailLink({
  mode,
  request,
  invalid,
}: {
  mode: 'verify' | 'reset';
  request?: string | undefined;
  invalid: boolean;
}) {
  const reset = mode === 'reset';
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [invalidLink, setInvalidLink] = useState(invalid || !request);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (reset && password !== confirmation) {
      setError('Enter the same password in both fields.');
      return;
    }
    setBusy(true);
    if (reset) cartStore.ownerTransition('begin');
    try {
      await shopperAuthRequest(reset ? 'reset-password' : 'verify-email', {
        request,
        ...(reset ? { newPassword: password } : {}),
      });
      setPassword('');
      setConfirmation('');
      setComplete(true);
    } catch (caught) {
      if (
        caught instanceof StorefrontClientApiError &&
        ['INVALID_TOKEN', 'TOKEN_EXPIRED', 'INVALID_EMAIL'].includes(caught.code)
      )
        setInvalidLink(true);
      else setError(caught instanceof Error ? caught.message : 'Try again in a moment.');
    } finally {
      if (reset) cartStore.ownerTransition('settled');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto min-h-[65vh] max-w-xl px-4 py-10 sm:px-6 sm:py-16">
      <section className="rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-8">
        <h1 className="text-3xl font-semibold text-on-surface">
          {reset ? 'Reset your password' : 'Verify your email'}
        </h1>
        {complete ? (
          <p role="status" className="mt-4 text-on-surface-variant">
            {reset
              ? 'Password changed. Sign in with your new password.'
              : 'Email verified. You can now sign in.'}
          </p>
        ) : invalidLink ? (
          <p role="alert" className="mt-4 text-on-surface-variant">
            This link is invalid or expired.
          </p>
        ) : (
          <form className="mt-6 space-y-5" onSubmit={(event) => void submit(event)}>
            {reset ? (
              <>
                <div className="space-y-2">
                  <label htmlFor="new-shopper-password">New password</label>
                  <Input
                    id="new-shopper-password"
                    type="password"
                    autoComplete="new-password"
                    enterKeyHint="next"
                    required
                    minLength={12}
                    maxLength={128}
                    value={password}
                    showPasswordToggle
                    aria-describedby="shopper-password-help"
                    onChange={(event) => setPassword(event.target.value)}
                    onKeyDown={(event) => advanceFocusOnEnter(event, 'confirm-shopper-password')}
                  />
                  <p id="shopper-password-help" className="text-sm text-on-surface-variant">
                    Use at least 12 characters.
                  </p>
                </div>
                <div className="space-y-2">
                  <label htmlFor="confirm-shopper-password">Confirm new password</label>
                  <Input
                    id="confirm-shopper-password"
                    type="password"
                    autoComplete="new-password"
                    enterKeyHint="done"
                    required
                    minLength={12}
                    maxLength={128}
                    value={confirmation}
                    showPasswordToggle
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </div>
              </>
            ) : (
              <p className="text-on-surface-variant">
                Confirm your email to finish setting up your Maevelle account.
              </p>
            )}
            <Button fullWidth loading={busy} type="submit">
              {reset ? 'Change password' : 'Verify email'}
            </Button>
          </form>
        )}
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-error-container p-3 text-on-error-container"
          >
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-4">
          {invalidLink && (
            <Link
              className="inline-flex min-h-12 items-center text-primary underline"
              href={reset ? '/account?view=forgot' : '/account?view=verification'}
            >
              Request a new link
            </Link>
          )}
          <Link
            className="inline-flex min-h-12 items-center text-primary underline"
            href="/account"
          >
            Go to sign in
          </Link>
        </div>
        <div className="mt-5">
          <AccountSupportButton />
        </div>
      </section>
    </main>
  );
}
