'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { FormHoneypot, readFormHoneypot } from '@/components/ui/form-honeypot';
import { Notice } from '@/components/ui/notice';
import { PasswordInput } from '@/components/ui/password-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { cartStore } from '@/features/cart/browser-runtime';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';
import { advanceFocusOnEnter, normalizeEmailInput } from '@/lib/forms/mobile-form-utils';
import { AccountChecking, AccountCheckingContent } from './account-checking';
import { AccountLayout, useHasPersistentAccountFrame } from './account-layout';
import { AccountOverview } from './account-overview';
import { AccountSupportButton } from './account-support-button';
import { OtpCodeInput, normalizeOtpInput } from './otp-code-input';
import {
  DEFAULT_RESEND_COOLDOWN_SECONDS,
  formatWaitDuration,
  useResendCooldown,
} from './use-resend-cooldown';

const PENDING_EMAIL_KEY = 'maevelle_pending_verify_email_v1';

function readPendingEmail(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(PENDING_EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

function writePendingEmail(email: string) {
  if (typeof window === 'undefined') return;
  try {
    if (email) window.sessionStorage.setItem(PENDING_EMAIL_KEY, email);
    else window.sessionStorage.removeItem(PENDING_EMAIL_KEY);
  } catch {
    // Storage is optional.
  }
}

type Mode = 'sign-in' | 'register' | 'forgot' | 'verification';
type EmailActionResponse = { accepted?: boolean; cooldownSeconds?: number };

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
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorNoticeRef = useRef<HTMLDivElement>(null);
  const { scope, check, accountLayoutKnown } = useShopperAuthority();
  const hasPersistentFrame = useHasPersistentAccountFrame();
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [codeLocked, setCodeLocked] = useState(false);
  const [verificationSentTo, setVerificationSentTo] = useState<string | null>(null);
  const [message, setMessage] = useState(notice ?? '');
  const [error, setError] = useState('');

  const verificationCooldown = useResendCooldown('verification', email);
  const forgotCooldown = useResendCooldown('forgot', email);

  useEffect(() => {
    if (!email && (initialMode === 'verification' || notice?.includes('verified'))) {
      const remembered = readPendingEmail();
      if (remembered) setEmail(remembered);
    }
    // Only pre-fill once on initial landing in the same browser.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (error) {
      errorNoticeRef.current?.focus({ preventScroll: true });
      errorNoticeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [error]);

  const activeCooldown =
    mode === 'verification' ? verificationCooldown : mode === 'forgot' ? forgotCooldown : null;

  function changeMode(next: Mode, options?: { keepSentTo?: boolean }) {
    setMode(next);
    setError('');
    setMessage('');
    setPassword('');
    setOtpCode('');
    setCodeLocked(false);
    if (!options?.keepSentTo) setVerificationSentTo(null);
    requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
  }

  async function verifyCodeSubmit() {
    if (busy || !verificationSentTo) return;
    const cleaned = normalizeOtpInput(otpCode, 6);
    if (cleaned.length !== 6) {
      setError('Enter the 6-digit verification code from your email.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await shopperAuthRequest<{ success?: boolean; alreadyVerified?: boolean }>(
        'verify-email-code',
        { email: verificationSentTo, code: cleaned },
      );
      setEmail(verificationSentTo);
      writePendingEmail(verificationSentTo);
      changeMode('sign-in');
      setMessage(
        result?.alreadyVerified
          ? 'This email is already verified. Sign in to continue.'
          : 'Email verified. Enter your password to sign in.',
      );
      requestAnimationFrame(() => document.getElementById('shopper-account-password')?.focus());
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.code === 'CODE_LOCKED') {
        setCodeLocked(true);
        setOtpCode('');
        setError('Too many incorrect codes. Request a new code below.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Incorrect or expired code.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function resendVerificationCode() {
    if (busy || verificationCooldown.coolingDown || !verificationSentTo) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await shopperAuthRequest<EmailActionResponse>('send-verification-email', {
        email: verificationSentTo,
        maevelleFax: '',
      });
      verificationCooldown.start(
        result?.cooldownSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS,
        verificationSentTo,
      );
      setOtpCode('');
      setCodeLocked(false);
      setMessage('A new 6-digit verification code has been sent if verification is needed.');
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.status === 429) {
        const waitSeconds = caught.retryAfterSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS;
        verificationCooldown.start(waitSeconds, verificationSentTo);
        setError(`Too many attempts. Please try again in ${formatWaitDuration(waitSeconds)}.`);
      } else {
        setError(caught instanceof Error ? caught.message : 'Try again in a moment.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || activeCooldown?.coolingDown) return;
    setBusy(true);
    setError('');
    setMessage('');
    const trimmedEmail = normalizeEmailInput(email);
    const maevelleFax = readFormHoneypot(event.currentTarget);
    if (trimmedEmail !== email) setEmail(trimmedEmail);
    try {
      if (mode === 'register') {
        const result = await shopperAuthRequest<EmailActionResponse>('sign-up/email', {
          name: name.trim(),
          email: trimmedEmail,
          password,
          maevelleFax,
        });
        verificationCooldown.start(
          result?.cooldownSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS,
          trimmedEmail,
        );
        writePendingEmail(trimmedEmail);
        setVerificationSentTo(trimmedEmail);
        changeMode('verification', { keepSentTo: true });
        setMessage(
          'Check your inbox, Spam, or Promotions folder. The link expires in 14 minutes.',
        );
      } else if (mode === 'forgot') {
        const result = await shopperAuthRequest<EmailActionResponse>('request-password-reset', {
          email: trimmedEmail,
          maevelleFax,
        });
        forgotCooldown.start(
          result?.cooldownSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS,
          trimmedEmail,
        );
        setMessage('If this email is eligible, check your inbox for a reset link.');
      } else if (mode === 'verification') {
        const result = await shopperAuthRequest<EmailActionResponse>('send-verification-email', {
          email: trimmedEmail,
          maevelleFax,
        });
        verificationCooldown.start(
          result?.cooldownSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS,
          trimmedEmail,
        );
        writePendingEmail(trimmedEmail);
        setVerificationSentTo(trimmedEmail);
        setMessage(
          'If verification is needed, check your inbox, Spam, or Promotions folder.',
        );
      } else {
        const priorGuestCartCount =
          cartStore.getSnapshot().owner === 'guest' ? (cartStore.getCartCount() ?? 0) : 0;
        const priorGuestWishlistCount =
          wishlistStore.getSnapshot().mode === 'guest' ? wishlistStore.getSnapshot().count : 0;
        // Verify credentials BEFORE announcing an identity transition so a mistyped
        // password never invalidates carts, checkouts, or caches across tabs.
        await shopperAuthRequest('sign-in/email', { email: trimmedEmail, password });
        writePendingEmail('');
        // Trigger a single coordinated transition wave so subscribers share one
        // `/shopper/session` lookup instead of aborting each other.
        cartStore.ownerTransition('begin');
        cartStore.ownerTransition('settled');
        if ((await check()).status !== 'account') {
          throw new Error('Sign-in could not be confirmed. Try again.');
        }
        if (priorGuestCartCount > 0 || priorGuestWishlistCount > 0) {
          const parts: string[] = [];
          if (priorGuestCartCount > 0) {
            parts.push(
              `${priorGuestCartCount} bag ${priorGuestCartCount === 1 ? 'item' : 'items'} ready to review`,
            );
          }
          if (priorGuestWishlistCount > 0) {
            parts.push(
              `${priorGuestWishlistCount} saved ${priorGuestWishlistCount === 1 ? 'item' : 'items'} syncing`,
            );
          }
          showStorefrontToast({
            message: `Welcome back — ${parts.join(' · ')}.`,
            icon: 'check',
          });
        }
        if (returnTo) router.replace(returnTo);
        setMessage('You are signed in.');
      }
      setPassword('');
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.code === 'EMAIL_NOT_VERIFIED') {
        changeMode('verification');
        setError('Verify your email before signing in. Request a new link below if needed.');
      } else if (caught instanceof StorefrontClientApiError && caught.status === 429) {
        const waitSeconds = caught.retryAfterSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS;
        if (mode === 'verification' || mode === 'forgot') {
          activeCooldown?.start(waitSeconds, trimmedEmail);
        }
        setError(
          `Too many attempts. Please try again in ${formatWaitDuration(waitSeconds)}.`,
        );
      } else {
        setError(caught instanceof Error ? caught.message : 'Try again in a moment.');
      }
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
      writePendingEmail('');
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
    const content = (
      <AccountOverview
        partition={scope.partition}
        recheck={check}
        returnTo={returnTo}
        busy={busy}
        signOut={() => void signOut()}
        message={message}
        error={error}
      />
    );
    return hasPersistentFrame ? (
      content
    ) : (
      <AccountLayout section="overview" partition={scope.partition} key={scope.partition}>
        {content}
      </AccountLayout>
    );
  }

  if (scope.status === 'checking' && accountLayoutKnown) {
    return hasPersistentFrame ? (
      <AccountCheckingContent section="overview" title="Your account" />
    ) : (
      <AccountChecking section="overview" title="Your account" />
    );
  }

  const showPrimaryTabs = mode === 'sign-in' || mode === 'register';
  const showVerificationSentState = mode === 'verification' && verificationSentTo !== null;
  const headingText = showVerificationSentState ? 'Check your inbox' : copy[mode].title;
  const submitLabel =
    activeCooldown?.coolingDown
      ? `${showVerificationSentState ? 'Resend link' : 'Try again'} in ${activeCooldown.remainingSeconds}s`
      : showVerificationSentState
        ? 'Resend verification link'
        : copy[mode].submit;

  return (
    <main className="mx-auto min-h-[65svh] max-w-md px-4 py-10 sm:px-6 sm:py-16">
      <section className="rounded-3xl border border-border-subtle bg-surface-container-lowest p-6 sm:p-8">
        {/* Segmented Sign in / Create account switcher */}
        {showPrimaryTabs && (
          <SegmentedControl
            ariaLabel="Account access"
            className="mb-6"
            disabled={busy}
            onChange={(tab) => changeMode(tab)}
            options={[
              { value: 'sign-in', label: 'Sign in' },
              { value: 'register', label: 'Create account' },
            ]}
            size="md"
            value={mode}
          />
        )}

        <h1
          className="font-serif text-headline-lg-mobile font-semibold text-on-surface outline-none sm:text-headline-lg"
          ref={headingRef}
          tabIndex={-1}
        >
          {headingText}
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
            <p className="mt-2 text-body-sm text-on-surface-variant">
              {showVerificationSentState
                ? 'Open the link we sent to your email to activate your account, then sign in.'
                : copy[mode].hint}
            </p>

            {showVerificationSentState && verificationSentTo && (
              <div className="mt-4 rounded-xl border border-border-subtle bg-surface-container-low/75 px-3.5 py-2.5 text-body-sm font-medium text-on-surface break-all">
                {verificationSentTo}
              </div>
            )}

            {/* Keep feedback visible above the form and soft keyboard on mobile */}
            {message && (
              <Notice className="mt-4" variant="brand">
                {message}
              </Notice>
            )}
            {scope.status === 'expired' && !error && !message && (
              <Notice className="mt-4" variant="info">
                Your session expired. Sign in to continue.
              </Notice>
            )}
            {error && (
              <Notice
                className="mt-4 focus:outline-none"
                ref={errorNoticeRef}
                tabIndex={-1}
                variant="danger"
              >
                {error}
              </Notice>
            )}

            <form
              method="post"
              className="mt-6 space-y-4"
              onSubmit={(event) => {
                if (showVerificationSentState) {
                  event.preventDefault();
                  void verifyCodeSubmit();
                } else {
                  void submit(event);
                }
              }}
            >
              {mode !== 'sign-in' && <FormHoneypot />}
              {showVerificationSentState && (
                <Field
                  description="Enter the 6-digit code from your email — or click the fallback link inside."
                  id="shopper-otp-code"
                  label="Verification code"
                  required
                >
                  <OtpCodeInput
                    autoFocus
                    disabled={busy || codeLocked}
                    hasError={Boolean(error)}
                    id="shopper-otp-code"
                    onChange={(next) => {
                      setOtpCode(next);
                      if (error) setError('');
                    }}
                    value={otpCode}
                  />
                </Field>
              )}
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
              {!showVerificationSentState && (
                <Field id="shopper-account-email" label="Email address" required>
                  <EmailInput
                    clearable
                    enterKeyHint={mode === 'sign-in' || mode === 'register' ? 'next' : 'done'}
                    id="shopper-account-email"
                    onKeyDown={(event) => {
                      if (mode === 'sign-in' || mode === 'register') {
                        advanceFocusOnEnter(event, 'shopper-account-password');
                      }
                    }}
                    onValueChange={(next) => setEmail(next)}
                    required
                    showValidState={mode !== 'sign-in'}
                    sizeVariant="lg"
                    value={email}
                  />
                </Field>
              )}
              {(mode === 'sign-in' || mode === 'register') && (
                <Field id="shopper-account-password" label="Password" required>
                  <PasswordInput
                    autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                    enterKeyHint="done"
                    id="shopper-account-password"
                    maxLength={128}
                    minLength={mode === 'register' ? 12 : undefined}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    showRequirements={mode === 'register'}
                    showStrength={mode === 'register'}
                    sizeVariant="lg"
                    value={password}
                  />
                </Field>
              )}

              <Button
                className="mt-2 rounded-full tabular-nums"
                disabled={
                  showVerificationSentState
                    ? busy || codeLocked || otpCode.length !== 6
                    : Boolean(activeCooldown?.coolingDown)
                }
                fullWidth
                loading={busy}
                type="submit"
              >
                {showVerificationSentState ? 'Verify email' : submitLabel}
              </Button>
              {showVerificationSentState && (
                <Button
                  className="rounded-full tabular-nums"
                  disabled={busy || verificationCooldown.coolingDown}
                  fullWidth
                  onClick={() => void resendVerificationCode()}
                  type="button"
                  variant="outline"
                >
                  {verificationCooldown.coolingDown
                    ? `Resend code in ${verificationCooldown.remainingSeconds}s`
                    : 'Resend code'}
                </Button>
              )}
            </form>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-caption font-medium">
              {showVerificationSentState && (
                <button
                  disabled={busy}
                  className="min-h-10 text-on-surface-variant hover:text-primary underline underline-offset-4 press-link"
                  type="button"
                  onClick={() => setVerificationSentTo(null)}
                >
                  Use a different email
                </button>
              )}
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
              {mode === 'forgot' && (
                <button
                  disabled={busy}
                  className="min-h-10 text-on-surface-variant hover:text-primary underline underline-offset-4 press-link"
                  type="button"
                  onClick={() => changeMode('verification')}
                >
                  Need verification instead?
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

        <div className="mt-6 flex justify-center border-t border-border-subtle pt-5">
          <AccountSupportButton />
        </div>
      </section>
    </main>
  );
}
