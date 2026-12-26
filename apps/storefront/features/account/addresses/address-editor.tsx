'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ShopperAddressDto, ShopperAddressInput } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Checkbox } from '@/components/ui/selection-control';
import {
  blankDelivery,
  clearChangedDeliveryErrors,
  DeliveryFields,
  focusFirstDeliveryError,
  validateDelivery,
  validateDeliveryField,
  type DeliveryErrors,
} from '@/features/checkout/components/delivery-fields';
import { canonicalizeBdMobileForDisplay } from '@/lib/forms/mobile-form-utils';

/** The same fields and validation serve explicit new-address and edit workflows (inline or sheet). */
export function AddressEditor({
  address,
  onSave,
  onClose,
  busy,
  context = 'checkout',
  saveDisabled = false,
  mode = 'inline',
  formId,
}: {
  address: ShopperAddressDto | null;
  onSave(value: ShopperAddressInput): Promise<unknown>;
  onClose(): void;
  busy: boolean;
  context?: 'account' | 'checkout';
  saveDisabled?: boolean;
  mode?: 'inline' | 'sheet';
  formId?: string;
}) {
  const prefix = useId(),
    heading = useRef<HTMLHeadingElement>(null),
    summary = useRef<HTMLDivElement>(null);
  const resolvedFormId = formId ?? `${prefix}-form`;
  const [value, setValue] = useState<ShopperAddressInput>(() =>
    address
      ? { ...address, mobile: address.mobile ?? '', geographyNodeId: address.geographyNodeId ?? '' }
      : { ...blankDelivery, label: '', isDefault: false },
  );
  const [errors, setErrors] = useState<DeliveryErrors>({}),
    [message, setMessage] = useState('');

  useEffect(() => {
    if (mode === 'inline') heading.current?.focus();
  }, [mode]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || saveDisabled) return;
    const normalizedValue: ShopperAddressInput = {
      ...value,
      recipientName: value.recipientName.trim(),
      mobile: canonicalizeBdMobileForDisplay(value.mobile),
      addressLine1: value.addressLine1.trim(),
      addressLine2: value.addressLine2?.trim() || null,
      instructions: value.instructions?.trim() || null,
      ...(typeof value.label === 'string' ? { label: value.label.trim() } : {}),
    };
    const next = validateDelivery(normalizedValue);
    setValue(normalizedValue);
    setErrors(next);
    setMessage('');
    const count = Object.keys(next).length;
    if (count) {
      setMessage(
        count === 1
          ? 'Please fix the highlighted field below.'
          : `Please fix the ${count} highlighted fields below.`,
      );
      requestAnimationFrame(() => focusFirstDeliveryError(prefix, next));
      return;
    }
    try {
      const { isDefault, ...fields } = normalizedValue;
      await onSave(address || isDefault === undefined ? fields : { ...fields, isDefault });
      onClose();
    } catch (error) {
      setMessage(
        context === 'account' && error instanceof Error
          ? error.message
          : 'The address could not be confirmed. Check the delivery message before retrying or making another edit.',
      );
      requestAnimationFrame(() => summary.current?.focus());
    }
  }

  const body = (
    <form id={resolvedFormId} onSubmit={submit} noValidate className="space-y-5">
      {message && (
        <div ref={summary} tabIndex={-1}>
          <Notice variant="danger">{message}</Notice>
        </div>
      )}
      <DeliveryFields
        prefix={prefix}
        value={value}
        errors={errors}
        disabled={busy}
        allowAreaSearch
        savedAreaName={address?.geographyName ?? undefined}
        onChange={(next) => {
          const remaining = clearChangedDeliveryErrors(value, next, errors);
          setValue((old) => ({ ...old, ...next }));
          setErrors(remaining);
          if (!Object.keys(remaining).length && message) setMessage('');
        }}
        onFieldBlur={(field, nextValue) => {
          const raw = nextValue[field];
          if (typeof raw === 'string' && !raw.trim() && !errors[field]) return;
          const error = validateDeliveryField(field, nextValue);
          setErrors((prev) => {
            if (!error && !prev[field]) return prev;
            const updated = { ...prev };
            if (error) updated[field] = error;
            else delete updated[field];
            return updated;
          });
        }}
      />
      <Field id={`${prefix}-label`} label="Address label" optional>
        <Input
          id={`${prefix}-label`}
          autoCapitalize="words"
          enterKeyHint="done"
          value={value.label ?? ''}
          maxLength={60}
          placeholder="Home, work…"
          disabled={busy}
          onChange={(e) => setValue((old) => ({ ...old, label: e.target.value }))}
        />
      </Field>
      {!address && (
        <Checkbox
          id={`${prefix}-default`}
          checked={value.isDefault ?? false}
          disabled={busy}
          label="Use as my default saved address"
          onChange={(e) => setValue((old) => ({ ...old, isDefault: e.target.checked }))}
        />
      )}
      {mode === 'inline' && (
        <Button
          type="submit"
          disabled={saveDisabled}
          loading={busy}
          loadingLabel="Updating address book"
        >
          {address ? 'Save address changes' : 'Save to my account'}
        </Button>
      )}
    </form>
  );

  if (mode === 'sheet') {
    return body;
  }

  return (
    <section
      className="rounded-2xl border border-primary/30 bg-surface-container-lowest p-4 sm:p-6"
      aria-labelledby={`${prefix}-heading`}
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <h3
          ref={heading}
          tabIndex={-1}
          id={`${prefix}-heading`}
          className="font-serif text-headline-md font-semibold text-on-surface"
        >
          {address ? 'Edit saved address' : 'Save a new address'}
        </h3>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
      <p className="mb-4 text-body-sm text-on-surface-variant">
        {context === 'account'
          ? 'Save delivery details for future orders.'
          : 'This changes your account address book. Select an address to use it for this checkout.'}
      </p>
      {body}
    </section>
  );
}
