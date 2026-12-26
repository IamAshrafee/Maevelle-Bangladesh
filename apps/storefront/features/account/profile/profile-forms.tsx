'use client';

import { useState, type FormEvent } from 'react';
import type { ShopperProfile } from '@maevelle/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { PasswordInput } from '@/components/ui/password-input';
import { PhoneInput } from '@/components/ui/phone-input';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { cartStore } from '@/features/cart/browser-runtime';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import {
  advanceFocusOnEnter,
  canonicalizeBdMobileForDisplay,
  normalizeBdMobileInput,
  normalizeEmailInput,
} from '@/lib/forms/mobile-form-utils';
import { profilePath } from '../account-routes';
import { profileDate, profileRequest } from './profile-api';

const card = 'min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-6';
const sectionGrid = 'grid gap-4 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-8';
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Try again in a moment.';

export function stripBdCountryCode(value: string): string {
  const cleaned = normalizeBdMobileInput(value);
  if (cleaned.startsWith('+880')) return cleaned.slice(4);
  if (cleaned.startsWith('880')) return cleaned.slice(3);
  if (/^01[3-9]\d{8}$/.test(cleaned)) return cleaned.slice(1);
  return value.trim().replace(/^\+?880\s*/, '');
}

export function normalizeProfileMobileInput(raw: string): string {
  const compact = normalizeBdMobileInput(raw);
  if (!compact) return '';
  if (/^1[3-9]\d{8}$/.test(compact)) return `0${compact}`;
  return canonicalizeBdMobileForDisplay(raw);
}

type Props = {
  partition: string;
  profile: ShopperProfile;
  onUpdated: (profile: ShopperProfile) => void;
};

export function ProfileDetails({ partition, profile, onUpdated }: Props) {
  const [name, setName] = useState(profile.name);
  const [mobile, setMobile] = useState(() => stripBdCountryCode(profile.contactMobile ?? ''));
  const [revision, setRevision] = useState(profile.revision);
  const [current, setCurrent] = useState<ShopperProfile>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || current) return;
    setBusy(true);
    setIssue('');
    try {
      const normalizedMobile = normalizeProfileMobileInput(mobile);
      const updated = await profileRequest<ShopperProfile>(partition, '', {
        method: 'PATCH',
        data: { name: name.trim(), contactMobile: normalizedMobile || null, revision },
      });
      setName(updated.name);
      setMobile(stripBdCountryCode(updated.contactMobile ?? ''));
      setRevision(updated.revision);
      onUpdated(updated);
      showStorefrontToast({ message: 'Profile saved.', icon: 'check' });
    } catch (error) {
      setIssue(errorText(error));
      if (error instanceof StorefrontClientApiError && error.code === 'STALE_REVISION') {
        try {
          setCurrent(await profileRequest<ShopperProfile>(partition));
        } catch {
          /* Keep the draft for another retry. */
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={sectionGrid} aria-labelledby="shopper-profile-heading">
      <div className="pt-1">
        <h2 id="shopper-profile-heading" className="font-serif text-headline-md font-semibold text-on-surface">
          Personal details
        </h2>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          Your display name and optional Bangladesh contact number for account updates.
        </p>
      </div>
      <div className={card}>
        <form method="post" onSubmit={(event) => void save(event)} className="grid max-w-lg gap-4">
          <Field id="profile-name" label="Display name" required>
            <Input
              id="profile-name"
              required
              disabled={busy}
              value={name}
              maxLength={120}
              autoCapitalize="words"
              autoComplete="name"
              enterKeyHint="next"
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => advanceFocusOnEnter(event, 'profile-mobile')}
            />
          </Field>
          <Field
            description="Used for account contact only. Delivery addresses keep their own rider number."
            id="profile-mobile"
            label="Contact mobile"
            optional
          >
            <PhoneInput
              clearable
              disabled={busy}
              enterKeyHint="done"
              onValueChange={(local) => setMobile(local)}
              sizeVariant="lg"
              value={mobile}
            />
          </Field>
          {issue && <Notice variant="danger">{issue}</Notice>}
          {current && (
            <Notice
              variant="warning"
              title="Profile updated elsewhere"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => {
                    setRevision(current.revision);
                    setCurrent(undefined);
                    setIssue('');
                  }}
                >
                  Keep my edits and review
                </Button>
              }
            >
              Current saved profile: {current.name}
              {current.contactMobile ? ` · ${current.contactMobile}` : ''}
            </Notice>
          )}
          <div className="pt-1">
            <Button type="submit" className="rounded-full" loading={busy} disabled={Boolean(current)}>
              Save profile
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}

const EMAIL_FORM_ID = 'account-email-change-form';

export function EmailSettings({ partition, profile, onUpdated }: Props) {
  const pending = profile.pendingEmailChange;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');

  async function submitChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const passwordInput = event.currentTarget.elements.namedItem('currentPassword');
    if (passwordInput instanceof HTMLInputElement) passwordInput.value = '';
    setBusy(true);
    setIssue('');
    try {
      const result = await profileRequest<NonNullable<ShopperProfile['pendingEmailChange']>>(
        partition,
        '/email-change',
        {
          method: 'POST',
          data: {
            email: normalizeEmailInput(String(form.get('email') ?? '')),
            currentPassword: form.get('currentPassword'),
          },
        },
      );
      onUpdated({ ...profile, pendingEmailChange: result });
      setEditing(false);
      showStorefrontToast({
        message: 'Check your new inbox for the confirmation link.',
        icon: 'check',
      });
    } catch (error) {
      setIssue(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function cancelPending() {
    if (busy) return;
    setBusy(true);
    setIssue('');
    try {
      await profileRequest(partition, '/email-change', { method: 'DELETE' });
      onUpdated({ ...profile, pendingEmailChange: null });
      showStorefrontToast({ message: 'Email change cancelled.', icon: 'check' });
    } catch (error) {
      setIssue(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={sectionGrid} aria-labelledby="shopper-email-heading">
      <div className="pt-1">
        <h2 id="shopper-email-heading" className="font-serif text-headline-md font-semibold text-on-surface">
          Sign-in email
        </h2>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          We send verification and order receipts to this address.
        </p>
      </div>
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="break-all text-body-md font-medium text-on-surface">{profile.email}</p>
          {profile.emailChangeAvailable ? (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                setIssue('');
                setEditing(true);
              }}
            >
              {pending ? 'Resend or change' : 'Change email'}
            </Button>
          ) : (
            <span className="text-caption text-on-surface-variant">Temporarily unavailable</span>
          )}
        </div>
        {pending && (
          <Notice
            className="mt-4"
            variant="brand"
            title={`Waiting for confirmation at ${pending.email}`}
            action={
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                loading={busy}
                disabled={busy}
                onClick={() => void cancelPending()}
              >
                Cancel email change
              </Button>
            }
          >
            Link expires <time className="tabular-nums">{profileDate(pending.expiresAt)}</time>.
            Keep signing in with your current email until confirmed.
          </Notice>
        )}
        {issue && !editing && (
          <Notice className="mt-3" variant="danger">
            {issue}
          </Notice>
        )}
      </div>

      <BottomSheet
        isOpen={editing}
        onClose={() => {
          if (!busy) {
            setEditing(false);
            setIssue('');
          }
        }}
        desktopVariant="center"
        size="sm"
        dismissDisabled={busy}
        ariaBusy={busy}
        title="Change sign-in email"
        subtitle="Confirm with your current password. We'll email a verification link to the new address."
        contentClassName="px-4 py-4 sm:px-6"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setIssue('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={EMAIL_FORM_ID}
              className="rounded-full"
              loading={busy}
              loadingLabel="Sending…"
            >
              Send verification link
            </Button>
          </div>
        }
      >
        <form id={EMAIL_FORM_ID} method="post" className="grid gap-4" onSubmit={(e) => void submitChange(e)}>
          {issue && <Notice variant="danger">{issue}</Notice>}
          <Field id="profile-new-email" label="New email address" required>
            <EmailInput
              defaultValue={pending?.email}
              enterKeyHint="next"
              id="profile-new-email"
              name="email"
              onKeyDown={(event) => advanceFocusOnEnter(event, 'email-current-password')}
              required
              sizeVariant="lg"
            />
          </Field>
          <Field id="email-current-password" label="Current password" required>
            <PasswordInput
              autoComplete="current-password"
              enterKeyHint="done"
              id="email-current-password"
              maxLength={128}
              name="currentPassword"
              required
              sizeVariant="lg"
            />
          </Field>
        </form>
      </BottomSheet>
    </section>
  );
}

const PASSWORD_FORM_ID = 'account-password-change-form';

export function PasswordSettings({ partition }: { partition: string }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get('newPassword') !== form.get('confirmPassword')) {
      setIssue('Enter the same new password in both fields.');
      return;
    }
    event.currentTarget.reset();
    setNewPassword('');
    setConfirmPassword('');
    setBusy(true);
    setIssue('');
    try {
      const result = await profileRequest<{ signedIn: boolean }>(partition, '/password', {
        method: 'POST',
        data: {
          currentPassword: form.get('currentPassword'),
          newPassword: form.get('newPassword'),
        },
      });
      cartStore.ownerTransition('settled', !result.signedIn);
      window.location.assign(
        result.signedIn ? profilePath + '?updated=password' : '/account?notice=password-changed',
      );
    } catch (error) {
      setIssue(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={sectionGrid} aria-labelledby="shopper-password-heading">
      <div className="pt-1">
        <h2 id="shopper-password-heading" className="font-serif text-headline-md font-semibold text-on-surface">
          Password
        </h2>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          Changing your password automatically signs out all other active sessions.
        </p>
      </div>
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-on-surface-variant">
            Use at least 12 characters for strong protection.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => {
              setIssue('');
              setEditing(true);
            }}
          >
            Change password
          </Button>
        </div>
      </div>

      <BottomSheet
        isOpen={editing}
        onClose={() => {
          if (!busy) {
            setEditing(false);
            setIssue('');
          }
        }}
        desktopVariant="center"
        size="sm"
        dismissDisabled={busy}
        ariaBusy={busy}
        title="Change password"
        subtitle="Other browsers signed into your account will be signed out."
        contentClassName="px-4 py-4 sm:px-6"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setIssue('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={PASSWORD_FORM_ID}
              className="rounded-full"
              loading={busy}
              loadingLabel="Saving…"
            >
              Save password
            </Button>
          </div>
        }
      >
        <form id={PASSWORD_FORM_ID} method="post" className="grid gap-4" onSubmit={(e) => void change(e)}>
          {issue && <Notice variant="danger">{issue}</Notice>}
          <Field id="profile-current-password" label="Current password" required>
            <PasswordInput
              autoComplete="current-password"
              enterKeyHint="next"
              id="profile-current-password"
              maxLength={128}
              name="currentPassword"
              onKeyDown={(event) => advanceFocusOnEnter(event, 'profile-new-password')}
              required
              sizeVariant="lg"
            />
          </Field>
          <Field
            description="Minimum 12 characters."
            id="profile-new-password"
            label="New password"
            required
          >
            <PasswordInput
              autoComplete="new-password"
              enterKeyHint="next"
              id="profile-new-password"
              maxLength={128}
              minLength={12}
              name="newPassword"
              onChange={(event) => setNewPassword(event.target.value)}
              onKeyDown={(event) => advanceFocusOnEnter(event, 'profile-confirm-password')}
              required
              showRequirements
              showStrength
              sizeVariant="lg"
              value={newPassword}
            />
          </Field>
          <Field id="profile-confirm-password" label="Confirm new password" required>
            <PasswordInput
              autoComplete="new-password"
              enterKeyHint="done"
              id="profile-confirm-password"
              matchValue={newPassword}
              name="confirmPassword"
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
              sizeVariant="lg"
              value={confirmPassword}
            />
          </Field>
        </form>
      </BottomSheet>
    </section>
  );
}
