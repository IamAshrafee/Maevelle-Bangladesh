'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type {
  ApiEnvelope,
  SupplierBalanceDueEventDto,
  SupplierDto,
  SupplierServiceScopeDto,
  SupplierStatusDto,
  SupplierTypeDto,
} from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { supplyRequest } from '@/lib/supply/api';

export interface SupplierDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly supplier?: SupplierDto | undefined;
  readonly onSuccess?: (saved: SupplierDto) => void;
}

const SUPPLIER_TYPES: { value: SupplierTypeDto; label: string }[] = [
  { value: 'MANUFACTURER', label: 'Manufacturer' },
  { value: 'WHOLESALER', label: 'Wholesaler' },
  { value: 'DISTRIBUTOR', label: 'Distributor' },
  { value: 'AGENT', label: 'Sourcing Agent' },
  { value: 'LOCAL_VENDOR', label: 'Local Vendor' },
  { value: 'OTHER', label: 'Other' },
];

const SUPPLIER_STATUSES: { value: SupplierStatusDto; label: string }[] = [
  { value: 'ACTIVE', label: 'Active (Open for orders)' },
  { value: 'INACTIVE', label: 'Inactive (Paused)' },
  { value: 'BLOCKED', label: 'Blocked (Restricted)' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const BALANCE_DUE_EVENTS: { value: SupplierBalanceDueEventDto; label: string }[] = [
  { value: 'BEFORE_DISPATCH', label: 'Before supplier dispatch' },
  { value: 'CHINA_WAREHOUSE_RECEIPT', label: 'At China warehouse receipt' },
  { value: 'BANGLADESH_WAREHOUSE_RECEIPT', label: 'At Bangladesh warehouse receipt' },
  { value: 'DOORSTEP_DELIVERY', label: 'At doorstep delivery' },
  { value: 'NET_TERMS', label: 'On agreed net terms' },
  { value: 'CUSTOM', label: 'Custom event (describe below)' },
];

const SERVICE_SCOPES: { value: SupplierServiceScopeDto; label: string }[] = [
  { value: 'SOURCING', label: 'Product sourcing' },
  { value: 'PURCHASING', label: 'Supplier purchasing' },
  { value: 'CHINA_LOCAL_DELIVERY', label: 'China local delivery' },
  { value: 'INTERNATIONAL_FREIGHT', label: 'International freight' },
  { value: 'IMPORT_CLEARANCE', label: 'Import & customs clearance' },
  { value: 'BANGLADESH_FINAL_MILE', label: 'Bangladesh final-mile delivery' },
];

export function SupplierDialog({ open, onOpenChange, supplier, onSuccess }: SupplierDialogProps) {
  const isEditing = Boolean(supplier);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<SupplierStatusDto>('ACTIVE');
  const [supplierType, setSupplierType] = useState<SupplierTypeDto>('MANUFACTURER');
  const [countryCode, setCountryCode] = useState('CN');
  const [preferredCurrencyCode, setPreferredCurrencyCode] = useState<'BDT' | 'CNY' | 'USD' | ''>(
    'CNY',
  );
  const [leadTimeDays, setLeadTimeDays] = useState<string>('14');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [defaultAdvancePercentage, setDefaultAdvancePercentage] = useState('');
  const [balanceDueEvent, setBalanceDueEvent] = useState<SupplierBalanceDueEventDto | ''>('');
  const [serviceScope, setServiceScope] = useState<readonly SupplierServiceScopeDto[]>([]);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDirty = isEditing
    ? Boolean(
        supplier &&
        (name !== supplier.name ||
          code !== supplier.code ||
          status !== supplier.status ||
          supplierType !== supplier.supplierType ||
          countryCode !== (supplier.countryCode ?? '') ||
          preferredCurrencyCode !== (supplier.preferredCurrencyCode ?? '') ||
          leadTimeDays !==
            (supplier.leadTimeDays !== undefined ? String(supplier.leadTimeDays) : '') ||
          paymentTerms !== (supplier.paymentTerms ?? '') ||
          defaultAdvancePercentage !== (supplier.defaultAdvancePercentage ?? '') ||
          balanceDueEvent !== (supplier.balanceDueEvent ?? '') ||
          websiteUrl !== (supplier.websiteUrl ?? '') ||
          contactName !== (supplier.contactName ?? '') ||
          contactEmail !== (supplier.contactEmail ?? '') ||
          contactPhone !== (supplier.contactPhone ?? '') ||
          notes !== (supplier.notes ?? '')),
      )
    : name.trim() !== '' ||
      code.trim() !== '' ||
      contactName.trim() !== '' ||
      notes.trim() !== '' ||
      websiteUrl.trim() !== '' ||
      contactEmail.trim() !== '' ||
      contactPhone.trim() !== '' ||
      leadTimeDays !== '14' ||
      defaultAdvancePercentage !== '30';

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: saving,
    title: isEditing ? 'Discard supplier changes?' : 'Discard new supplier draft?',
  });

  useEffect(() => {
    if (open) {
      setError(null);
      if (supplier) {
        setName(supplier.name);
        setCode(supplier.code);
        setStatus(supplier.status);
        setSupplierType(supplier.supplierType);
        setCountryCode(supplier.countryCode ?? '');
        setPreferredCurrencyCode(supplier.preferredCurrencyCode ?? '');
        setLeadTimeDays(supplier.leadTimeDays !== undefined ? String(supplier.leadTimeDays) : '');
        setPaymentTerms(supplier.paymentTerms ?? '');
        setDefaultAdvancePercentage(supplier.defaultAdvancePercentage ?? '');
        setBalanceDueEvent(supplier.balanceDueEvent ?? '');
        setServiceScope(supplier.serviceScope);
        setWebsiteUrl(supplier.websiteUrl ?? '');
        setContactName(supplier.contactName ?? '');
        setContactEmail(supplier.contactEmail ?? '');
        setContactPhone(supplier.contactPhone ?? '');
        setNotes(supplier.notes ?? '');
      } else {
        setName('');
        setCode('');
        setStatus('ACTIVE');
        setSupplierType('MANUFACTURER');
        setCountryCode('CN');
        setPreferredCurrencyCode('CNY');
        setLeadTimeDays('14');
        setPaymentTerms('30% deposit, 70% before dispatch');
        setDefaultAdvancePercentage('30');
        setBalanceDueEvent('BEFORE_DISPATCH');
        setServiceScope(['PURCHASING']);
        setWebsiteUrl('');
        setContactName('');
        setContactEmail('');
        setContactPhone('');
        setNotes('');
      }
    }
  }, [open, supplier]);

  function applyIntermediaryPreset() {
    setSupplierType('AGENT');
    setCountryCode('BD');
    setPreferredCurrencyCode('BDT');
    setDefaultAdvancePercentage('70');
    setBalanceDueEvent('DOORSTEP_DELIVERY');
    setServiceScope(SERVICE_SCOPES.map((scope) => scope.value));
    setPaymentTerms(
      '70% merchandise advance; remaining merchandise and logistics charges due after delivery.',
    );
  }

  function toggleServiceScope(value: SupplierServiceScopeDto, checked: boolean) {
    setServiceScope((current) =>
      checked ? [...new Set([...current, value])] : current.filter((scope) => scope !== value),
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Supplier name is required.');
      return;
    }
    if (!isEditing && !code.trim()) {
      setError('Supplier code is required.');
      return;
    }

    setSaving(true);
    setError(null);

    const payload = {
      name: name.trim(),
      status,
      supplierType,
      countryCode: countryCode.trim().toUpperCase() || undefined,
      preferredCurrencyCode: preferredCurrencyCode || undefined,
      leadTimeDays: leadTimeDays ? Math.max(0, parseInt(leadTimeDays, 10)) : undefined,
      paymentTerms: paymentTerms.trim() || undefined,
      defaultAdvancePercentage: defaultAdvancePercentage || undefined,
      balanceDueEvent: balanceDueEvent || undefined,
      serviceScope,
      websiteUrl: websiteUrl.trim() || undefined,
      contactName: contactName.trim() || undefined,
      contactEmail: contactEmail.trim() || undefined,
      contactPhone: contactPhone.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    try {
      if (isEditing && supplier) {
        const response = await supplyRequest<ApiEnvelope<SupplierDto>>(
          `/admin/suppliers/${supplier.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              version: supplier.version,
              ...payload,
            }),
          },
        );
        onSuccess?.(response.data);
      } else {
        const response = await supplyRequest<ApiEnvelope<SupplierDto>>('/admin/suppliers', {
          method: 'POST',
          body: JSON.stringify({
            code: code.trim().toUpperCase(),
            ...payload,
          }),
        });
        onSuccess?.(response.data);
      }
      handleOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save supplier.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-2xl">
          <SheetHeader className="shrink-0 border-b border-border/60 px-6 py-4 pr-12 text-left">
            <SheetTitle>{isEditing ? 'Edit Supplier Profile' : 'Add New Supplier'}</SheetTitle>
            <SheetDescription>
              {isEditing
                ? `Update commercial terms, contact details, and lead time for ${supplier?.name}.`
                : 'Register a manufacturer, wholesaler, or vendor with buying agreements and lead time defaults.'}
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <SheetBody className="space-y-4 px-6 py-4">
              {error ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                  {error}
                </div>
              ) : null}

              {!isEditing ? (
                <div className="flex flex-col gap-3 rounded-lg border border-primary/25 bg-primary-subtle p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium">Using a sourcing and import intermediary?</p>
                    <p className="text-xs text-muted-foreground">
                      Apply an editable SkyBuy-style payment and end-to-end service setup.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={applyIntermediaryPreset}
                  >
                    Apply intermediary preset
                  </Button>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="supplier-name">Supplier Name *</FieldLabel>
                  <Input
                    id="supplier-name"
                    name="supplierName"
                    autoComplete="organization"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Guangzhou Silk Garments Co."
                    required
                    disabled={saving}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="supplier-code">Supplier Code *</FieldLabel>
                  <Input
                    id="supplier-code"
                    name="supplierCode"
                    autoComplete="off"
                    spellCheck={false}
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="e.g. CN-SILK-01"
                    required={!isEditing}
                    disabled={isEditing || saving}
                    className="font-mono"
                  />
                  {isEditing ? (
                    <FieldDescription>Supplier code is permanent once assigned.</FieldDescription>
                  ) : (
                    <FieldDescription>
                      Unique identifier used across POs and shipments.
                    </FieldDescription>
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="supplier-type">Supplier Type</FieldLabel>
                  <NativeSelect
                    id="supplier-type"
                    name="supplierType"
                    value={supplierType}
                    onChange={(e) => setSupplierType(e.target.value as SupplierTypeDto)}
                    disabled={saving}
                    className="w-full"
                  >
                    {SUPPLIER_TYPES.map((t) => (
                      <NativeSelectOption key={t.value} value={t.value}>
                        {t.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>

                <Field>
                  <FieldLabel htmlFor="supplier-status">Status</FieldLabel>
                  <NativeSelect
                    id="supplier-status"
                    name="supplierStatus"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SupplierStatusDto)}
                    disabled={saving}
                    className="w-full"
                  >
                    {SUPPLIER_STATUSES.map((s) => (
                      <NativeSelectOption key={s.value} value={s.value}>
                        {s.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>

                <Field>
                  <FieldLabel htmlFor="supplier-currency">Preferred Currency</FieldLabel>
                  <NativeSelect
                    id="supplier-currency"
                    name="preferredCurrencyCode"
                    value={preferredCurrencyCode}
                    onChange={(e) =>
                      setPreferredCurrencyCode(e.target.value as 'BDT' | 'CNY' | 'USD' | '')
                    }
                    disabled={saving}
                    className="w-full"
                  >
                    <NativeSelectOption value="">Not Set</NativeSelectOption>
                    <NativeSelectOption value="CNY">CNY (Chinese Yuan)</NativeSelectOption>
                    <NativeSelectOption value="USD">USD (US Dollar)</NativeSelectOption>
                    <NativeSelectOption value="BDT">BDT (Bangladeshi Taka)</NativeSelectOption>
                  </NativeSelect>
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="supplier-country">Country Code</FieldLabel>
                  <Input
                    id="supplier-country"
                    name="countryCode"
                    autoComplete="country"
                    spellCheck={false}
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value.toUpperCase().slice(0, 2))}
                    placeholder="CN, BD, VN"
                    maxLength={2}
                    disabled={saving}
                    className="font-mono uppercase"
                  />
                  <FieldDescription>2-letter ISO code (e.g. CN, BD)</FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="supplier-lead-time">Lead Time (Days)</FieldLabel>
                  <Input
                    id="supplier-lead-time"
                    name="leadTimeDays"
                    type="number"
                    min="0"
                    value={leadTimeDays}
                    onChange={(e) => setLeadTimeDays(e.target.value)}
                    placeholder="14"
                    disabled={saving}
                  />
                  <FieldDescription>Auto-sets PO expected arrival</FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="supplier-website">Website URL</FieldLabel>
                  <Input
                    id="supplier-website"
                    name="websiteUrl"
                    autoComplete="url"
                    spellCheck={false}
                    type="url"
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                    placeholder="https://supplier.com"
                    disabled={saving}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="supplier-terms">Commercial & Payment Terms</FieldLabel>
                <Input
                  id="supplier-terms"
                  name="paymentTerms"
                  autoComplete="off"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="e.g. Net 30, or 30% deposit, 70% before dispatch"
                  disabled={saving}
                />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="supplier-advance">Default Advance (%)</FieldLabel>
                  <Input
                    id="supplier-advance"
                    name="defaultAdvancePercentage"
                    autoComplete="off"
                    inputMode="decimal"
                    value={defaultAdvancePercentage}
                    onChange={(event) => setDefaultAdvancePercentage(event.target.value)}
                    placeholder="70"
                    pattern="^(?:100(?:\.0{1,4})?|\d{1,2}(?:\.\d{1,4})?)$"
                    disabled={saving}
                    className="font-mono tabular-nums"
                  />
                  <FieldDescription>
                    Planning default only; Finance records actual payments.
                  </FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="supplier-balance-event">Balance Due Event</FieldLabel>
                  <NativeSelect
                    id="supplier-balance-event"
                    name="balanceDueEvent"
                    value={balanceDueEvent}
                    onChange={(event) =>
                      setBalanceDueEvent(event.target.value as SupplierBalanceDueEventDto | '')
                    }
                    disabled={saving}
                    className="w-full"
                  >
                    <NativeSelectOption value="">Not specified</NativeSelectOption>
                    {BALANCE_DUE_EVENTS.map((event) => (
                      <NativeSelectOption key={event.value} value={event.value}>
                        {event.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              </div>

              <Field>
                <FieldLabel>Services Provided</FieldLabel>
                <div className="grid gap-2 rounded-lg border bg-card p-3 sm:grid-cols-2">
                  {SERVICE_SCOPES.map((scope) => {
                    const checked = serviceScope.includes(scope.value);
                    return (
                      <label
                        key={scope.value}
                        className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(nextChecked) =>
                            toggleServiceScope(scope.value, nextChecked === true)
                          }
                          disabled={saving}
                        />
                        <span>{scope.label}</span>
                      </label>
                    );
                  })}
                </div>
                <FieldDescription>
                  Defines which costs and logistics evidence this supplier can legitimately provide.
                </FieldDescription>
              </Field>

              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-xs font-semibold text-foreground">Primary Contact Details</p>
                <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="contact-name">Contact Person</FieldLabel>
                    <Input
                      id="contact-name"
                      name="contactName"
                      autoComplete="name"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Manager / Agent name"
                      disabled={saving}
                    />
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="contact-email">Email</FieldLabel>
                    <Input
                      id="contact-email"
                      name="contactEmail"
                      type="email"
                      autoComplete="email"
                      spellCheck={false}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="sales@supplier.com"
                      disabled={saving}
                    />
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="contact-phone">Phone / WhatsApp</FieldLabel>
                    <Input
                      id="contact-phone"
                      name="contactPhone"
                      type="tel"
                      autoComplete="tel"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+86 138 0000 0000"
                      disabled={saving}
                    />
                  </Field>
                </div>
              </div>

              <Field>
                <FieldLabel htmlFor="supplier-notes">Internal Notes</FieldLabel>
                <Textarea
                  id="supplier-notes"
                  name="notes"
                  autoComplete="off"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Factory capabilities, production quality notes, bank details, or communication preferences…"
                  rows={3}
                  disabled={saving}
                />
              </Field>
            </SheetBody>

            <SheetFooter className="shrink-0 border-t border-border/60 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:flex-row sm:justify-end">
              <SheetClose render={<Button type="button" variant="outline" disabled={saving} />}>
                Cancel
              </SheetClose>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Check className="size-4" />
                )}
                <span>{isEditing ? 'Save Changes' : 'Create Supplier'}</span>
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {discardConfirmDialog}
    </>
  );
}
