'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  MapPin,
  RotateCcw,
  Star,
  Truck,
} from 'lucide-react';
import { checkoutDeliveryAreas, type CustomerAddressDto } from '@maevelle/contracts';

import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { GeographyNodeSelector } from '@/components/geography/geography-node-selector';
import { cn } from '@/lib/utils';
import {
  cleanBdPhoneInput,
  formatBdtAmount,
  formatBdtFromMinor,
  isLikelyValidBdPhone,
  isValidNonNegativeDecimal,
  parseDecimal4,
  sanitizeDecimalInput,
  type ManualOrderDeliveryFormState,
} from './types';
import type { ManualOrderDeliveryRates } from './use-manual-order-bootstrap';

interface DeliveryAddressSectionProps {
  readonly value: ManualOrderDeliveryFormState;
  readonly onChange: (changes: Partial<ManualOrderDeliveryFormState>) => void;
  readonly onManualFieldEdit?: (field: 'recipientName' | 'phone') => void;
  readonly savedAddresses: readonly CustomerAddressDto[];
  readonly selectedCustomerId: string;
  readonly deliveryRates: ManualOrderDeliveryRates;
  readonly quotedDeliveryAmount: string | null;
  readonly quotedDeliveryRuleName: string | null;
  readonly quotingDelivery: boolean;
  readonly customDeliveryAmount: string;
  readonly onCustomDeliveryAmountChange: (value: string) => void;
  readonly paymentMethod: string;
  readonly currency: string;
  readonly canViewSensitiveCustomers?: boolean;
  readonly disabled?: boolean;
}

const commonAreas = [
  {
    key: 'dhaka' as const,
    id: checkoutDeliveryAreas.dhaka.id,
    label: 'Inside Dhaka City',
    description: '1–2 days delivery',
    icon: MapPin,
  },
  {
    key: 'nationwide' as const,
    id: checkoutDeliveryAreas.nationwide.id,
    label: 'Outside Dhaka',
    description: '2–3 days delivery',
    icon: Truck,
  },
];

export function DeliveryAddressSection({
  value,
  onChange,
  onManualFieldEdit,
  savedAddresses,
  selectedCustomerId,
  deliveryRates,
  quotedDeliveryAmount,
  quotedDeliveryRuleName,
  quotingDelivery,
  customDeliveryAmount,
  onCustomDeliveryAmountChange,
  paymentMethod,
  currency,
  canViewSensitiveCustomers = true,
  disabled = false,
}: DeliveryAddressSectionProps) {
  const [searchSpecificArea, setSearchSpecificArea] = React.useState(false);
  const [extraExpanded, setExtraExpanded] = React.useState(
    Boolean(value.addressLine2 || value.instructions),
  );
  const [showCustomDelivery, setShowCustomDelivery] = React.useState(
    Boolean(customDeliveryAmount.trim()),
  );
  const [touched, setTouched] = React.useState<Record<string, boolean>>({});

  const hasSpecificArea =
    Boolean(value.geographyNodeId) &&
    !commonAreas.some((area) => area.id === value.geographyNodeId);

  React.useEffect(() => {
    if (hasSpecificArea) setSearchSpecificArea(true);
  }, [hasSpecificArea]);

  React.useEffect(() => {
    if (value.addressLine2 || value.instructions) setExtraExpanded(true);
  }, [value.addressLine2, value.instructions]);

  function applySavedAddress(address: CustomerAddressDto) {
    const safePhone =
      canViewSensitiveCustomers && address.phone && !/[*•]/.test(address.phone)
        ? cleanBdPhoneInput(address.phone)
        : '';
    onChange({
      recipientName: address.recipientName || '',
      phone: safePhone,
      geographyNodeId: address.geographyNodeId || '',
      geographyNodeLabel: address.geographyName || address.area || '',
      addressLine1: address.addressLine1 || '',
      addressLine2: address.addressLine2 || '',
      instructions: address.instructions || '',
      area: address.area || '',
      city: address.city || '',
      district: address.district || '',
      postalCode: address.postalCode || '',
      saveToCustomer: false,
    });
  }

  // Hide save-to-customer when the current address already matches an existing saved address
  const matchesSavedAddress = React.useMemo(
    () =>
      savedAddresses.some(
        (addr) =>
          addr.recipientName.trim() === value.recipientName.trim() &&
          addr.addressLine1.trim() === value.addressLine1.trim() &&
          (addr.addressLine2 ?? '').trim() === value.addressLine2.trim() &&
          (addr.geographyNodeId ?? '') === value.geographyNodeId,
      ),
    [savedAddresses, value],
  );

  const selectedAreaKey =
    value.geographyNodeId === checkoutDeliveryAreas.dhaka.id
      ? 'dhaka'
      : value.geographyNodeId === checkoutDeliveryAreas.nationwide.id
        ? 'nationwide'
        : null;
  const activeAreaRate = selectedAreaKey ? deliveryRates[selectedAreaKey] : null;
  const paymentDisallowedByRule = Boolean(
    activeAreaRate &&
      paymentMethod &&
      !activeAreaRate.allowedPaymentMethods.includes(
        paymentMethod as 'COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL',
      ),
  );

  const isCustomDeliveryActive = customDeliveryAmount.trim() !== '';
  const isCustomDeliveryValid =
    !isCustomDeliveryActive || isValidNonNegativeDecimal(customDeliveryAmount);

  const nameError =
    touched.recipientName && !value.recipientName.trim() ? 'Enter the recipient name.' : '';
  const phoneError =
    touched.phone && (!value.phone.trim() || !isLikelyValidBdPhone(value.phone))
      ? 'Enter a valid Bangladesh mobile number (e.g. 01712345678).'
      : '';
  const addressError =
    touched.addressLine1 && !value.addressLine1.trim() ? 'Enter the detailed delivery address.' : '';

  return (
    <div className="space-y-5">
      {/* Saved Address Quick-Pick Chips */}
      {savedAddresses.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            Saved addresses ({savedAddresses.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {savedAddresses.map((address) => {
              const isMatch =
                value.addressLine1 === address.addressLine1 &&
                value.recipientName === address.recipientName;
              return (
                <button
                  key={address.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => applySavedAddress(address)}
                  className={cn(
                    'flex max-w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                    isMatch
                      ? 'border-primary bg-primary-subtle/50 text-foreground'
                      : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted/50',
                  )}
                >
                  {address.isDefault ? (
                    <Star className="size-3 shrink-0 fill-primary text-primary" aria-hidden="true" />
                  ) : (
                    <MapPin className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className="truncate font-medium">
                    {address.label || address.recipientName}
                  </span>
                  <span className="hidden truncate text-muted-foreground sm:inline">
                    · {address.addressLine1}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Recipient Name & Mobile — matches Storefront Checkout */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="recipientName" className="text-sm font-medium">
            Full name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="recipientName"
            name="recipientName"
            value={value.recipientName}
            disabled={disabled}
            aria-invalid={Boolean(nameError) || undefined}
            aria-describedby={nameError ? 'recipientName-error' : undefined}
            onChange={(event) => {
              onManualFieldEdit?.('recipientName');
              onChange({ recipientName: event.target.value });
            }}
            onBlur={() => setTouched((prev) => ({ ...prev, recipientName: true }))}
            placeholder="Recipient's full name"
            autoComplete="shipping name"
            required
            className="h-10 bg-card text-base md:text-sm"
          />
          {nameError ? (
            <p id="recipientName-error" className="text-xs text-destructive">
              {nameError}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="phone" className="text-sm font-medium">
            Mobile number <span className="text-destructive">*</span>
          </Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            value={value.phone}
            disabled={disabled}
            aria-invalid={Boolean(phoneError) || undefined}
            aria-describedby={phoneError ? 'phone-error' : 'phone-help'}
            onChange={(event) => {
              onManualFieldEdit?.('phone');
              onChange({ phone: cleanBdPhoneInput(event.target.value) });
            }}
            onBlur={() => setTouched((prev) => ({ ...prev, phone: true }))}
            placeholder={canViewSensitiveCustomers ? '01712345678' : 'Enter delivery mobile'}
            autoComplete="shipping tel"
            required
            className="h-10 bg-card font-mono text-base tabular-nums md:text-sm"
          />
          {phoneError ? (
            <p id="phone-error" className="text-xs text-destructive">
              {phoneError}
            </p>
          ) : (
            <p id="phone-help" className="text-[11px] text-muted-foreground">
              {canViewSensitiveCustomers
                ? 'Used by courier to call the recipient (বাংলা digits welcome).'
                : 'Profile phone is masked for your role — confirm the courier mobile number.'}
            </p>
          )}
        </div>
      </div>

      {/* Delivery Area — exact Storefront Checkout Inside Dhaka / Outside Dhaka cards + Specific Area Search */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label className="text-sm font-medium">
            Delivery area <span className="text-destructive">*</span>
          </Label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setSearchSpecificArea((prev) => !prev)}
            className="text-xs font-semibold text-primary underline-offset-4 hover:underline"
          >
            {searchSpecificArea ? 'Choose Inside / Outside Dhaka' : 'Search specific area'}
          </button>
        </div>

        {searchSpecificArea ? (
          <GeographyNodeSelector
            value={value.geographyNodeId || null}
            disabled={disabled}
            deliveryAddress
            initialNode={
              value.geographyNodeId && value.geographyNodeLabel
                ? {
                    id: value.geographyNodeId,
                    name: value.geographyNodeLabel,
                    localName: null,
                    nodeType: '',
                    parentName: null,
                  }
                : null
            }
            onSelect={(node) => {
              onChange({
                geographyNodeId: node?.id ?? '',
                geographyNodeLabel: node?.name ?? '',
                area: node?.name ?? value.area,
                city: node?.id === checkoutDeliveryAreas.dhaka.id ? 'Dhaka' : '',
              });
            }}
          />
        ) : (
          <div role="radiogroup" aria-label="Delivery area" className="grid gap-3 sm:grid-cols-2">
            {commonAreas.map((area) => {
              const Icon = area.icon;
              const isSelected = value.geographyNodeId === area.id;
              const rate = deliveryRates[area.key];
              return (
                <button
                  key={area.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={disabled}
                  onClick={() =>
                    onChange({
                      geographyNodeId: area.id,
                      geographyNodeLabel: area.label,
                      city:
                        area.key === 'dhaka'
                          ? 'Dhaka'
                          : value.city === 'Dhaka'
                            ? ''
                            : value.city,
                    })
                  }
                  className={cn(
                    'flex min-h-16 items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors',
                    isSelected
                      ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary/30'
                      : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={cn(
                        'flex size-9 shrink-0 items-center justify-center rounded-lg',
                        isSelected
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground',
                      )}
                    >
                      <Icon className="size-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">{area.label}</p>
                      <p className="text-xs text-muted-foreground">{area.description}</p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {rate ? (
                      <span className="font-mono text-sm font-semibold text-foreground tabular-nums">
                        {formatBdtAmount(rate.amount, rate.currency)}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {paymentDisallowedByRule ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span>
              The configured delivery rule for this area normally allows only{' '}
              <strong>
                {activeAreaRate?.allowedPaymentMethods.join(', ').replaceAll('_MANUAL', '')}
              </strong>
              . Verify before confirming.
            </span>
          </div>
        ) : null}

        {/* Inline Delivery Charge bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-muted-foreground">Delivery charge:</span>
            {quotingDelivery ? (
              <span className="text-muted-foreground">Calculating…</span>
            ) : isCustomDeliveryActive ? (
              isCustomDeliveryValid ? (
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {Number(customDeliveryAmount) === 0
                    ? 'Free (Custom)'
                    : formatBdtFromMinor(parseDecimal4(customDeliveryAmount), currency)}
                </span>
              ) : (
                <span className="font-medium text-destructive">Invalid amount</span>
              )
            ) : quotedDeliveryAmount !== null ? (
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {Number(quotedDeliveryAmount) === 0
                  ? 'Free'
                  : formatBdtAmount(quotedDeliveryAmount, currency)}
                {quotedDeliveryRuleName ? (
                  <span className="ml-1.5 font-sans font-normal text-muted-foreground">
                    ({quotedDeliveryRuleName})
                  </span>
                ) : null}
              </span>
            ) : (
              <span className="font-medium text-warning">Select an area or set custom charge</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {!isCustomDeliveryActive || Number(customDeliveryAmount) !== 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  onCustomDeliveryAmountChange('0');
                  setShowCustomDelivery(true);
                }}
                className="h-7 px-2 text-xs"
              >
                Free delivery
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setShowCustomDelivery((prev) => !prev)}
              className="h-7 px-2 text-xs text-primary"
            >
              {showCustomDelivery ? 'Hide custom' : 'Adjust'}
            </Button>
            {isCustomDeliveryActive ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  onCustomDeliveryAmountChange('');
                  setShowCustomDelivery(false);
                }}
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                Use rule
              </Button>
            ) : null}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {showCustomDelivery ? (
            <motion.div
              key="custom-delivery"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={ADMIN_MOTION.fast}
              className="overflow-hidden"
            >
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3">
                <div className="w-40 space-y-1">
                  <Label htmlFor="customDeliveryAmount" className="text-xs font-medium">
                    Custom delivery ({currency})
                  </Label>
                  <Input
                    id="customDeliveryAmount"
                    type="text"
                    inputMode="decimal"
                    disabled={disabled}
                    value={customDeliveryAmount}
                    aria-invalid={!isCustomDeliveryValid || undefined}
                    onChange={(event) =>
                      onCustomDeliveryAmountChange(sanitizeDecimalInput(event.target.value, 4))
                    }
                    placeholder={quotedDeliveryAmount ?? '0'}
                    className="h-9 font-mono text-sm tabular-nums"
                  />
                </div>
                <p className="flex-1 text-xs text-muted-foreground">
                  {isCustomDeliveryValid
                    ? 'Leave blank to use the configured delivery rate automatically. No override reason is required.'
                    : 'Enter a valid non-negative decimal (e.g. 60 or 120.50).'}
                </p>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Detailed Address — matches Storefront Checkout textarea */}
      <div className="space-y-1.5">
        <Label htmlFor="addressLine1" className="text-sm font-medium">
          Detailed address <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="addressLine1"
          name="addressLine1"
          rows={2}
          maxLength={500}
          disabled={disabled}
          value={value.addressLine1}
          aria-invalid={Boolean(addressError) || undefined}
          aria-describedby={addressError ? 'addressLine1-error' : undefined}
          onChange={(event) => onChange({ addressLine1: event.target.value })}
          onBlur={() => setTouched((prev) => ({ ...prev, addressLine1: true }))}
          placeholder="House, road, apartment or village, plus a landmark"
          autoComplete="shipping address-line1"
          required
          className="bg-card text-base md:text-sm"
        />
        {addressError ? (
          <p id="addressLine1-error" className="text-xs text-destructive">
            {addressError}
          </p>
        ) : null}
      </div>

      {/* Collapsible Optional Details — matches Storefront Checkout Disclosure */}
      <div className="overflow-hidden rounded-xl border border-border bg-muted/20">
        <button
          type="button"
          onClick={() => setExtraExpanded((prev) => !prev)}
          aria-expanded={extraExpanded}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/40"
        >
          <span>
            Apartment, floor or delivery note{' '}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </span>
          {extraExpanded ? (
            <ChevronUp className="size-4 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
          )}
        </button>

        <AnimatePresence initial={false}>
          {extraExpanded ? (
            <motion.div
              key="address-extra"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={ADMIN_MOTION.panel}
              className="overflow-hidden"
            >
              <div className="space-y-3 border-t border-border/70 p-4">
                <div className="space-y-1.5">
                  <Label htmlFor="addressLine2" className="text-xs font-medium">
                    Apartment or floor{' '}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <Input
                    id="addressLine2"
                    name="addressLine2"
                    maxLength={300}
                    disabled={disabled}
                    value={value.addressLine2}
                    onChange={(event) => onChange({ addressLine2: event.target.value })}
                    placeholder="e.g. Flat 4B, Lift 4"
                    autoComplete="shipping address-line2"
                    className="h-9 bg-card text-base md:text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="deliveryInstructions" className="text-xs font-medium">
                    Delivery note{' '}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <Textarea
                    id="deliveryInstructions"
                    name="deliveryInstructions"
                    rows={2}
                    maxLength={500}
                    disabled={disabled}
                    value={value.instructions}
                    onChange={(event) => onChange({ instructions: event.target.value })}
                    placeholder="e.g. Call before arriving"
                    className="bg-card text-base md:text-sm"
                  />
                </div>

                <div className="grid gap-3 pt-1 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="area" className="text-xs font-medium">
                      Area / Thana
                    </Label>
                    <Input
                      id="area"
                      name="area"
                      disabled={disabled}
                      value={value.area}
                      onChange={(event) => onChange({ area: event.target.value })}
                      placeholder="Optional"
                      className="h-9 bg-card text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="district" className="text-xs font-medium">
                      District
                    </Label>
                    <Input
                      id="district"
                      name="district"
                      disabled={disabled}
                      value={value.district}
                      onChange={(event) => onChange({ district: event.target.value })}
                      placeholder="Optional"
                      className="h-9 bg-card text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="postalCode" className="text-xs font-medium">
                      Postal code
                    </Label>
                    <Input
                      id="postalCode"
                      name="postalCode"
                      inputMode="numeric"
                      disabled={disabled}
                      value={value.postalCode}
                      onChange={(event) => onChange({ postalCode: event.target.value })}
                      placeholder="Optional"
                      className="h-9 bg-card font-mono text-sm tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Only show save-to-customer checkbox when it's a new/modified address for an existing customer */}
      {selectedCustomerId && value.addressLine1.trim() && !matchesSavedAddress ? (
        <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-foreground">
          <input
            type="checkbox"
            checked={value.saveToCustomer}
            disabled={disabled}
            onChange={(event) => onChange({ saveToCustomer: event.target.checked })}
            className="size-4 accent-primary"
          />
          <span>Save this address to the customer&apos;s address book</span>
        </label>
      ) : null}
    </div>
  );
}
