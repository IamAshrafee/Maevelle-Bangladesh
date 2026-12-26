'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { CheckCircleIcon, ChevronDownIcon, PersonIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { PhoneInput } from '@/components/ui/phone-input';
import { Checkbox } from '@/components/ui/selection-control';
import { isValidBdMobile, isValidEmail, normalizeEmailInput } from '@/lib/forms/mobile-form-utils';

import type { ContactDetails } from './types';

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
      className="space-y-3.5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 shadow-raised"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmedName = details.name.trim();
        const trimmedEmail = normalizeEmailInput(details.email);
        const normalizedPhone = details.phone.trim();

        if (!trimmedName && !trimmedEmail && !normalizedPhone) {
          setError('Please add at least one contact detail.');
          return;
        }

        if (trimmedEmail && !isValidEmail(trimmedEmail)) {
          setError('Please enter a valid email address.');
          return;
        }

        if (normalizedPhone && !isValidBdMobile(normalizedPhone)) {
          setError('Please enter a valid Bangladesh phone number (e.g. 01712-345678).');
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

      <Field id="chat-contact-name" label="Name" optional>
        <Input
          autoCapitalize="words"
          autoComplete="name"
          enterKeyHint="next"
          maxLength={160}
          onChange={(event) => setDetails({ ...details, name: event.target.value })}
          placeholder="Your name"
          value={details.name}
        />
      </Field>

      <Field id="chat-contact-email" label="Email" optional>
        <EmailInput
          clearable
          enterKeyHint="next"
          onValueChange={(email) => setDetails({ ...details, email })}
          value={details.email}
        />
      </Field>

      <Field
        description="Supports English or Bangla digits."
        id="chat-contact-phone"
        label="Phone"
        optional
      >
        <PhoneInput
          clearable
          enterKeyHint="done"
          onValueChange={(phone) => setDetails({ ...details, phone })}
          value={details.phone}
        />
      </Field>

      {details.email.trim() ? (
        <Checkbox
          checked={details.emailConsent}
          className="py-1"
          label="You may follow up by email"
          onChange={(event) => setDetails({ ...details, emailConsent: event.target.checked })}
        />
      ) : null}

      {details.phone.trim() ? (
        <Checkbox
          checked={details.phoneConsent}
          className="py-1"
          label="You may follow up by phone / SMS"
          onChange={(event) => setDetails({ ...details, phoneConsent: event.target.checked })}
        />
      ) : null}

      {error ? <Notice variant="danger">{error}</Notice> : null}

      <div className="flex gap-2 pt-1">
        <Button loading={saving} loadingText="Saving…" shape="pill" size="sm" type="submit">
          Save details
        </Button>
        <Button onClick={() => setOpen(false)} shape="pill" size="sm" variant="ghost">
          Not now
        </Button>
      </div>
    </form>
  );
}
