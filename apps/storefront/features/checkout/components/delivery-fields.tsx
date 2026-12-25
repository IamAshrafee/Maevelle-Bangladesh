'use client';
import { useState } from 'react';
import {
  checkoutDeliveryAreas,
  type CheckoutDeliveryInput,
  type CheckoutDeliveryRatesDto,
} from '@maevelle/contracts';
import { MotionChevron, MotionCollapse } from '@/components/motion/storefront-motion';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/field';
import { ChevronDownIcon, MapPinIcon, TruckIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { NumericValueSlot } from '@/components/ui/inline-token-skeleton';
import { DeliveryAreaPicker } from './delivery-area-picker';
import { formatMoney } from '@/lib/format/money';
import {
  advanceFocusOnEnter,
  canonicalizeBdMobileForDisplay,
  isValidBdMobile,
  scrollToFirstInvalidField,
} from '@/lib/forms/mobile-form-utils';

export const blankDelivery: CheckoutDeliveryInput = {
  recipientName: '',
  mobile: '',
  email: null,
  geographyNodeId: '',
  addressLine1: '',
  addressLine2: null,
  instructions: null,
};
export type DeliveryErrors = Partial<Record<keyof CheckoutDeliveryInput, string>>;

export function validateContactFields(
  value: Pick<CheckoutDeliveryInput, 'recipientName' | 'mobile'>,
): DeliveryErrors {
  const errors: DeliveryErrors = {};
  for (const [key, label, max] of [
    ['recipientName', 'recipient name', 120],
    ['mobile', 'mobile number', 40],
  ] as const) {
    if (!value[key].trim()) errors[key] = `Enter your ${label}.`;
    else if ([...value[key]].length > max) errors[key] = `Use ${max} characters or fewer.`;
  }
  if (!errors.mobile && !isValidBdMobile(value.mobile)) {
    errors.mobile = 'Enter a valid Bangladesh mobile number (e.g. 01712345678).';
  }
  return errors;
}

export function validateDeliveryField(
  field: keyof CheckoutDeliveryInput,
  value: CheckoutDeliveryInput,
): string | undefined {
  if (field === 'recipientName' || field === 'mobile') {
    return validateContactFields(value)[field];
  }
  if (field === 'addressLine1') {
    if (!value.addressLine1.trim()) return 'Enter your detailed address.';
    if ([...value.addressLine1].length > 500) return 'Use 500 characters or fewer.';
    if (value.addressLine1.trim().length < 3) return 'Enter a more complete street or area address.';
    return undefined;
  }
  if (field === 'geographyNodeId') {
    return value.geographyNodeId ? undefined : 'Choose a delivery area.';
  }
  if (field === 'addressLine2' && [...(value.addressLine2 ?? '')].length > 300) {
    return 'Use 300 characters or fewer.';
  }
  if (field === 'instructions' && [...(value.instructions ?? '')].length > 500) {
    return 'Use 500 characters or fewer.';
  }
  return undefined;
}

export function validateDelivery(value: CheckoutDeliveryInput): DeliveryErrors {
  const errors: DeliveryErrors = validateContactFields(value);
  if (!value.addressLine1.trim()) errors.addressLine1 = 'Enter your detailed address.';
  else if ([...value.addressLine1].length > 500)
    errors.addressLine1 = 'Use 500 characters or fewer.';
  if (!errors.addressLine1 && value.addressLine1.trim().length < 3) {
    errors.addressLine1 = 'Enter a more complete street or area address.';
  }
  if (!value.geographyNodeId) errors.geographyNodeId = 'Choose a delivery area.';
  for (const [key, max] of [
    ['addressLine2', 300],
    ['instructions', 500],
  ] as const)
    if ([...(value[key] ?? '')].length > max) errors[key] = `Use ${max} characters or fewer.`;
  return errors;
}

export function clearChangedDeliveryErrors(
  previous: CheckoutDeliveryInput,
  next: CheckoutDeliveryInput,
  errors: DeliveryErrors,
): DeliveryErrors {
  const keys = Object.keys(errors) as (keyof CheckoutDeliveryInput)[];
  if (!keys.length) return errors;
  let changed = false;
  const remaining: DeliveryErrors = { ...errors };
  for (const key of keys) {
    if (previous[key] !== next[key]) {
      delete remaining[key];
      changed = true;
    }
  }
  return changed ? remaining : errors;
}

const deliveryFieldOrder: readonly (keyof CheckoutDeliveryInput)[] = [
  'recipientName',
  'mobile',
  'geographyNodeId',
  'addressLine1',
  'addressLine2',
  'instructions',
];

export function focusFirstDeliveryError(prefix: string, errors: DeliveryErrors): void {
  const firstKey = deliveryFieldOrder.find((key) => Boolean(errors[key]));
  if (!firstKey) return;
  const idMap: Record<keyof CheckoutDeliveryInput, string> = {
    recipientName: `${prefix}-name`,
    mobile: `${prefix}-mobile`,
    email: `${prefix}-email`,
    geographyNodeId: `${prefix}-area`,
    addressLine1: `${prefix}-address`,
    addressLine2: `${prefix}-address2`,
    instructions: `${prefix}-instructions`,
  };
  scrollToFirstInvalidField([
    idMap[firstKey],
    firstKey === 'geographyNodeId' ? `input[name="${prefix}-area-choice"]` : null,
  ]);
}
export function DeliveryFields({
  prefix,
  value,
  onChange,
  onFieldBlur,
  errors = {},
  disabled = false,
  showDeliveryEstimate = false,
  allowAreaSearch = false,
  mode = 'full',
  savedAreaName,
  deliveryRates,
}: {
  prefix: string;
  value: CheckoutDeliveryInput;
  onChange(value: CheckoutDeliveryInput): void;
  onFieldBlur?(field: keyof CheckoutDeliveryInput, value: CheckoutDeliveryInput): void;
  errors?: DeliveryErrors;
  disabled?: boolean;
  showDeliveryEstimate?: boolean;
  allowAreaSearch?: boolean;
  mode?: 'full' | 'delivery-only';
  savedAreaName?: string | undefined;
  deliveryRates?: CheckoutDeliveryRatesDto | undefined;
}) {
  const [expanded, setExpanded] = useState(Boolean(value.addressLine2 || value.instructions));
  const [searchArea, setSearchArea] = useState(false);
  const areas = Object.entries(checkoutDeliveryAreas) as [
    keyof CheckoutDeliveryRatesDto,
    (typeof checkoutDeliveryAreas)[keyof CheckoutDeliveryRatesDto],
  ][];
  const hasLegacyArea =
    value.geographyNodeId && !areas.some(([, area]) => area.id === value.geographyNodeId);
  const change = (field: keyof CheckoutDeliveryInput, text: string) =>
    onChange({ ...value, [field]: text });
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-5">
      <legend className="sr-only">
        {mode === 'delivery-only' ? 'Delivery area and address' : 'Recipient and delivery address'}
      </legend>
      {mode === 'full' && (
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Field id={`${prefix}-name`} label="Full name" required error={errors.recipientName}>
            <Input
              name="recipientName"
              sizeVariant="lg"
              maxLength={120}
              enterKeyHint="next"
              autoCapitalize="words"
              autoComplete="shipping name"
              placeholder="Your full name"
              value={value.recipientName}
              onChange={(e) => change('recipientName', e.target.value)}
              onBlur={() => {
                const trimmed = value.recipientName.trim();
                const next = trimmed !== value.recipientName ? { ...value, recipientName: trimmed } : value;
                if (next !== value) onChange(next);
                onFieldBlur?.('recipientName', next);
              }}
              onKeyDown={(e) => advanceFocusOnEnter(e, `${prefix}-mobile`)}
              aria-required="true"
            />
          </Field>
          <Field
            id={`${prefix}-mobile`}
            label="Mobile number"
            required
            error={errors.mobile}
            description="01XXXXXXXXX · Used by the courier (বাংলা digits welcome)"
          >
            <Input
              name="mobile"
              type="tel"
              inputMode="tel"
              sizeVariant="lg"
              maxLength={40}
              enterKeyHint="next"
              autoComplete="shipping tel"
              placeholder="01712345678"
              value={value.mobile}
              onChange={(e) => change('mobile', e.target.value)}
              onBlur={() => {
                const formatted = canonicalizeBdMobileForDisplay(value.mobile);
                const next = formatted !== value.mobile ? { ...value, mobile: formatted } : value;
                if (next !== value) onChange(next);
                onFieldBlur?.('mobile', next);
              }}
              onKeyDown={(e) => advanceFocusOnEnter(e, `${prefix}-address`)}
              aria-required="true"
            />
          </Field>
        </div>
      )}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={searchArea || hasLegacyArea ? `${prefix}-area` : undefined}
            className="text-body-sm font-medium text-on-surface"
          >
            Delivery area
            <span aria-hidden="true" className="ml-0.5 text-primary">
              *
            </span>
          </label>
          {allowAreaSearch && (
            <button
              type="button"
              className="text-caption font-semibold text-primary underline-offset-4 hover:underline"
              onClick={() => setSearchArea((previous) => !previous)}
            >
              {searchArea ? 'Common areas' : 'Search specific area'}
            </button>
          )}
        </div>
        {searchArea ? (
          <DeliveryAreaPicker
            id={`${prefix}-area`}
            value={value.geographyNodeId}
            disabled={disabled}
            hasError={Boolean(errors.geographyNodeId)}
            onSelect={(area) => change('geographyNodeId', area?.id ?? '')}
          />
        ) : hasLegacyArea ? (
          <Select
            id={`${prefix}-area`}
            value={value.geographyNodeId}
            onChange={(event) => change('geographyNodeId', event.target.value)}
            aria-required="true"
          >
            <option value={value.geographyNodeId}>
              {savedAreaName ?? 'Previously saved area'}
            </option>
            {areas.map(([key, area]) => {
              const rate = deliveryRates?.[key];
              return (
                <option key={area.id} value={area.id}>
                  {area.label}
                  {rate ? ` · ${formatMoney(rate.amount, rate.currency)}` : ''}
                </option>
              );
            })}
          </Select>
        ) : (
          <div
            role="radiogroup"
            aria-label="Delivery area"
            aria-required="true"
            aria-invalid={Boolean(errors.geographyNodeId) || undefined}
            aria-describedby={errors.geographyNodeId ? `${prefix}-area-error` : undefined}
            className="grid gap-2.5 sm:grid-cols-2"
          >
            {areas.map(([key, area]) => {
              const rate = deliveryRates?.[key];
              const selected = value.geographyNodeId === area.id;
              return (
                <label
                  key={area.id}
                  className={`flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150 ${
                    selected
                      ? 'border-primary bg-primary-fixed/20 text-on-surface'
                      : errors.geographyNodeId
                        ? 'border-error/60 bg-surface-container-lowest text-on-surface hover:border-error'
                        : 'border-border-subtle bg-surface-container-lowest text-on-surface hover:border-border'
                  } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <input
                      type="radio"
                      name={`${prefix}-area-choice`}
                      value={area.id}
                      checked={selected}
                      onChange={() => change('geographyNodeId', area.id)}
                      className="size-4 shrink-0 accent-[var(--color-primary)]"
                    />
                    {key === 'dhaka' ? (
                      <MapPinIcon aria-hidden="true" size={16} className="shrink-0 text-primary" />
                    ) : (
                      <TruckIcon aria-hidden="true" size={16} className="shrink-0 text-primary" />
                    )}
                    <span className="min-w-0">
                      <span className="block text-body-sm font-medium leading-snug">
                        {key === 'dhaka' ? 'Inside Dhaka City' : 'Outside Dhaka'}
                      </span>
                      <span className="block text-caption text-on-surface-variant">
                        {key === 'dhaka' ? '1–2 days delivery' : '2–3 days delivery'}
                      </span>
                    </span>
                  </span>
                  {showDeliveryEstimate &&
                    (rate ? (
                      <span className="min-w-[6ch] shrink-0 text-right text-body-sm font-semibold tabular-nums text-on-surface">
                        {formatMoney(rate.amount, rate.currency)}
                      </span>
                    ) : (
                      <span className="shrink-0 text-body-sm font-semibold tabular-nums text-on-surface">
                        <NumericValueSlot
                          loading
                          minWidthClassName="min-w-[6ch]"
                          preset="price-sm"
                          srLabel="Loading delivery charge"
                        />
                      </span>
                    ))}
                </label>
              );
            })}
          </div>
        )}
        {errors.geographyNodeId && (
          <p id={`${prefix}-area-error`} role="alert" className="text-caption font-medium text-error">
            {errors.geographyNodeId}
          </p>
        )}
      </div>
      <Field
        id={`${prefix}-address`}
        label="Detailed address"
        required
        error={errors.addressLine1}
      >
        <Textarea
          name="addressLine1"
          rows={2}
          sizeVariant="compact"
          maxLength={500}
          enterKeyHint="done"
          autoCapitalize="sentences"
          autoComplete="shipping address-line1"
          placeholder="House, road, apartment or village, plus a landmark"
          value={value.addressLine1}
          onChange={(e) => change('addressLine1', e.target.value)}
          onBlur={() => {
            const trimmed = value.addressLine1.trim();
            const next = trimmed !== value.addressLine1 ? { ...value, addressLine1: trimmed } : value;
            if (next !== value) onChange(next);
            onFieldBlur?.('addressLine1', next);
          }}
          aria-required="true"
        />
      </Field>
      <div className="rounded-xl border border-border-subtle bg-surface-container-low/45">
        <button
          aria-controls={`${prefix}-extra-delivery`}
          aria-expanded={expanded}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-body-sm font-medium text-on-surface transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus press-row"
          onClick={() => setExpanded((current) => !current)}
          type="button"
        >
          <span>
            Apartment, floor or delivery note{' '}
            <span className="font-normal text-on-surface-variant">(optional)</span>
          </span>
          <MotionChevron className="text-on-surface-variant" open={expanded}>
            <ChevronDownIcon size={16} />
          </MotionChevron>
        </button>
        <MotionCollapse
          id={`${prefix}-extra-delivery`}
          innerClassName="space-y-4 border-t border-border-subtle px-3.5 pt-3.5 pb-4"
          open={expanded}
        >
          <Field
            id={`${prefix}-address2`}
            label="Apartment or floor"
            optional
            error={errors.addressLine2}
          >
            <Input
              name="addressLine2"
              sizeVariant="lg"
              maxLength={300}
              enterKeyHint="next"
              autoCapitalize="sentences"
              autoComplete="shipping address-line2"
              placeholder="e.g. Flat 4B, Lift 4"
              value={value.addressLine2 ?? ''}
              onChange={(e) => change('addressLine2', e.target.value)}
              onKeyDown={(e) => advanceFocusOnEnter(e, `${prefix}-instructions`)}
            />
          </Field>
          <Field
            id={`${prefix}-instructions`}
            label="Delivery note"
            optional
            error={errors.instructions}
          >
            <Textarea
              name="instructions"
              rows={2}
              sizeVariant="compact"
              maxLength={500}
              enterKeyHint="done"
              autoCapitalize="sentences"
              placeholder="e.g. Call before arriving"
              value={value.instructions ?? ''}
              onChange={(e) => change('instructions', e.target.value)}
            />
          </Field>
        </MotionCollapse>
      </div>
    </fieldset>
  );
}
