'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import {
  contactLimits,
  type PublicContactPageDto,
  type PublicContactSubmissionResultDto,
  type ShopperOrderPage,
  type ShopperOrderSummary,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { FormHoneypot, readFormHoneypot } from '@/components/ui/form-honeypot';
import {
  CheckCircleIcon,
  LockIcon,
  SendIcon,
  ShieldCheckIcon,
} from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { accountReadCache } from '@/features/account/account-read-cache';
import {
  formatOrderDate,
  isOrderSessionError,
  ordersApi,
  readShopperOrders,
} from '@/features/account/orders/order-api';
import { fetchAccountOverview } from '@/features/account/use-account-summary';
import { openStorefrontChat } from '@/features/chat/page-context';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';

declare global {
  interface Window {
    turnstile?: {
      render(container: HTMLElement, options: Record<string, unknown>): string;
      reset(widgetId?: string): void;
      remove(widgetId?: string): void;
    };
  }
}

interface FieldErrors {
  fullName?: string | undefined;
  email?: string | undefined;
  message?: string | undefined;
}

const emailCheck = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const RECENT_ORDERS_CACHE_KEY = 'orders:recent';

export function ContactForm({ page }: { readonly page: PublicContactPageDto }) {
  const { scope, check } = useShopperAuthority();
  const partition = scope.status === 'account' ? scope.partition : null;
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState(page.topics[0] ?? '');
  const [orderRef, setOrderRef] = useState('');
  const [message, setMessage] = useState('');
  const [prefilledFromAccount, setPrefilledFromAccount] = useState(false);
  const [recentOrdersEntry, setRecentOrdersEntry] = useState<{
    partition: string;
    orders: readonly ShopperOrderSummary[];
  } | null>(null);
  const prefilledForRef = useRef<string | null>(null);
  const prefilledValuesRef = useRef<{ fullName?: string; email?: string }>({});
  const recentOrders =
    partition && recentOrdersEntry?.partition === partition ? recentOrdersEntry.orders : [];
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<PublicContactSubmissionResultDto | null>(null);

  const [formToken, setFormToken] = useState(page.formToken);
  const [challengeState, setChallengeState] = useState(page.challenge);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [turnstileReady, setTurnstileReady] = useState(false);
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);

  // When navigating back to /contact via SPA routing, Next <Script onLoad> won't re-fire.
  useEffect(() => {
    if (challengeState.required && window.turnstile) {
      setTurnstileReady(true);
    }
  }, [challengeState.required]);

  // Prefill blank contact fields and load recent orders for signed-in shoppers.
  useEffect(() => {
    if (!partition) {
      // Clear account-prefilled PII on sign-out so it never lingers on a shared device (#2).
      const prior = prefilledValuesRef.current;
      if (prior.fullName !== undefined) {
        setFullName((current) => (current === prior.fullName ? '' : current));
      }
      if (prior.email !== undefined) {
        setEmail((current) => (current === prior.email ? '' : current));
      }
      prefilledValuesRef.current = {};
      prefilledForRef.current = null;
      setPrefilledFromAccount(false);
      setRecentOrdersEntry(null);
      return;
    }

    // Skip background fetches when the form is paused or a receipt is displayed (#13).
    if (!page.formEnabled || receipt) return;

    const cache = accountReadCache();
    cache.authorize(partition);
    const abort = new AbortController();

    if (prefilledForRef.current !== partition) {
      prefilledForRef.current = partition;
      void fetchAccountOverview(partition, abort.signal)
        .then((overview) => {
          if (abort.signal.aborted) return;
          let applied = false;
          setFullName((current) => {
            if (current.trim()) return current;
            if (overview.shopper.displayName) {
              applied = true;
              prefilledValuesRef.current = {
                ...prefilledValuesRef.current,
                fullName: overview.shopper.displayName,
              };
              return overview.shopper.displayName;
            }
            return current;
          });
          setEmail((current) => {
            if (current.trim()) return current;
            if (overview.shopper.email) {
              applied = true;
              prefilledValuesRef.current = {
                ...prefilledValuesRef.current,
                email: overview.shopper.email,
              };
              return overview.shopper.email;
            }
            return current;
          });
          if (applied) setPrefilledFromAccount(true);
        })
        .catch(() => {
          // Keep form cleanly usable without account prefill.
        });
    }

    if (page.showOrderRefField) {
      // Read existing multi-page 'orders:' cache first and write only to 'orders:recent' (#1, #13).
      const cached =
        cache.read<ShopperOrderPage>(partition, 'orders:') ??
        cache.read<ShopperOrderPage>(partition, RECENT_ORDERS_CACHE_KEY);
      if (cached) {
        setRecentOrdersEntry({ partition, orders: cached.orders.slice(0, 5) });
      } else {
        const ticket = cache.ticket();
        void readShopperOrders<ShopperOrderPage>(`${ordersApi}?`, partition, abort.signal)
          .then((orderPage) => {
            if (abort.signal.aborted) return;
            cache.write(partition, RECENT_ORDERS_CACHE_KEY, orderPage, ticket);
            setRecentOrdersEntry({ partition, orders: orderPage.orders.slice(0, 5) });
          })
          .catch((error) => {
            if (abort.signal.aborted) return;
            if (isOrderSessionError(error)) {
              setRecentOrdersEntry(null);
              void check();
            }
            // Optional helper; free-text order reference remains available.
          });
      }
    }

    return () => abort.abort();
  }, [check, page.formEnabled, page.showOrderRefField, partition, receipt]);

  async function refreshFormSession() {
    try {
      const response = await fetch('/api/storefront/v1/contact', { cache: 'no-store' });
      if (!response.ok) return;
      const payload = (await response.json().catch(() => null)) as
        | { data?: PublicContactPageDto }
        | null;
      if (payload?.data?.formToken) {
        setFormToken(payload.data.formToken);
        setChallengeState(payload.data.challenge);
      }
    } catch {
      // Retain existing token; user can retry or reload if offline.
    }
  }

  useEffect(() => {
    if (
      !challengeState.required ||
      !challengeState.siteKey ||
      !turnstileReady ||
      !turnstileRef.current ||
      !window.turnstile
    ) {
      return;
    }
    if (widgetIdRef.current) return;
    widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
      sitekey: challengeState.siteKey,
      action: challengeState.action,
      theme: 'auto',
      callback: (token: string) => setChallengeToken(token),
      'expired-callback': () => setChallengeToken(null),
      'error-callback': () => setChallengeToken(null),
    });
    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [challengeState, turnstileReady]);

  if (!page.formEnabled) {
    return (
      <div className="rounded-2xl border border-border-subtle bg-surface-container-low/60 p-6 sm:p-8">
        <Notice variant="warning" title="Contact form temporarily paused">
          <p>{page.pausedMessage}</p>
        </Notice>
        <div className="mt-5 flex flex-wrap gap-3">
          {page.showLiveChatCta && (
            <Button onClick={() => openStorefrontChat()} type="button">
              Open Live Chat
            </Button>
          )}
          {page.supportEmail && (
            <a
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-surface px-5 text-label-md font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:text-primary"
              href={`mailto:${page.supportEmail}`}
            >
              Email {page.supportEmail}
            </a>
          )}
        </div>
      </div>
    );
  }

  if (receipt) {
    return (
      <div
        className="rounded-2xl border border-border-subtle bg-surface-container-low/50 p-6 sm:p-8"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success">
            <CheckCircleIcon aria-hidden="true" size={20} />
          </span>
          <div className="min-w-0 space-y-2">
            <h2 className="font-serif text-[1.5rem] leading-tight font-semibold text-on-surface">
              Message received
            </h2>
            <p className="text-body-md leading-relaxed text-on-surface-variant">
              {receipt.message}
            </p>
            <p className="text-body-sm text-on-surface-variant">
              {page.responseTimeLabel}
              {receipt.acknowledgementQueued
                ? ' A confirmation email is on its way to your inbox.'
                : ''}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-4 py-3">
          <div>
            <p className="text-caption font-medium tracking-[0.12em] text-on-surface-variant uppercase">
              Inquiry reference
            </p>
            <p className="font-mono text-body-md font-semibold text-on-surface tabular-nums">
              {receipt.reference}
            </p>
          </div>
          <CopyButton label="Copy" value={receipt.reference} />
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            onClick={() => {
              // Reset prefill tracker so signed-in shoppers get name/email re-prefilled (#8).
              prefilledForRef.current = null;
              prefilledValuesRef.current = {};
              setPrefilledFromAccount(false);
              setReceipt(null);
              setFullName('');
              setEmail('');
              setOrderRef('');
              setMessage('');
              setFieldErrors({});
              setSubmitError(null);
              setChallengeToken(null);
              void refreshFormSession();
            }}
            variant="secondary"
            type="button"
          >
            Send another message
          </Button>
          {page.showLiveChatCta && (
            <Button onClick={() => openStorefrontChat()} variant="outline" type="button">
              Open Live Chat
            </Button>
          )}
        </div>
      </div>
    );
  }

  function validateClient(): FieldErrors {
    const errors: FieldErrors = {};
    const nameTrim = fullName.trim();
    const emailTrim = email.trim();
    const messageTrim = message.trim();

    if (nameTrim.length < contactLimits.fullNameMin) {
      errors.fullName = 'Please enter your full name.';
    }
    if (!emailCheck.test(emailTrim)) {
      errors.email = 'Please enter a valid email address.';
    }
    if (messageTrim.length < contactLimits.messageMin) {
      errors.message = `Please write at least ${contactLimits.messageMin} characters.`;
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const errors = validateClient();
    setFieldErrors(errors);
    setSubmitError(null);
    if (Object.keys(errors).length > 0) {
      const firstId = errors.fullName
        ? 'contact-full-name'
        : errors.email
          ? 'contact-email'
          : 'contact-message';
      requestAnimationFrame(() => document.getElementById(firstId)?.focus());
      return;
    }

    if (challengeState.required && !challengeToken) {
      setSubmitError('Please complete the security check before sending your message.');
      return;
    }

    setSubmitting(true);
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (challengeToken) {
        headers['x-maevelle-challenge'] = challengeToken;
      }
      const response = await fetch('/api/storefront/v1/contact/submissions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          message: message.trim(),
          ...(page.showTopicField && topic ? { topic } : {}),
          ...(page.showOrderRefField && orderRef.trim() ? { orderRef: orderRef.trim() } : {}),
          formToken,
          maevelleFax: formRef.current ? readFormHoneypot(formRef.current) : '',
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | { data?: PublicContactSubmissionResultDto; error?: { code?: string; message?: string; details?: { siteKey?: string; action?: string } } }
        | null;

      if (!response.ok || !payload?.data) {
        const err = payload?.error;
        if (err?.code === 'INVALID_FORM_TOKEN') {
          await refreshFormSession();
          setSubmitError('Your form session was refreshed. Please click Send message again.');
          requestAnimationFrame(() => errorBannerRef.current?.focus());
          return;
        }
        if (err?.code === 'BOT_VERIFICATION_REQUIRED' && err.details?.siteKey) {
          setChallengeState({
            required: true,
            siteKey: err.details.siteKey,
            action: err.details.action ?? 'contact_submit',
          });
          setChallengeToken(null);
        }
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current);
          setChallengeToken(null);
        }
        setSubmitError(
          err?.message ?? 'We could not send your message right now. Please try again.',
        );
        requestAnimationFrame(() => errorBannerRef.current?.focus());
        return;
      }

      setReceipt(payload.data);
    } catch {
      setSubmitError('Connection interrupted. Please check your internet and try again.');
      requestAnimationFrame(() => errorBannerRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={handleSubmit}
      className="space-y-5 rounded-2xl border border-border-subtle bg-surface p-5 sm:p-8"
    >
      <FormHoneypot />

      {challengeState.required && challengeState.siteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onLoad={() => setTurnstileReady(true)}
        />
      )}

      <div className="space-y-1">
        <h2 className="font-serif text-[1.375rem] leading-snug font-semibold text-on-surface sm:text-[1.5rem]">
          Send us a message
        </h2>
        <p className="text-body-sm text-on-surface-variant">{page.responseTimeLabel}</p>
        {prefilledFromAccount && partition && (
          <p className="text-caption text-on-surface-variant">
            Signed in — details prefilled from your account (you can edit before sending).
          </p>
        )}
      </div>

      {submitError && (
        <div ref={errorBannerRef} tabIndex={-1} className="outline-none">
          <Notice variant="danger">{submitError}</Notice>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="contact-full-name" label="Full name" required error={fieldErrors.fullName}>
          <Input
            autoComplete="name"
            disabled={submitting}
            id="contact-full-name"
            maxLength={contactLimits.fullNameMax}
            onChange={(e) => {
              setFullName(e.target.value);
              if (fieldErrors.fullName) setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
            }}
            placeholder="Your full name"
            required
            value={fullName}
          />
        </Field>

        <Field id="contact-email" label="Email address" required error={fieldErrors.email}>
          <EmailInput
            autoComplete="email"
            disabled={submitting}
            id="contact-email"
            maxLength={contactLimits.emailMax}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
            }}
            placeholder="you@example.com"
            required
            value={email}
          />
        </Field>
      </div>

      {(page.showTopicField || page.showOrderRefField) && (
        <div className="grid gap-5 sm:grid-cols-2">
          {page.showTopicField && page.topics.length > 0 && (
            <Field id="contact-topic" label="Topic" optional>
              <Select
                disabled={submitting}
                id="contact-topic"
                onChange={(e) => setTopic(e.target.value)}
                value={topic}
              >
                {page.topics.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {page.showOrderRefField && (
            <div className="space-y-3">
              {recentOrders.length > 0 && (
                <Field id="contact-recent-order" label="Select a recent order" optional>
                  <Select
                    disabled={submitting}
                    id="contact-recent-order"
                    onChange={(e) => {
                      if (e.target.value) setOrderRef(e.target.value);
                    }}
                    value={
                      recentOrders.some(
                        (order) => (order.displayReference ?? order.number) === orderRef,
                      )
                        ? orderRef
                        : ''
                    }
                  >
                    <option value="">Choose an order…</option>
                    {recentOrders.map((order) => {
                      const ref = order.displayReference ?? order.number;
                      return (
                        <option key={order.id} value={ref}>
                          {ref} · {formatOrderDate(order.placedAt)}
                        </option>
                      );
                    })}
                  </Select>
                </Field>
              )}
              <Field
                id="contact-order-ref"
                label="Order reference"
                optional
                hint="Example: ORD-XXXXXXX"
              >
                <Input
                  autoComplete="off"
                  disabled={submitting}
                  id="contact-order-ref"
                  maxLength={contactLimits.orderRefMax}
                  onChange={(e) => setOrderRef(e.target.value)}
                  placeholder="ORD-XXXXXXX"
                  value={orderRef}
                />
              </Field>
            </div>
          )}
        </div>
      )}

      <Field
        id="contact-message"
        label="Message"
        required
        error={fieldErrors.message}
        hint={`${message.length}/${contactLimits.messageMax}`}
      >
        <Textarea
          disabled={submitting}
          id="contact-message"
          maxLength={contactLimits.messageMax}
          onChange={(e) => {
            setMessage(e.target.value);
            if (fieldErrors.message) setFieldErrors((prev) => ({ ...prev, message: undefined }));
          }}
          placeholder="How can we help you?"
          required
          rows={6}
          value={message}
        />
      </Field>

      {challengeState.required && challengeState.siteKey && (
        <div className="space-y-1.5">
          <div ref={turnstileRef} className="min-h-[65px]" />
          <p className="inline-flex items-center gap-1.5 text-caption text-on-surface-variant">
            <ShieldCheckIcon aria-hidden="true" size={14} className="text-primary" />
            Protected by Cloudflare Turnstile
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <Button
          className="w-full sm:w-auto sm:min-w-44"
          loading={submitting}
          size="lg"
          type="submit"
        >
          <SendIcon aria-hidden="true" size={16} />
          <span>{submitting ? 'Sending...' : 'Send message'}</span>
        </Button>

        <p className="inline-flex items-center gap-1.5 text-caption text-on-surface-variant">
          <LockIcon aria-hidden="true" size={13} className="shrink-0 text-on-surface-variant/80" />
          <span>We never share your email or send spam.</span>
        </p>
      </div>
    </form>
  );
}
