'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, Truck } from 'lucide-react';
import { checkoutDeliveryAreas } from '@maevelle/contracts';

import { GeographyNodeSelector } from '@/components/geography/geography-node-selector';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  cleanBdPhoneInput,
  formatBdtAmount,
  isLikelyValidBdPhone,
} from '@/components/orders/manual-order/types';
import { cn } from '@/lib/utils';

export interface BangladeshAddressValue {
  readonly recipientName: string;
  readonly phone: string;
  readonly geographyNodeId: string;
  readonly geographyNodeLabel: string;
  readonly addressLine1: string;
  readonly addressLine2: string;
  readonly instructions?: string;
  readonly area: string;
  readonly city: string;
  readonly district: string;
  readonly postalCode: string;
  readonly countryCode: string;
}

const COMMON_AREAS = [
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

interface BangladeshAddressFieldsProps {
  readonly idPrefix: string;
  readonly value: BangladeshAddressValue;
  readonly onChange: (changes: Partial<BangladeshAddressValue>) => void;
  readonly areaRates?: {
    readonly dhaka?: { readonly amount: string; readonly currency: string } | null;
    readonly nationwide?: { readonly amount: string; readonly currency: string } | null;
  } | null;
  readonly showInstructions?: boolean;
  readonly disabled?: boolean;
}

/**
 * Shared Bangladesh delivery address fields matching Storefront Checkout
 * (`apps/storefront/features/checkout/components/delivery-fields.tsx`) and
 * Manual Order (`apps/admin/components/orders/manual-order/delivery-address-section.tsx`).
 */
export function BangladeshAddressFields({
  idPrefix,
  value,
  onChange,
  areaRates,
  showInstructions = false,
  disabled = false,
}: BangladeshAddressFieldsProps) {
  const hasSpecificArea =
    Boolean(value.geographyNodeId) &&
    !COMMON_AREAS.some((area) => area.id === value.geographyNodeId);

  const [searchSpecificArea, setSearchSpecificArea] = useState(hasSpecificArea);
  const [extraExpanded, setExtraExpanded] = useState(
    Boolean(value.addressLine2 || value.instructions || value.postalCode),
  );
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (hasSpecificArea) setSearchSpecificArea(true);
  }, [hasSpecificArea]);

  useEffect(() => {
    if (value.addressLine2 || value.instructions || value.postalCode) setExtraExpanded(true);
  }, [value.addressLine2, value.instructions, value.postalCode]);

  const phoneError =
    touched.phone && value.phone.trim() && !isLikelyValidBdPhone(value.phone)
      ? 'Enter a valid Bangladesh mobile number (e.g. 01712345678).'
      : '';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-recipient`}>
            Full name <span className="text-destructive">*</span>
          </Label>
          <Input
            id={`${idPrefix}-recipient`}
            value={value.recipientName}
            disabled={disabled}
            onChange={(e) => onChange({ recipientName: e.target.value })}
            placeholder="Recipient's full name"
            autoComplete="shipping name"
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-phone`}>
            Mobile number <span className="text-destructive">*</span>
          </Label>
          <Input
            id={`${idPrefix}-phone`}
            type="tel"
            inputMode="tel"
            value={value.phone}
            disabled={disabled}
            aria-invalid={Boolean(phoneError) || undefined}
            onChange={(e) => onChange({ phone: cleanBdPhoneInput(e.target.value) })}
            onBlur={() => setTouched((prev) => ({ ...prev, phone: true }))}
            placeholder="01712345678"
            autoComplete="shipping tel"
            className="font-mono tabular-nums"
            required
          />
          {phoneError ? (
            <p className="text-xs text-destructive">{phoneError}</p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Used by courier to call the recipient (বাংলা digits welcome).
            </p>
          )}
        </div>
      </div>

      {/* Authoritative Delivery Area Selector matching Manual Order & Storefront Checkout */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>
            Delivery area <span className="text-destructive">*</span>
          </Label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setSearchSpecificArea((prev) => !prev)}
            className="cursor-pointer text-xs font-semibold text-primary underline-offset-4 hover:underline"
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
              value.geographyNodeId && (value.geographyNodeLabel || value.area)
                ? {
                    id: value.geographyNodeId,
                    name: value.geographyNodeLabel || value.area,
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
                city: node?.id === checkoutDeliveryAreas.dhaka.id ? 'Dhaka' : value.city,
              });
            }}
          />
        ) : (
          <div
            role="radiogroup"
            aria-label="Delivery area"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
          >
            {COMMON_AREAS.map((area) => {
              const Icon = area.icon;
              const isSelected = value.geographyNodeId === area.id;
              const rate = areaRates?.[area.key];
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
                      area: area.label,
                      city:
                        area.key === 'dhaka'
                          ? 'Dhaka'
                          : value.city === 'Dhaka'
                            ? ''
                            : value.city,
                      district: area.key === 'dhaka' ? 'Dhaka' : value.district,
                    })
                  }
                  className={cn(
                    'flex min-h-16 cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-3 text-left transition-colors',
                    isSelected
                      ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary/30'
                      : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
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
                  {rate ? (
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
                      {formatBdtAmount(rate.amount, rate.currency)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Detailed Address — matches Storefront Checkout & Manual Order textarea */}
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-line1`}>
          Detailed address <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id={`${idPrefix}-line1`}
          rows={2}
          maxLength={500}
          value={value.addressLine1}
          disabled={disabled}
          onChange={(e) => onChange({ addressLine1: e.target.value })}
          placeholder="House, road, apartment or village, plus a landmark"
          autoComplete="shipping address-line1"
          className="bg-card text-base md:text-sm"
          required
        />
      </div>

      {/* Collapsible Optional Details — matches Storefront Checkout & Manual Order */}
      <div className="overflow-hidden rounded-xl border border-border bg-muted/20">
        <button
          type="button"
          disabled={disabled}
          aria-expanded={extraExpanded}
          onClick={() => setExtraExpanded((prev) => !prev)}
          className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/40"
        >
          <span>
            Apartment, floor or delivery note{' '}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </span>
          {extraExpanded ? (
            <ChevronUp className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
        </button>

        {extraExpanded ? (
          <div className="space-y-3 border-t border-border/70 p-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-line2`} className="text-xs font-medium">
                Apartment or floor{' '}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id={`${idPrefix}-line2`}
                maxLength={300}
                value={value.addressLine2}
                disabled={disabled}
                onChange={(e) => onChange({ addressLine2: e.target.value })}
                placeholder="e.g. Flat 4B, Lift 4"
                autoComplete="shipping address-line2"
                className="bg-card"
              />
            </div>

            {showInstructions ? (
              <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-instructions`} className="text-xs font-medium">
                  Delivery note{' '}
                  <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Textarea
                  id={`${idPrefix}-instructions`}
                  rows={2}
                  maxLength={500}
                  value={value.instructions ?? ''}
                  disabled={disabled}
                  onChange={(e) => onChange({ instructions: e.target.value })}
                  placeholder="e.g. Call before arriving"
                  className="bg-card"
                />
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-area`} className="text-xs font-medium">
                  Area / Thana
                </Label>
                <Input
                  id={`${idPrefix}-area`}
                  value={value.area}
                  disabled={disabled}
                  onChange={(e) => onChange({ area: e.target.value })}
                  placeholder="Optional"
                  className="bg-card"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-district`} className="text-xs font-medium">
                  District
                </Label>
                <Input
                  id={`${idPrefix}-district`}
                  value={value.district}
                  disabled={disabled}
                  onChange={(e) => onChange({ district: e.target.value })}
                  placeholder="Optional"
                  className="bg-card"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-postal`} className="text-xs font-medium">
                  Postal code
                </Label>
                <Input
                  id={`${idPrefix}-postal`}
                  value={value.postalCode}
                  disabled={disabled}
                  onChange={(e) => onChange({ postalCode: e.target.value })}
                  inputMode="numeric"
                  className="bg-card font-mono tabular-nums"
                  placeholder="Optional"
                />
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
