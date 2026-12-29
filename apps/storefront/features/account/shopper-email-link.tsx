'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { PasswordInput } from '@/components/ui/password-input';
import { cartStore } from '@/features/cart/browser-runtime';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';
import { advanceFocusOnEnter } from '@/lib/forms/mobile-form-utils';
import { AccountSupportButton } from './account-support-button';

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
  const { scope } = useShopperAuthority();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [alreadyVerified, setAlreadyVerified] = useState(false);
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
    try {
      const result = await shopperAuthRequest<{ success?: boolean; alreadyVerified?: boolean }>(
        reset ? 'reset-password' : 'verify-email',
        {
          request,
          ...(reset ? { newPassword: password } : {}),
        },
      );
      if (reset) {
        cartStore.ownerTransition('settled', true);
      } else if (result?.alreadyVerified) {
        setAlreadyVerified(true);
      }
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
      setBusy(false);
    }
  }

  const signInHref = reset
    ? '/account?notice=password-changed'
    : '/account?notice=email-verified';

  return (
    <main className="mx-auto min-h-[65svh] max-w-md px-4 py-10 sm:px-6 sm:py-16">
      <section className="rounded-3xl border border-border-subtle bg-surface-container-lowest p-6 sm:p-8">
        <h1 className="font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
          {reset ? 'Reset your password' : 'Verify your email'}
        </h1>
        {!complete && !invalidLink && scope.status === 'account' && (
          <Notice className="mt-4" variant="info">
            {reset
              ? 'You are currently signed in in this browser. Resetting a password will sign out active sessions for the account tied to this link.'
              : 'You are currently signed in in this browser. Confirming applies only to the account tied to this email link.'}
          </Notice>
        )}
        {complete ? (
          <div className="mt-5 space-y-5">
            <Notice variant="success">
              {reset
                ? 'Password changed. Sign in with your new password.'
                : alreadyVerified
                  ? 'This email address is already verified. You can sign in now.'
                  : 'Email verified. You can now sign in to your Maevelle account.'}
            </Notice>
            <Link
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-6 text-body-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href={signInHref}
            >
              Continue to sign in
            </Link>
          </div>
        ) : invalidLink ? (
          <Notice className="mt-5" variant="warning">
            This link is invalid, already used, or expired (links expire after 14 minutes). Request a fresh link to continue.
          </Notice>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
            {reset ? (
              <>
                <Field id="new-shopper-password" label="New password" required>
                  <PasswordInput
                    autoComplete="new-password"
                    enterKeyHint="next"
                    id="new-shopper-password"
                    maxLength={128}
                    minLength={12}
                    onChange={(event) => setPassword(event.target.value)}
                    onKeyDown={(event) => advanceFocusOnEnter(event, 'confirm-shopper-password')}
                    required
                    showRequirements
                    showStrength
                    sizeVariant="lg"
                    value={password}
                  />
                </Field>
                <Field id="confirm-shopper-password" label="Confirm new password" required>
                  <PasswordInput
                    autoComplete="new-password"
                    enterKeyHint="done"
                    id="confirm-shopper-password"
                    matchValue={password}
                    maxLength={128}
                    minLength={12}
                    onChange={(event) => setConfirmation(event.target.value)}
                    required
                    sizeVariant="lg"
                    value={confirmation}
                  />
                </Field>
              </>
            ) : (
              <p className="text-body-sm text-on-surface-variant">
                Confirm your email address to finish setting up your Maevelle account.
              </p>
            )}
            <Button fullWidth className="mt-2 rounded-full" loading={busy} type="submit">
              {reset ? 'Change password' : 'Verify email'}
            </Button>
          </form>
        )}
        {error && (
          <Notice className="mt-4" variant="danger">
            {error}
          </Notice>
        )}
        {!complete && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-body-sm font-semibold">
            {invalidLink && (
              <Link
                className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 press-link"
                href={reset ? '/account?view=forgot' : '/account?view=verification'}
              >
                Request a new link
              </Link>
            )}
            <Link
              className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 press-link"
              href="/account"
            >
              Go to sign in
            </Link>
          </div>
        )}
        <div className="mt-5 flex justify-center border-t border-border-subtle pt-5">
          <AccountSupportButton />
        </div>
      </section>
    </main>
  );
}
