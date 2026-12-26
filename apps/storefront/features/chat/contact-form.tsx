'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { CheckCircleIcon, ChevronDownIcon, PersonIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';

import type { ContactDetails } from './types';
import { normalizeBanglaPhone } from './chat-helpers';

const EMPTY: ContactDetails = {
  name: '',
  email: '',
  phone: '',
  emailConsent: false,
  phoneConsent: false,
};

export function ContactForm({
  saved,
  onSave,
}: {
  readonly saved: boolean;
  readonly onSave: (details: ContactDetails) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (saved)
    return (
      <div className="flex items-start gap-2.5 rounded-2xl border border-success/25 bg-success-subtle px-4 py-3 text-body-sm text-success-foreground">
        <CheckCircleIcon className="mt-0.5 shrink-0 text-success" size={18} />
        <div className="min-w-0">
          <p className="font-sans text-body-sm font-semibold leading-snug">Contact details saved</p>
          <p className="mt-0.5 font-sans text-caption font-normal leading-snug text-success-foreground/85">
            Our team can follow up with you even if you close this chat.
          </p>
        </div>
      </div>
    );

  if (!open)
    return (
      <button
        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest px-4 py-3 text-left shadow-xs press-cta hover:border-border hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        onClick={() => setOpen(true)}
        type="button"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-container text-on-surface-variant transition-colors duration-150 group-hover:bg-primary-subtle group-hover:text-primary">
            <PersonIcon size={17} />
          </span>
          <div className="min-w-0">
            <p className="truncate font-sans text-body-sm font-semibold leading-snug text-on-surface">
              Share contact details
            </p>
            <p className="truncate font-sans text-caption font-normal leading-snug text-on-surface-variant">
              Optional · for follow-up if you leave
            </p>
          </div>
        </div>
        <ChevronDownIcon
          className="shrink-0 text-on-surface-variant transition-colors duration-150 group-hover:text-primary"
          size={16}
        />
      </button>
    );

  return (
    <form
      className="space-y-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 shadow-raised"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmedName = details.name.trim();
        const trimmedEmail = details.email.trim();
        const normalizedPhone = normalizeBanglaPhone(details.phone);

        if (!trimmedName && !trimmedEmail && !normalizedPhone) {
          setError('Please add at least one contact detail.');
          return;
        }

        if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
          setError('Please enter a valid email address.');
          return;
        }

        if (normalizedPhone && !/^\+?[0-9]{7,15}$/.test(normalizedPhone)) {
          setError('Please enter a valid phone number (e.g. 01712345678 or +8801712345678).');
          return;
        }

        setSaving(true);
        setError(null);
        void onSave({
          name: trimmedName,
          email: trimmedEmail,
          phone: normalizedPhone,
          emailConsent: details.emailConsent,
          phoneConsent: details.phoneConsent,
        })
          .catch(() =>
            setError('We could not save those details. Please check them and try again.'),
          )
          .finally(() => setSaving(false));
      }}
    >
      <div>
        <h3 className="font-sans text-body-sm font-semibold leading-snug text-on-surface">
          How may we reach you?
        </h3>
        <p className="mt-0.5 font-sans text-caption font-normal leading-snug text-on-surface-variant">
          Optional. Used only to follow up on this conversation.
        </p>
      </div>

      <label className="block font-sans text-body-sm font-medium text-on-surface">
        Name
        <Input
          autoCapitalize="words"
          autoComplete="name"
          className="mt-1 text-base lg:text-body-md pointer-coarse:text-base"
          enterKeyHint="next"
          maxLength={160}
          onChange={(event) => setDetails({ ...details, name: event.target.value })}
          placeholder="Your name"
          value={details.name}
        />
      </label>

      <label className="block font-sans text-body-sm font-medium text-on-surface">
        Email
        <Input
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect="off"
          className="mt-1 text-base lg:text-body-md pointer-coarse:text-base"
          enterKeyHint="next"
          inputMode="email"
          maxLength={254}
          onChange={(event) => setDetails({ ...details, email: event.target.value })}
          placeholder="you@example.com"
          spellCheck={false}
          type="email"
          value={details.email}
        />
      </label>

      <label className="block font-sans text-body-sm font-medium text-on-surface">
        Phone
        <Input
          autoComplete="tel"
          className="mt-1 text-base lg:text-body-md pointer-coarse:text-base"
          enterKeyHint="done"
          inputMode="tel"
          maxLength={24}
          onChange={(event) => setDetails({ ...details, phone: event.target.value })}
          placeholder="017… or ০১৭…"
          type="tel"
          value={details.phone}
        />
        <span className="mt-1 block text-label-sm font-normal text-on-surface-variant">
          Supports English or Bangla digits (spaces/dashes allowed).
        </span>
      </label>

      {details.email.trim() ? (
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-body-sm text-on-surface">
          <input
            checked={details.emailConsent}
            className="size-4 accent-primary"
            onChange={(event) => setDetails({ ...details, emailConsent: event.target.checked })}
            type="checkbox"
          />
          You may follow up by email
        </label>
      ) : null}

      {details.phone.trim() ? (
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-body-sm text-on-surface">
          <input
            checked={details.phoneConsent}
            className="size-4 accent-primary"
            onChange={(event) => setDetails({ ...details, phoneConsent: event.target.checked })}
            type="checkbox"
          />
          You may follow up by phone / SMS
        </label>
      ) : null}

      {error ? (
        <p className="text-body-sm font-medium text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2 pt-1">
        <Button loading={saving} size="sm" type="submit">
          Save details
        </Button>
        <Button onClick={() => setOpen(false)} size="sm" variant="ghost">
          Not now
        </Button>
      </div>
    </form>
  );
}
