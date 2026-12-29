'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Info,
  Loader2,
  Phone,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import type { ManualOrderCustomerCandidateDto } from '@maevelle/contracts';

import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { fetchApiData } from '@/lib/api';
import {
  cleanBdPhoneInput,
  formatBdtAmount,
  formatRestrictionLabel,
  getInitials,
  isLikelyValidBdPhone,
} from './types';

interface InlineCustomerSectionProps {
  readonly name: string;
  readonly phone: string;
  readonly email: string;
  readonly canViewSensitiveCustomers?: boolean;
  readonly onNameChange: (value: string) => void;
  readonly onPhoneChange: (value: string) => void;
  readonly onEmailChange: (value: string) => void;
  readonly onSelectExisting: (customer: ManualOrderCustomerCandidateDto) => void;
  readonly disabled?: boolean;
}

export function InlineCustomerSection({
  name,
  phone,
  email,
  canViewSensitiveCustomers = true,
  onNameChange,
  onPhoneChange,
  onEmailChange,
  onSelectExisting,
  disabled = false,
}: InlineCustomerSectionProps) {
  const [phoneMatches, setPhoneMatches] = React.useState<readonly ManualOrderCustomerCandidateDto[]>(
    [],
  );
  const [nameMatches, setNameMatches] = React.useState<readonly ManualOrderCustomerCandidateDto[]>(
    [],
  );
  const [checkingPhone, setCheckingPhone] = React.useState(false);
  const [checkingName, setCheckingName] = React.useState(false);

  // Exact phone duplicate lookup (including BLOCKED/INACTIVE/MERGED)
  React.useEffect(() => {
    const trimmed = phone.trim();
    if (!canViewSensitiveCustomers || !isLikelyValidBdPhone(trimmed)) {
      setPhoneMatches([]);
      setCheckingPhone(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setCheckingPhone(true);
      try {
        const params = new URLSearchParams({
          mode: 'duplicate-phone',
          q: trimmed,
          limit: '5',
        });
        const items = await fetchApiData<readonly ManualOrderCustomerCandidateDto[]>(
          `/admin/orders/manual/customers?${params.toString()}`,
          { signal: controller.signal },
        );
        setPhoneMatches(items ?? []);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setPhoneMatches([]);
      } finally {
        if (!controller.signal.aborted) setCheckingPhone(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [phone, canViewSensitiveCustomers]);

  // Substring name match lookup (helps catch existing buyers when operator forgets)
  React.useEffect(() => {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setNameMatches([]);
      setCheckingName(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setCheckingName(true);
      try {
        const params = new URLSearchParams({
          mode: 'duplicate-name',
          q: trimmed,
          limit: '5',
        });
        const items = await fetchApiData<readonly ManualOrderCustomerCandidateDto[]>(
          `/admin/orders/manual/customers?${params.toString()}`,
          { signal: controller.signal },
        );
        setNameMatches(items ?? []);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNameMatches([]);
      } finally {
        if (!controller.signal.aborted) setCheckingName(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [name]);

  const exactPhoneIds = React.useMemo(
    () => new Set(phoneMatches.map((customer) => customer.id)),
    [phoneMatches],
  );
  const filteredNameMatches = React.useMemo(
    () => nameMatches.filter((customer) => !exactPhoneIds.has(customer.id)),
    [nameMatches, exactPhoneIds],
  );

  return (
    <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
      <div className="grid gap-3.5 sm:grid-cols-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="inlineCustomerName" className="text-xs font-medium">
              Customer Name <span className="text-destructive">*</span>
            </Label>
            {checkingName ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                Checking…
              </span>
            ) : null}
          </div>
          <Input
            id="inlineCustomerName"
            name="inlineCustomerName"
            value={name}
            disabled={disabled}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder="e.g. Ashrafee Ahmed"
            autoComplete="off"
            required
            className="h-10 bg-card text-base md:text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="inlineCustomerPhone" className="text-xs font-medium">
              Phone Number <span className="text-destructive">*</span>
            </Label>
            {checkingPhone ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                Checking…
              </span>
            ) : null}
          </div>
          <Input
            id="inlineCustomerPhone"
            name="inlineCustomerPhone"
            type="tel"
            inputMode="tel"
            value={phone}
            disabled={disabled}
            onChange={(event) => onPhoneChange(cleanBdPhoneInput(event.target.value))}
            placeholder="01712345678"
            autoComplete="off"
            required
            className="h-10 bg-card font-mono text-base tabular-nums md:text-sm"
          />
          <p className="text-[11px] text-muted-foreground">Bangla digits accepted (e.g. ০১৭…)</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="inlineCustomerEmail" className="text-xs font-medium">
            Email <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="inlineCustomerEmail"
            name="inlineCustomerEmail"
            type="email"
            value={email}
            disabled={disabled}
            onChange={(event) => onEmailChange(event.target.value)}
            placeholder="buyer@example.com"
            autoComplete="off"
            className="h-10 bg-card text-base md:text-sm"
          />
        </div>
      </div>

      {!canViewSensitiveCustomers ? (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Phone-number duplicate check is unavailable without the{' '}
            <code className="font-mono text-[11px]">customers.sensitive.view</code> permission. Name
            matching still runs automatically.
          </span>
        </div>
      ) : null}

      {/* Exact Phone Match Alert Banner */}
      <AnimatePresence initial={false}>
        {phoneMatches.length > 0 ? (
          <motion.div
            key="phone-matches"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={ADMIN_MOTION.panel}
            className="overflow-hidden"
          >
            <div
              className="space-y-2.5 rounded-xl border border-warning/50 bg-warning/10 p-3.5"
              role="region"
              aria-label="Exact existing customer phone match"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-foreground">
                    Existing customer found with this phone number
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Select this existing profile to keep order history, saved addresses, and account
                    restrictions together.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {phoneMatches.map((customer) => {
                  const isActive = customer.status === 'ACTIVE';
                  const showMatchedPhone =
                    Boolean(customer.matchedPhone) &&
                    customer.matchedPhone !== customer.primaryPhone;
                  return (
                    <div
                      key={customer.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-card p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-warning/15 text-xs font-semibold text-foreground">
                          {getInitials(customer.displayName)}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-foreground">
                              {customer.displayName}
                            </span>
                            <Badge variant="outline" className="h-5 font-mono text-[11px] tabular-nums">
                              {customer.displayReference ?? customer.customerNumber}
                            </Badge>
                            {!isActive ? (
                              <Badge variant="destructive" className="h-5 text-[10px]">
                                {customer.status}
                              </Badge>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 text-xs text-muted-foreground">
                            {customer.primaryPhone ? (
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                <Phone className="size-3" aria-hidden="true" />
                                {customer.primaryPhone}
                              </span>
                            ) : null}
                            {showMatchedPhone ? (
                              <span className="font-mono text-warning tabular-nums">
                                (matched: {customer.matchedPhone})
                              </span>
                            ) : null}
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <ShoppingBag className="size-3" aria-hidden="true" />
                              {customer.orderCount} order{customer.orderCount === 1 ? '' : 's'}
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatBdtAmount(customer.totalSpend)}
                            </span>
                          </div>
                          {customer.activeRestrictions.length > 0 ? (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {customer.activeRestrictions.map((restriction) => (
                                <span
                                  key={restriction}
                                  className="inline-flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive"
                                >
                                  <ShieldAlert className="size-2.5" aria-hidden="true" />
                                  {formatRestrictionLabel(restriction)}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      {isActive ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onSelectExisting(customer)}
                          className="shrink-0 gap-1.5"
                        >
                          Select customer
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </Button>
                      ) : (
                        <span className="text-xs font-medium text-destructive">
                          Cannot order ({customer.status})
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Potential Name Matches Suggestion List */}
      <AnimatePresence initial={false}>
        {filteredNameMatches.length > 0 ? (
          <motion.div
            key="name-matches"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={ADMIN_MOTION.panel}
            className="overflow-hidden"
          >
            <div
              className="space-y-2 rounded-xl border border-info/30 bg-info/5 p-3"
              role="region"
              aria-label="Possible existing customer matches by name"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Sparkles className="size-3.5 text-info" aria-hidden="true" />
                <span>
                  Possible existing match{filteredNameMatches.length === 1 ? '' : 'es'} for &ldquo;
                  {name.trim()}&rdquo;
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {filteredNameMatches.map((customer) => {
                  const isActive = customer.status === 'ACTIVE';
                  return (
                    <button
                      key={customer.id}
                      type="button"
                      disabled={!isActive}
                      onClick={() => onSelectExisting(customer)}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary-subtle/30 disabled:cursor-not-allowed disabled:opacity-70"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {customer.displayName}
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                            {customer.displayReference ?? customer.customerNumber}
                          </span>
                          {!isActive ? (
                            <Badge variant="destructive" className="h-4 px-1 text-[9px]">
                              {customer.status}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                          {customer.primaryPhone ? (
                            <span className="font-mono tabular-nums">{customer.primaryPhone}</span>
                          ) : null}
                          <span className="tabular-nums">{customer.orderCount} orders</span>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-medium text-primary">
                        {isActive ? 'Use' : customer.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {phoneMatches.length === 0 && filteredNameMatches.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Automatically checks for existing customers (including blocked/inactive accounts) as you
          type name or phone number. If no match is found, a new customer profile will be created on
          submit.
        </p>
      ) : null}
    </div>
  );
}
