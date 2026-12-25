'use client';

import { useState, type FormEvent } from 'react';
import type { ShopperProfile } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { cartStore } from '@/features/cart/browser-runtime';
import { profilePath } from '../account-routes';
import { profileDate, profileRequest } from './profile-api';
import {
  advanceFocusOnEnter,
  canonicalizeBdMobileForDisplay,
  normalizeEmailInput,
} from '@/lib/forms/mobile-form-utils';

const card = 'min-w-0 rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-6';
const heading = 'mb-3 font-serif text-2xl font-semibold';
const formClass = 'grid max-w-lg gap-4';
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Try again in a moment.';
type Props = {
  partition: string;
  profile: ShopperProfile;
  onUpdated: (profile: ShopperProfile) => void;
};

export function ProfileDetails({ partition, profile, onUpdated }: Props) {
  const [name, setName] = useState(profile.name);
  const [mobile, setMobile] = useState(profile.contactMobile ?? '');
  const [revision, setRevision] = useState(profile.revision);
  const [current, setCurrent] = useState<ShopperProfile>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [issue, setIssue] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || current) return;
    setBusy(true);
    setIssue('');
    setMessage('');
    try {
      const normalizedMobile = canonicalizeBdMobileForDisplay(mobile);
      const updated = await profileRequest<ShopperProfile>(partition, '', {
        method: 'PATCH',
        data: { name: name.trim(), contactMobile: normalizedMobile || null, revision },
      });
      setName(updated.name);
      setMobile(updated.contactMobile ?? '');
      setRevision(updated.revision);
      onUpdated(updated);
      setMessage('Profile saved.');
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
    <section className={card} aria-labelledby="shopper-profile-heading">
      <h2 id="shopper-profile-heading" className={heading}>
        Profile
      </h2>
      <form method="post" onSubmit={(event) => void save(event)} className={formClass}>
        <Field id="profile-name" label="Display name" required>
          <Input
            required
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
          id="profile-mobile"
          label="Contact mobile"
          optional
          description="Use a Bangladesh mobile number. This is for account contact."
        >
          <Input
            type="tel"
            inputMode="tel"
            value={mobile}
            maxLength={40}
            autoComplete="tel"
            enterKeyHint="done"
            onChange={(event) => setMobile(event.target.value)}
            onBlur={() => {
              const formatted = canonicalizeBdMobileForDisplay(mobile);
              if (formatted !== mobile) setMobile(formatted);
            }}
          />
        </Field>
        {message && <p role="status">{message}</p>}
        {issue && (
          <p role="alert" className="text-error">
            {issue}
          </p>
        )}
        {current && (
          <div className="rounded-lg border border-border p-3">
            <p>
              Current profile: {current.name}
              {current.contactMobile ? ' · ' + current.contactMobile : ''}
            </p>
            <Button
              variant="outline"
              onClick={() => {
                setRevision(current.revision);
                setCurrent(undefined);
                setIssue('');
              }}
            >
              Keep my edits and review
            </Button>
          </div>
        )}
        <div>
          <Button type="submit" loading={busy} disabled={Boolean(current)}>
            Save profile
          </Button>
        </div>
      </form>
    </section>
  );
}

export function EmailSettings({ partition, profile, onUpdated }: Props) {
  const pending = profile.pendingEmailChange;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [issue, setIssue] = useState('');
  async function change(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;
    const form = event ? new FormData(event.currentTarget) : null;
    if (event) {
      const password = event.currentTarget.elements.namedItem('currentPassword');
      if (password instanceof HTMLInputElement) password.value = '';
    }
    setBusy(true);
    setIssue('');
    setMessage('');
    try {
      if (form) {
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
      } else {
        await profileRequest(partition, '/email-change', { method: 'DELETE' });
        onUpdated({ ...profile, pendingEmailChange: null });
      }
      setEditing(false);
      setMessage(
        form ? 'Check your new inbox for the confirmation link.' : 'Email change cancelled.',
      );
    } catch (error) {
      setIssue(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={card} aria-labelledby="shopper-email-heading">
      <h2 id="shopper-email-heading" className={heading}>
        Sign-in email
      </h2>
      <p className="break-all">{profile.email}</p>
      {pending && (
        <div className="mt-3 rounded-lg bg-primary-subtle p-3">
          <p className="break-words">
            Waiting for confirmation at <strong>{pending.email}</strong>.
          </p>
          <p className="text-sm">
            Link expires {profileDate(pending.expiresAt)}. Keep signing in with your current email
            until you confirm.
          </p>
          <Button className="mt-2" variant="outline" disabled={busy} onClick={() => void change()}>
            Cancel email change
          </Button>
        </div>
      )}
      {!profile.emailChangeAvailable ? (
        <p className="mt-3 text-on-surface-variant">Email changes are temporarily unavailable.</p>
      ) : !editing ? (
        <Button className="mt-3" variant="outline" onClick={() => setEditing(true)}>
          {pending ? 'Resend or change address' : 'Change email'}
        </Button>
      ) : (
        <form
          method="post"
          className={formClass + ' mt-4'}
          onSubmit={(event) => void change(event)}
        >
          <Field id="profile-new-email" label="New email address" required>
            <Input
              type="email"
              inputMode="email"
              name="email"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect="off"
              enterKeyHint="next"
              spellCheck={false}
              maxLength={254}
              required
              defaultValue={pending?.email}
              onKeyDown={(event) => advanceFocusOnEnter(event, 'email-current-password')}
            />
          </Field>
          <Field id="email-current-password" label="Current password" required>
            <Input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              enterKeyHint="done"
              maxLength={128}
              required
              showPasswordToggle
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              Send verification link
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setIssue('');
              }}
            >
              Close form
            </Button>
          </div>
        </form>
      )}
      {message && (
        <p className="mt-3" role="status">
          {message}
        </p>
      )}
      {issue && (
        <p className="mt-3 text-error" role="alert">
          {issue}
        </p>
      )}
    </section>
  );
}

export function PasswordSettings({ partition }: { partition: string }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get('newPassword') !== form.get('confirmPassword')) {
      setIssue('Enter the same new password in both fields.');
      return;
    }
    event.currentTarget.reset();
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
    <section className={card} aria-labelledby="shopper-password-heading">
      <h2 id="shopper-password-heading" className={heading}>
        Password
      </h2>
      <p className="text-on-surface-variant">
        Changing your password signs out your other sessions.
      </p>
      {!editing ? (
        <Button className="mt-3" variant="outline" onClick={() => setEditing(true)}>
          Change password
        </Button>
      ) : (
        <form
          method="post"
          className={formClass + ' mt-4'}
          onSubmit={(event) => void change(event)}
        >
          <Field id="profile-current-password" label="Current password" required>
            <Input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              enterKeyHint="next"
              maxLength={128}
              required
              showPasswordToggle
              onKeyDown={(event) => advanceFocusOnEnter(event, 'profile-new-password')}
            />
          </Field>
          <Field
            id="profile-new-password"
            label="New password"
            required
            description="Use at least 12 characters."
          >
            <Input
              name="newPassword"
              type="password"
              autoComplete="new-password"
              enterKeyHint="next"
              minLength={12}
              maxLength={128}
              required
              showPasswordToggle
              onKeyDown={(event) => advanceFocusOnEnter(event, 'profile-confirm-password')}
            />
          </Field>
          <Field id="profile-confirm-password" label="Confirm new password" required>
            <Input
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              enterKeyHint="done"
              required
              showPasswordToggle
            />
          </Field>
          {issue && (
            <p role="alert" className="text-error">
              {issue}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              Save password
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setIssue('');
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
