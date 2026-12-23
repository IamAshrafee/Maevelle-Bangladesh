'use client';

import { useState, type ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import type { CashShortfallPolicyInputDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';

const orderStateOptions = [
  { value: 'PENDING', label: 'Pending', hint: 'Before order confirmation' },
  { value: 'CONFIRMED', label: 'Confirmed', hint: 'Accepted and in fulfillment' },
  { value: 'COMPLETED', label: 'Completed', hint: 'Delivered & finalized' },
] as const;

function parseWholeBdt(raw: string, label: string): bigint {
  if (!/^[0-9]{1,16}$/.test(raw)) {
    throw new Error(`${label} must be a whole BDT amount (digits only, e.g. 20).`);
  }
  return BigInt(raw);
}

export function cashPolicyBody(f: FormData): CashShortfallPolicyInputDto {
  const text = (key: string) => String(f.get(key) ?? '').trim();

  const revision = text('revision');
  if (!revision || revision.length > 64) {
    throw new Error('Enter a policy revision name (1–64 characters).');
  }

  const maxAdjRaw = text('maximumPerAdjustment');
  const maxOrderRaw = text('maximumPerOrder');
  const maxStaffDayRaw = text('maximumPerStaffDay');
  const selfLimitRaw = text('selfApprovalLimit');

  const maxAdj = parseWholeBdt(maxAdjRaw, 'Maximum per adjustment');
  const maxOrder = parseWholeBdt(maxOrderRaw, 'Maximum per order');
  const maxStaffDay = parseWholeBdt(maxStaffDayRaw, 'Maximum per staff / UTC day');
  const selfLimit = parseWholeBdt(selfLimitRaw, 'Self-approval limit');

  if (maxAdj <= 0n) {
    throw new Error('Maximum per adjustment must be greater than 0 BDT.');
  }
  if (maxOrder < maxAdj) {
    throw new Error('Maximum per order must be at least the maximum per adjustment.');
  }
  if (maxStaffDay < maxAdj) {
    throw new Error('Maximum per staff / UTC day must be at least the maximum per adjustment.');
  }
  if (selfLimit > maxAdj) {
    throw new Error('Self-approval limit cannot exceed the maximum per adjustment.');
  }

  const effectiveRaw = text('effectiveFrom');
  const expiresRaw = text('expiresAt');
  const effectiveMs = Date.parse(effectiveRaw);
  const expiresMs = Date.parse(expiresRaw);
  if (Number.isNaN(effectiveMs) || Number.isNaN(expiresMs)) {
    throw new Error('Enter valid start and expiry dates.');
  }
  if (effectiveMs >= expiresMs) {
    throw new Error('Expiry date must be after the effective start date.');
  }

  const allowedOrderStates = f
    .getAll('allowedOrderStates')
    .map(String) as CashShortfallPolicyInputDto['allowedOrderStates'];
  if (allowedOrderStates.length === 0) {
    throw new Error('Select at least one eligible Order state.');
  }

  const accountingReference = text('accountingReference');
  const invoiceTreatmentReference = text('invoiceTreatmentReference');
  const courierShortCollectionReference = text('courierShortCollectionReference');
  if (!accountingReference || !invoiceTreatmentReference || !courierShortCollectionReference) {
    throw new Error('All three governance reference fields are required.');
  }

  return {
    revision,
    scope: text('scope') as CashShortfallPolicyInputDto['scope'],
    maximumPerAdjustment: maxAdjRaw,
    maximumPerOrder: maxOrderRaw,
    maximumPerStaffDay: maxStaffDayRaw,
    selfApprovalLimit: selfLimitRaw,
    allowedOrderStates,
    effectiveFrom: new Date(effectiveMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    accountingReference,
    invoiceTreatmentReference,
    courierShortCollectionReference,
  };
}

function FormSection({
  step,
  title,
  description,
  children,
}: {
  readonly step: string;
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-muted/20 p-4 space-y-3.5">
      <div className="space-y-0.5">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-[11px] font-bold text-primary">
            {step}
          </span>
          {title}
        </h4>
        <p className="text-xs text-muted-foreground pl-7">{description}</p>
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function BdtLimitField({
  label,
  name,
  description,
  placeholder,
  value,
  onChange,
}: {
  readonly label: string;
  readonly name: string;
  readonly description: string;
  readonly placeholder: string;
  readonly value: string;
  readonly onChange: (next: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground">
      <span>{label}</span>
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground"
        >
          ৳
        </span>
        <Input
          name={name}
          type="text"
          inputMode="numeric"
          pattern="[0-9]{1,16}"
          maxLength={16}
          required
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          data-field-label={`${label} (BDT)`}
          className="h-9 bg-card pl-7 font-mono tabular-nums"
        />
      </div>
      <span className="text-[11px] font-normal text-muted-foreground leading-snug">
        {description}
      </span>
    </label>
  );
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CashPolicyFields() {
  const [revision, setRevision] = useState('');
  const [scope, setScope] = useState<CashShortfallPolicyInputDto['scope']>('BUSINESS');
  const [maxAdj, setMaxAdj] = useState('');
  const [maxOrder, setMaxOrder] = useState('');
  const [maxStaffDay, setMaxStaffDay] = useState('');
  const [selfLimit, setSelfLimit] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [allowedStates, setAllowedStates] = useState<string[]>([]);
  const [accountingRef, setAccountingRef] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [courierRef, setCourierRef] = useState('');
  const [templateNotice, setTemplateNotice] = useState(false);

  function applyProductionTemplate() {
    const start = new Date();
    const end = new Date(start);
    end.setFullYear(end.getFullYear() + 1);
    setRevision(`cod-shortfall-${start.getFullYear()}-v1`);
    setScope('BUSINESS');
    setMaxAdj('10');
    setMaxOrder('10');
    setMaxStaffDay('200');
    setSelfLimit('0');
    setEffectiveFrom(toLocalDateTimeInput(start));
    setExpiresAt(toLocalDateTimeInput(end));
    setAllowedStates(['CONFIRMED', 'COMPLETED']);
    setTemplateNotice(true);
  }

  function toggleOrderState(state: string, checked: boolean) {
    setAllowedStates((prev) =>
      checked ? (prev.includes(state) ? prev : [...prev, state]) : prev.filter((s) => s !== state),
    );
  }

  const limitWarning = (() => {
    const valid = (v: string) => /^[0-9]{1,16}$/.test(v);
    if (valid(maxAdj) && BigInt(maxAdj) <= 0n) {
      return 'Maximum per adjustment must be greater than ৳0.';
    }
    if (valid(maxAdj) && valid(maxOrder) && BigInt(maxOrder) < BigInt(maxAdj)) {
      return 'Per-order gross limit must be at least the maximum per adjustment.';
    }
    if (valid(maxAdj) && valid(maxStaffDay) && BigInt(maxStaffDay) < BigInt(maxAdj)) {
      return 'Staff daily gross limit must be at least the maximum per adjustment.';
    }
    if (valid(maxAdj) && valid(selfLimit) && BigInt(selfLimit) > BigInt(maxAdj)) {
      return 'Self-approval limit cannot exceed the maximum per adjustment.';
    }
    return null;
  })();

  return (
    <div className="sm:col-span-2 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
        <div className="text-xs text-muted-foreground">
          {templateNotice
            ? 'Standard business defaults applied. Enter your 3 approved governance references in Step 4 and verify the limits before reviewing.'
            : 'Pre-fill conservative production defaults (Business proposal, 1-year window, dual approval required).'}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={applyProductionTemplate}
          className="h-8 gap-1.5 text-xs shrink-0"
        >
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          Use standard template
        </Button>
      </div>

      <FormSection
        step="1"
        title="Policy identity & scope"
        description="Name this policy version and choose whether it applies to real operations or testing."
      >
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground">
          <span>Policy revision</span>
          <Input
            name="revision"
            type="text"
            maxLength={64}
            required
            autoComplete="off"
            placeholder="e.g. cod-shortfall-2026-v1"
            value={revision}
            onChange={(event) => setRevision(event.target.value)}
            data-field-label="Policy revision"
            className="h-9 bg-card"
          />
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground">
          <span>Evidence scope</span>
          <NativeSelect
            name="scope"
            required
            value={scope}
            onChange={(event) =>
              setScope(event.target.value as CashShortfallPolicyInputDto['scope'])
            }
            data-field-label="Evidence scope"
            className="w-full bg-card"
          >
            <option value="BUSINESS">Business proposal</option>
            <option value="SYNTHETIC">Synthetic test policy</option>
          </NativeSelect>
        </label>
      </FormSection>

      <FormSection
        step="2"
        title="Shortfall limits (whole BDT)"
        description="Whole-taka caps for Cash on Delivery differences. No decimals allowed."
      >
        <BdtLimitField
          label="Maximum per adjustment"
          name="maximumPerAdjustment"
          placeholder="e.g. 20"
          description="Largest single cash shortfall allowed on one request (must be > 0)."
          value={maxAdj}
          onChange={setMaxAdj}
        />
        <BdtLimitField
          label="Gross maximum per Order"
          name="maximumPerOrder"
          placeholder="e.g. 50"
          description="Total cumulative shortfall allowed on a single order (≥ per adjustment)."
          value={maxOrder}
          onChange={setMaxOrder}
        />
        <BdtLimitField
          label="Gross maximum per staff / UTC day"
          name="maximumPerStaffDay"
          placeholder="e.g. 200"
          description="Daily cap across all orders handled by one operator (≥ per adjustment)."
          value={maxStaffDay}
          onChange={setMaxStaffDay}
        />
        <BdtLimitField
          label="Self-approval limit"
          name="selfApprovalLimit"
          placeholder="e.g. 0"
          description="Max amount an operator may approve alone. Use 0 to require a reviewer (≤ per adjustment)."
          value={selfLimit}
          onChange={setSelfLimit}
        />
        {limitWarning && (
          <p
            role="alert"
            className="sm:col-span-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground"
          >
            {limitWarning}
          </p>
        )}
      </FormSection>

      <FormSection
        step="3"
        title="Effective window & eligible orders"
        description="Choose when this rule applies and which COD order stages allow shortfall adjustments."
      >
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground">
          <span>Effective from (local time)</span>
          <Input
            name="effectiveFrom"
            type="datetime-local"
            required
            value={effectiveFrom}
            onChange={(event) => setEffectiveFrom(event.target.value)}
            data-field-label="Effective from (local time)"
            className="h-9 bg-card"
          />
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground">
          <span>Expires (local time)</span>
          <Input
            name="expiresAt"
            type="datetime-local"
            required
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            data-field-label="Expires (local time)"
            className="h-9 bg-card"
          />
        </label>
        <fieldset className="grid gap-2 sm:col-span-2">
          <legend className="text-sm font-medium text-foreground">
            Eligible Order states (COD only)
          </legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {orderStateOptions.map((option) => (
              <label
                key={option.value}
                className="flex min-h-11 items-start gap-2.5 rounded-md border border-border bg-card px-3 py-2 text-sm cursor-pointer transition-colors hover:bg-muted/40"
              >
                <Checkbox
                  name="allowedOrderStates"
                  value={option.value}
                  checked={allowedStates.includes(option.value)}
                  onCheckedChange={(checked) => toggleOrderState(option.value, Boolean(checked))}
                  className="mt-0.5"
                />
                <span className="grid gap-0.5">
                  <span className="text-xs font-medium text-foreground">{option.label}</span>
                  <span className="text-[11px] font-normal text-muted-foreground leading-snug">
                    {option.hint}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </FormSection>

      <FormSection
        step="4"
        title="Governance & approval references"
        description="Write a short note or document link for each item below. These are your own business records (not system codes)."
      >
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground sm:col-span-2">
          <span>Accounting decision reference</span>
          <Input
            name="accountingReference"
            type="text"
            maxLength={512}
            required
            autoComplete="off"
            placeholder="e.g. Owner memo 2026-12-23: record shortfall as rounding expense"
            value={accountingRef}
            onChange={(event) => setAccountingRef(event.target.value)}
            data-field-label="Accounting decision reference"
            className="h-9 bg-card"
          />
          <span className="text-[11px] font-normal text-muted-foreground leading-snug">
            How your books treat the missing cash (e.g. minor variance expense, owner memo date, or
            accountant approval note).
          </span>
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground sm:col-span-2">
          <span>Invoice treatment reference</span>
          <Input
            name="invoiceTreatmentReference"
            type="text"
            maxLength={512}
            required
            autoComplete="off"
            placeholder="e.g. Keep invoice total unchanged; log shortfall as adjustment"
            value={invoiceRef}
            onChange={(event) => setInvoiceRef(event.target.value)}
            data-field-label="Invoice treatment reference"
            className="h-9 bg-card"
          />
          <span className="text-[11px] font-normal text-muted-foreground leading-snug">
            Whether the customer invoice stays at full value or gets adjusted when cash comes in
            slightly short.
          </span>
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground sm:col-span-2">
          <span>Courier short-collection permission</span>
          <Input
            name="courierShortCollectionReference"
            type="text"
            maxLength={512}
            required
            autoComplete="off"
            placeholder="e.g. Own rider / courier policy — short collection up to ৳10 allowed"
            value={courierRef}
            onChange={(event) => setCourierRef(event.target.value)}
            data-field-label="Courier short-collection permission"
            className="h-9 bg-card"
          />
          <span className="text-[11px] font-normal text-muted-foreground leading-snug">
            Which delivery team or courier agreement permits accepting slightly less cash at the
            doorstep (and how they report it).
          </span>
        </label>
      </FormSection>
    </div>
  );
}
