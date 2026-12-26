'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { LayoutGroup, m } from 'motion/react';
import { MAEVELLE_INDICATOR_SPRING } from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { cartStore } from '@/features/cart/browser-runtime';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';
import { advanceFocusOnEnter, normalizeEmailInput } from '@/lib/forms/mobile-form-utils';
import { AccountChecking } from './account-checking';
import { AccountLayout } from './account-layout';
import { AccountOverview } from './account-overview';
import { AccountSupportButton } from './account-support-button';

type Mode = 'sign-in' | 'register' | 'forgot' | 'verification';
const copy = {
  'sign-in': {
    title: 'Welcome back',
    hint: 'Sign in to view your orders, saved addresses, and wishlist.',
    submit: 'Sign in',
  },
  register: {
    title: 'Create your account',
    hint: 'Save your favorites, track deliveries, and check out effortlessly.',
    submit: 'Create account',
  },
  forgot: {
    title: 'Forgot password?',
    hint: 'Enter your email address to receive a secure password reset link.',
    submit: 'Send reset link',
  },
  verification: {
    title: 'Verify your email',
    hint: 'Enter the email address you used to create your Maevelle account.',
    submit: 'Send verification link',
  },
};

export function ShopperAccount({
  initialMode,
  returnTo,
  notice,
}: {
  initialMode: Mode;
  returnTo?: string | undefined;
  notice?: string | undefined;
}) {
  const router = useRouter();
  const { scope, check, accountLayoutKnown } = useShopperAuthority();
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState(notice ?? '');
  const [error, setError] = useState('');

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
    const trimmedEmail = normalizeEmailInput(email);
    if (trimmedEmail !== email) setEmail(trimmedEmail);
    try {
      if (mode === 'register') {
        await shopperAuthRequest('sign-up/email', {
          name: name.trim(),
          email: trimmedEmail,
          password,
        });
        changeMode('verification');
        setMessage('Check your inbox for a verification link. You can request a new link below.');
      } else if (mode === 'forgot') {
        await shopperAuthRequest('request-password-reset', { email: trimmedEmail });
        setMessage('If this email is eligible, check your inbox for a reset link.');
      } else if (mode === 'verification') {
        await shopperAuthRequest('send-verification-email', { email: trimmedEmail });
        setMessage('If verification is needed, check your inbox for a new link.');
      } else {
        // Perform credential verification BEFORE announcing an identity transition
        // so a mistyped password never invalidates carts, checkouts, or caches across tabs.
        await shopperAuthRequest('sign-in/email', { email: trimmedEmail, password });
        cartStore.ownerTransition('begin');
        try {
          if ((await check()).status !== 'account')
            throw new Error('Sign-in could not be confirmed. Try again.');
        } finally {
          cartStore.ownerTransition('settled');
        }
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
    try {
      await cartStore.signOutShopper();
      wishlistStore.signOut();
      setEmail('');
      setName('');
      changeMode('sign-in');
      setMessage('You are signed out.');
    } catch {
      setError('Sign-out could not be confirmed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (scope.status === 'account') {
    return (
      <AccountLayout section="overview" partition={scope.partition} key={scope.partition}>
        <AccountOverview
          partition={scope.partition}
          recheck={check}
          returnTo={returnTo}
          busy={busy}
          signOut={() => void signOut()}
          message={message}
          error={error}
        />
      </AccountLayout>
    );
  }

  if (scope.status === 'checking' && accountLayoutKnown)
    return <AccountChecking section="overview" title="Your account" />;

  const showPrimaryTabs = mode === 'sign-in' || mode === 'register';

  return (
    <main className="mx-auto min-h-[65svh] max-w-md px-4 py-10 sm:px-6 sm:py-16">
      <section className="rounded-3xl border border-border-subtle bg-surface-container-lowest p-6 sm:p-8">
        {/* Segmented Sign in / Create account switcher with damped layoutId pill */}
        {showPrimaryTabs && (
          <LayoutGroup id="account-auth-tabs">
            <div
              role="tablist"
              aria-label="Account access"
              className="mb-6 grid grid-cols-2 rounded-full bg-surface-container-low p-1"
            >
              {(['sign-in', 'register'] as const).map((tab) => {
                const selected = mode === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    disabled={busy}
                    onClick={() => changeMode(tab)}
                    className={cx(
                      'relative min-h-10 rounded-full text-body-sm font-semibold transition-colors duration-150 press-chip focus-visible:outline-2 focus-visible:outline-focus',
                      selected
                        ? 'text-on-surface'
                        : 'text-on-surface-variant hover:text-on-surface',
                    )}
                  >
                    {selected && (
                      <m.span
                        layoutId="account-auth-tab-pill"
                        transition={MAEVELLE_INDICATOR_SPRING}
                        className="absolute inset-0 rounded-full bg-surface-container-lowest shadow-xs"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">
                      {tab === 'sign-in' ? 'Sign in' : 'Create account'}
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        )}

        <h1 className="font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
          {copy[mode].title}
        </h1>

        {scope.status === 'checking' ? (
          <p role="status" className="mt-6 text-body-sm text-on-surface-variant">
            Checking your session…
          </p>
        ) : scope.status === 'unavailable' ? (
          <Notice
            className="mt-6"
            variant="danger"
            action={
              <Button variant="outline" size="sm" className="rounded-full" onClick={() => void check()}>
                Retry session check
              </Button>
            }
          >
            Your account session could not be checked.
          </Notice>
        ) : (
          <>
            <p className="mt-2 text-body-sm text-on-surface-variant">{copy[mode].hint}</p>

            <form method="post" className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
              {mode === 'register' && (
                <Field id="shopper-account-name" label="Full name" required>
                  <Input
                    autoCapitalize="words"
                    autoComplete="name"
                    enterKeyHint="next"
                    id="shopper-account-name"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => advanceFocusOnEnter(event, 'shopper-account-email')}
                  />
                </Field>
              )}
              <Field id="shopper-account-email" label="Email address" required>
                <Input
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect="off"
                  enterKeyHint={mode === 'sign-in' || mode === 'register' ? 'next' : 'done'}
                  id="shopper-account-email"
                  inputMode="email"
                  spellCheck={false}
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  onBlur={() => {
                    const trimmed = normalizeEmailInput(email);
                    if (trimmed !== email) setEmail(trimmed);
                  }}
                  onKeyDown={(event) => {
                    if (mode === 'sign-in' || mode === 'register') {
                      advanceFocusOnEnter(event, 'shopper-account-password');
                    }
                  }}
                />
              </Field>
              {(mode === 'sign-in' || mode === 'register') && (
                <Field
                  id="shopper-account-password"
                  label="Password"
                  required
                  description={mode === 'register' ? 'Minimum 12 characters.' : undefined}
                >
                  <Input
                    autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                    enterKeyHint="done"
                    id="shopper-account-password"
                    type="password"
                    showPasswordToggle
                    required
                    minLength={mode === 'register' ? 12 : undefined}
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </Field>
              )}

              <Button fullWidth className="mt-2 rounded-full" loading={busy} type="submit">
                {copy[mode].submit}
              </Button>
            </form>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-caption font-medium">
              {!showPrimaryTabs && (
                <button
                  disabled={busy}
                  className="min-h-10 text-primary underline underline-offset-4 press-link"
                  type="button"
                  onClick={() => changeMode('sign-in')}
                >
                  Back to sign in
                </button>
              )}
              {mode === 'sign-in' && (
                <>
                  <button
                    disabled={busy}
                    className="min-h-10 text-on-surface-variant hover:text-primary underline underline-offset-4 press-link"
                    type="button"
                    onClick={() => changeMode('forgot')}
                  >
                    Forgot password?
                  </button>
                  <button
                    disabled={busy}
                    className="min-h-10 text-on-surface-variant hover:text-primary underline underline-offset-4 press-link"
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
          <Notice className="mt-5" variant="brand">
            {message}
          </Notice>
        )}
        {scope.status === 'expired' && !error && !message && (
          <Notice className="mt-5" variant="info">
            Your session expired. Sign in to continue.
          </Notice>
        )}
        {error && (
          <Notice className="mt-5" variant="danger">
            {error}
          </Notice>
        )}

        <div className="mt-6 flex justify-center border-t border-border-subtle pt-5">
          <AccountSupportButton />
        </div>
      </section>
    </main>
  );
}
