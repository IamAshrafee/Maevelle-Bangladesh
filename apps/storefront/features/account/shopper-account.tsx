'use client';

import { useState, useSyncExternalStore, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PrivacyChoices } from '@/components/layout/privacy-choices';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cartStore } from '@/features/cart/browser-runtime';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';
import { StorefrontClientApiError } from '@/lib/api/client/http';

type Mode = 'sign-in' | 'register' | 'forgot' | 'verification';
const copy = {
  'sign-in': {
    title: 'Sign in',
    hint: 'Access your saved products and shopping bag.',
    submit: 'Sign in',
  },
  register: {
    title: 'Create account',
    hint: 'Keep your favorites across devices.',
    submit: 'Create account',
  },
  forgot: {
    title: 'Forgot password?',
    hint: 'Enter your email to request a password reset link.',
    submit: 'Send reset link',
  },
  verification: {
    title: 'Verify your email',
    hint: 'Enter the email address you used to create your account.',
    submit: 'Send verification link',
  },
};

export function ShopperAccount({
  initialMode,
  returnTo,
}: {
  initialMode: Mode;
  returnTo?: string | undefined;
}) {
  const router = useRouter();
  const wishlist = useSyncExternalStore(
    wishlistStore.subscribe,
    wishlistStore.getSnapshot,
    wishlistStore.getServerSnapshot,
  );
  const { scope, check } = useShopperAuthority();
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const signedIn = scope.status === 'account';

  function changeMode(next: Mode) {
    setMode(next);
    setError('');
    setMessage('');
    setPassword('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'register') {
        await shopperAuthRequest('sign-up/email', { name: name.trim(), email, password });
        changeMode('verification');
        setMessage('Check your inbox for a verification link. You can request a new link below.');
      } else if (mode === 'forgot') {
        await shopperAuthRequest('request-password-reset', { email });
        setMessage('If this email is eligible, check your inbox for a reset link.');
      } else if (mode === 'verification') {
        await shopperAuthRequest('send-verification-email', { email });
        setMessage('If verification is needed, check your inbox for a new link.');
      } else {
        cartStore.ownerTransition('begin');
        try {
          await shopperAuthRequest('sign-in/email', { email, password });
        } finally {
          cartStore.ownerTransition('settled');
        }
        if ((await check()).status !== 'account')
          throw new Error('Sign-in could not be confirmed. Try again.');
        await wishlistStore.afterSignIn();
        if (returnTo) router.replace(returnTo);
        setMessage('You are signed in.');
      }
      setPassword('');
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.code === 'EMAIL_NOT_VERIFIED') {
        changeMode('verification');
        setError('Verify your email before signing in. You can request a new link below.');
      } else setError(caught instanceof Error ? caught.message : 'Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError('');
    setMessage('');
    cartStore.ownerTransition('begin');
    let signedOut = false;
    try {
      await shopperAuthRequest('sign-out', {});
      signedOut = true;
    } catch {
      const result = await check();
      signedOut = result.status === 'guest' || result.status === 'expired';
      if (!signedOut) setError('Sign-out could not be confirmed. Try again.');
    } finally {
      cartStore.ownerTransition('settled', signedOut);
      if (signedOut) {
        wishlistStore.signOut();
        setEmail('');
        setName('');
        changeMode('sign-in');
        setMessage('You are signed out.');
      }
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto min-h-[65vh] max-w-xl px-4 py-10 sm:px-6 sm:py-16">
      <section className="rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-8">
        <h1 className="text-3xl font-semibold text-on-surface">
          {signedIn ? 'Your account' : copy[mode].title}
        </h1>
        {scope.status === 'checking' ? (
          <p role="status" className="mt-6 text-on-surface-variant">
            Checking your session…
          </p>
        ) : scope.status === 'unavailable' ? (
          <div className="mt-6 space-y-3">
            <p role="status">Your account session could not be checked.</p>
            <Button variant="outline" onClick={() => void check()}>
              Retry session check
            </Button>
          </div>
        ) : scope.status === 'account' ? (
          <>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <Link
                href={returnTo?.startsWith('/account/orders') ? returnTo : '/account/orders'}
                className="inline-flex min-h-12 items-center font-semibold text-primary underline"
              >
                {returnTo?.startsWith('/account/orders') ? 'Return to orders' : 'My Orders'}
              </Link>
              <Link
                className="inline-flex min-h-12 items-center font-semibold text-primary underline"
                href="/account/addresses"
              >
                {returnTo === '/account/addresses' ? 'Return to saved addresses' : 'Saved Addresses'}
              </Link>
              <Link
                className="inline-flex min-h-12 items-center font-semibold text-primary underline"
                href="/wishlist"
              >
                View wishlist
              </Link>
              <Link
                className="inline-flex min-h-12 items-center font-semibold text-primary underline"
                href="/cart"
              >
                View your bag
              </Link>
              <Button loading={busy} onClick={() => void signOut()} variant="outline">
                Sign out
              </Button>
            </div>
            <section
              aria-labelledby="account-privacy-title"
              className="mt-6 border-t border-border-subtle pt-5"
            >
              <h2 id="account-privacy-title" className="text-body-md font-semibold">
                Privacy
              </h2>
              <p className="mt-1 text-body-sm text-on-surface-variant">
                Manage optional measurement for your account and this browser.
              </p>
              <PrivacyChoices />
            </section>
            {wishlist.ownerPartition === scope.partition && wishlist.message && (
              <p
                role={
                  wishlist.sync === 'error' || wishlist.sync === 'conflicted' ? 'alert' : 'status'
                }
                className="mt-4 rounded-lg border border-border p-3 text-sm"
              >
                {wishlist.message}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="mt-3 text-on-surface-variant">{copy[mode].hint}</p>
            <form method="post" className="mt-6 space-y-5" onSubmit={(event) => void submit(event)}>
              {mode === 'register' && (
                <label className="block space-y-2 text-sm font-medium">
                  Name
                  <Input
                    autoComplete="name"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
              )}
              <label className="block space-y-2 text-sm font-medium">
                Email
                <Input
                  autoComplete="email"
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              {(mode === 'sign-in' || mode === 'register') && (
                <label className="block space-y-2 text-sm font-medium">
                  Password
                  <Input
                    autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                    type="password"
                    showPasswordToggle
                    required
                    minLength={mode === 'register' ? 12 : undefined}
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  {mode === 'register' && (
                    <span className="text-on-surface-variant">Use at least 12 characters.</span>
                  )}
                </label>
              )}
              <Button fullWidth loading={busy} type="submit">
                {copy[mode].submit}
              </Button>
            </form>
            <div className="mt-4 flex flex-wrap gap-x-5 text-sm">
              {mode !== 'sign-in' && (
                <button
                  disabled={busy}
                  className="min-h-12 text-primary underline"
                  type="button"
                  onClick={() => changeMode('sign-in')}
                >
                  Sign in
                </button>
              )}
              {mode === 'sign-in' && (
                <>
                  <button
                    disabled={busy}
                    className="min-h-12 text-primary underline"
                    type="button"
                    onClick={() => changeMode('register')}
                  >
                    Create account
                  </button>
                  <button
                    disabled={busy}
                    className="min-h-12 text-primary underline"
                    type="button"
                    onClick={() => changeMode('forgot')}
                  >
                    Forgot password?
                  </button>
                  <button
                    disabled={busy}
                    className="min-h-12 text-primary underline"
                    type="button"
                    onClick={() => changeMode('verification')}
                  >
                    Resend verification
                  </button>
                </>
              )}
            </div>
          </>
        )}
        {message && (
          <p role="status" className="mt-5 rounded-lg bg-primary-subtle p-3 text-sm">
            {message}
          </p>
        )}
        {scope.status === 'expired' && !error && !message && (
          <p role="status" className="mt-5 text-sm text-on-surface-variant">
            Your session expired. Sign in to continue.
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="mt-5 rounded-lg bg-error-container p-3 text-sm text-on-error-container"
          >
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
