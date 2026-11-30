'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Info,
  Loader2,
  Package,
  Route,
  Settings,
  Truck,
  User,
} from 'lucide-react';
import type { CourierAccountDto, CourierQuoteDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fetchApiData } from '@/lib/api';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { cn } from '@/lib/utils';
import { formatWholeTaka } from '@/lib/format/numbers';

import { CourierQuoteCard } from './courier-quote-card';

const COMMON_MANUAL_CARRIERS = [
  'In-House Fleet',
  'Steadfast Courier',
  'RedX Delivery',
  'Sundarban Courier',
  'SA Paribahan',
  'Paperfly',
  'eCourier',
];

const WEIGHT_PRESETS = ['0.5', '1.0', '2.0', '3.0', '5.0'];

interface CourierBookingDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly deliveryId: string;
  readonly version: number;
  readonly deliveryNumber: string;
  readonly recipient: {
    readonly name: string;
    readonly phone: string;
    readonly address: string;
  };
  readonly cod: {
    readonly required: boolean;
    readonly expectedAmount: string;
    readonly currency: string;
  };
  readonly courierAccounts: readonly CourierAccountDto[];
  readonly customerShippingCharge?: string | null;
  readonly defaultCarrierMode?: 'automated' | 'manual';
  readonly onSuccess: () => Promise<void> | void;
}

export function CourierBookingDialog({
  open,
  onOpenChange,
  deliveryId,
  version,
  deliveryNumber,
  recipient,
  cod,
  courierAccounts,
  customerShippingCharge,
  defaultCarrierMode,
  onSuccess,
}: CourierBookingDialogProps) {
  // Mode: automated courier integration or manual/in-house carrier
  const hasIntegratedAccounts = courierAccounts.length > 0;
  const initialMode = defaultCarrierMode ?? (hasIntegratedAccounts ? 'automated' : 'manual');
  const [mode, setMode] = useState<'automated' | 'manual'>(initialMode);

  // Automated Booking State
  const [selectedAccountId, setSelectedAccountId] = useState<string>(courierAccounts[0]?.id ?? '');
  const [weightKg, setWeightKg] = useState('0.5');
  const [quote, setQuote] = useState<CourierQuoteDto | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  // Manual Booking State
  const [manualCarrierName, setManualCarrierName] = useState('');
  const [manualTrackingRef, setManualTrackingRef] = useState('');

  // General Form States
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Selected account details
  const selectedAccount = courierAccounts.find((a) => a.id === selectedAccountId);
  const isPathao = selectedAccount?.providerCode === 'PATHAO';

  useEffect(() => {
    if (open) {
      setError('');
      setQuote(null);
      setMode(defaultCarrierMode ?? (hasIntegratedAccounts ? 'automated' : 'manual'));
      if (courierAccounts[0]) setSelectedAccountId(courierAccounts[0].id);
      setManualCarrierName('');
      setManualTrackingRef('');
    }
  }, [open, courierAccounts, hasIntegratedAccounts, defaultCarrierMode]);

  // Request live quote (Pathao / supported providers)
  const handleGetQuote = async () => {
    if (!selectedAccountId || !weightKg) return;
    setQuoteLoading(true);
    setError('');
    try {
      const res = await fetchApiData<CourierQuoteDto>(`/admin/deliveries/${deliveryId}/quotes`, {
        method: 'POST',
        body: JSON.stringify({
          integrationAccountId: selectedAccountId,
          packageWeightKg: weightKg,
        }),
      });
      setQuote(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to calculate live courier quote.');
    } finally {
      setQuoteLoading(false);
    }
  };

  // Submit automated courier booking
  const handleAutomatedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccountId || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await fetchApiData(`/admin/deliveries/${deliveryId}/courier-bookings`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version,
          integrationAccountId: selectedAccountId,
          packageWeightKg: weightKg,
        }),
      });
      onOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Courier booking request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit manual courier consignment
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCarrierName.trim() || !manualTrackingRef.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await fetchApiData(`/admin/deliveries/${deliveryId}/manual-booking`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version,
          carrierName: manualCarrierName.trim(),
          trackingReference: manualTrackingRef.trim(),
        }),
      });
      onOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Manual courier booking could not be recorded.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isDirty =
    mode === 'automated'
      ? selectedAccountId !== (courierAccounts[0]?.id ?? '') || weightKg !== '0.5' || quote !== null
      : Boolean(manualCarrierName.trim()) || Boolean(manualTrackingRef.trim());

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: submitting || quoteLoading,
    title: 'Discard courier booking?',
  });

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-lg flex flex-col h-full">
          {/* Header */}
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle className="flex items-center gap-2 text-base font-semibold">
              <Truck className="size-5 text-primary" /> Book Courier Consignment
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground mt-0.5">
              Dispatch <strong className="text-foreground font-mono">{deliveryNumber}</strong> via
              integrated courier API or record an offline delivery fleet.
            </SheetDescription>
          </SheetHeader>

          {/* Recipient & COD Summary Banner (Shared across modes) */}
          <div className="shrink-0 bg-muted/20 border-b border-border px-5 py-3 text-xs space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <span className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wider flex items-center gap-1">
                  <User className="size-3 text-primary" /> Recipient
                </span>
                <p className="font-medium text-foreground truncate">{recipient.name}</p>
                <p className="font-mono text-[11px] text-muted-foreground">{recipient.phone}</p>
              </div>

              <div className="text-right space-y-0.5 shrink-0">
                <span className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wider block">
                  COD Expected
                </span>
                <p className="font-mono font-bold text-foreground text-sm tabular-nums">
                  {cod.required ? formatWholeTaka(cod.expectedAmount) : 'PREPAID (৳0)'}
                </p>
                {cod.required ? (
                  <span className="text-[10px] text-warning font-medium">
                    To collect from buyer
                  </span>
                ) : (
                  <span className="text-[10px] text-success font-medium">Paid in advance</span>
                )}
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2 border-t border-border/50 pt-1.5">
              Address: <span className="text-foreground">{recipient.address}</span>
            </p>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="shrink-0 px-5 pt-3">
            <Tabs
              value={mode}
              onValueChange={(val) => {
                setMode(val as 'automated' | 'manual');
                setError('');
              }}
            >
              <TabsList className="grid grid-cols-2 h-9 w-full">
                <TabsTrigger value="automated" className="text-xs gap-1.5">
                  <Truck className="size-3.5" /> Integrated Courier
                </TabsTrigger>
                <TabsTrigger value="manual" className="text-xs gap-1.5">
                  <Route className="size-3.5" /> Manual Fleet / Offline
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {/* Scrollable Form Body */}
          <div className="flex-1 overflow-y-auto px-5 py-3 space-y-4 min-h-0 text-xs">
            {error ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <p>{error}</p>
              </div>
            ) : null}

            {mode === 'automated' ? (
              /* Automated Courier Integration Form */
              <form
                id="automated-booking-form"
                onSubmit={handleAutomatedSubmit}
                className="space-y-4"
              >
                {/* Account Selection */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="accountSelect" className="text-xs font-medium">
                      Select Courier Account
                    </Label>
                    <Link
                      href="/delivery/couriers"
                      className="text-[11px] text-primary hover:underline flex items-center gap-1"
                    >
                      <Settings className="size-3" /> Manage Accounts
                    </Link>
                  </div>

                  {!hasIntegratedAccounts ? (
                    <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning space-y-2">
                      <p className="font-semibold flex items-center gap-1.5">
                        <Info className="size-4" /> No Active Courier Accounts Connected
                      </p>
                      <p className="text-[11px] text-warning/90">
                        To enable automated one-click booking with Pathao or Steadfast, configure
                        your API credentials under Delivery → Couriers.
                      </p>
                      <div className="flex gap-2 pt-1">
                        <Button
                          render={<Link href="/delivery/couriers" />}
                          size="xs"
                          variant="outline"
                          className="gap-1 border-warning/40 text-warning hover:bg-warning/20"
                        >
                          <Settings className="size-3" /> Connect Courier Account
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => setMode('manual')}
                          className="text-foreground"
                        >
                          Switch to Manual Booking
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <NativeSelect
                      id="accountSelect"
                      value={selectedAccountId}
                      onChange={(e) => {
                        setSelectedAccountId(e.target.value);
                        setQuote(null);
                      }}
                      className="h-9 text-xs bg-card"
                    >
                      {courierAccounts.map((acc) => (
                        <NativeSelectOption key={acc.id} value={acc.id}>
                          {acc.name} —{' '}
                          {acc.providerCode === 'PATHAO'
                            ? 'Pathao Courier'
                            : acc.providerCode === 'STEADFAST'
                              ? 'Steadfast Courier'
                              : acc.providerCode}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  )}
                </div>

                {hasIntegratedAccounts ? (
                  <>
                    {/* Weight & Parcel Config */}
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="weightInput"
                        className="text-xs font-medium flex items-center justify-between"
                      >
                        <span>Package Weight (kg)</span>
                        <span className="text-[11px] text-muted-foreground">
                          Used for carrier quote & billing
                        </span>
                      </Label>
                      <div className="flex gap-2 items-center">
                        <Input
                          id="weightInput"
                          type="number"
                          step="0.1"
                          min="0.1"
                          max="50"
                          value={weightKg}
                          onChange={(e) => {
                            setWeightKg(e.target.value);
                            setQuote(null);
                          }}
                          className="h-9 text-xs font-mono w-28 bg-card"
                        />
                        <div className="flex flex-wrap gap-1">
                          {WEIGHT_PRESETS.map((w) => (
                            <button
                              key={w}
                              type="button"
                              onClick={() => {
                                setWeightKg(w);
                                setQuote(null);
                              }}
                              className={cn(
                                'text-[11px] px-2 py-1 rounded border transition-colors font-mono',
                                weightKg === w
                                  ? 'border-primary bg-primary/10 text-primary font-medium'
                                  : 'border-border bg-card text-muted-foreground hover:bg-muted',
                              )}
                            >
                              {w} kg
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Live Quote Calculation (For Pathao or quote-capable couriers) */}
                    {isPathao || selectedAccount?.capabilities?.quotes ? (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Carrier Rate Estimation
                          </span>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={handleGetQuote}
                            disabled={quoteLoading}
                            className="gap-1.5 h-7 text-xs"
                          >
                            {quoteLoading ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <Calculator className="size-3" />
                            )}
                            Calculate Quote
                          </Button>
                        </div>

                        {quote ? (
                          <CourierQuoteCard
                            quote={quote}
                            customerShippingCharge={customerShippingCharge}
                            providerName={selectedAccount?.name ?? 'Carrier'}
                          />
                        ) : null}
                      </div>
                    ) : null}

                    {/* Carrier-specific info note */}
                    <div className="rounded-lg border bg-muted/30 p-3 space-y-1 text-[11px] text-muted-foreground">
                      <p className="font-semibold text-foreground flex items-center gap-1.5">
                        <CheckCircle2 className="size-3.5 text-success" /> Instant Consignment &
                        Tracking
                      </p>
                      <p>
                        Confirming booking will register the shipment with{' '}
                        <strong>{selectedAccount?.name}</strong>. A consignment tracking code will
                        be generated and returned immediately.
                      </p>
                    </div>
                  </>
                ) : null}
              </form>
            ) : (
              /* Manual Carrier / Offline Form */
              <form id="manual-booking-form" onSubmit={handleManualSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="carrierNameInput" className="text-xs font-medium">
                    Carrier or Rider Name
                  </Label>
                  <Input
                    id="carrierNameInput"
                    placeholder="e.g. In-House Rider (Rahim), Steadfast, RedX…"
                    value={manualCarrierName}
                    onChange={(e) => setManualCarrierName(e.target.value)}
                    required
                    className="h-9 text-xs bg-card"
                  />
                  <div className="flex flex-wrap gap-1 pt-1">
                    {COMMON_MANUAL_CARRIERS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setManualCarrierName(c)}
                        className={cn(
                          'text-[10px] px-2 py-0.5 rounded border transition-colors',
                          manualCarrierName === c
                            ? 'border-primary bg-primary/10 text-primary font-medium'
                            : 'border-border bg-card text-muted-foreground hover:bg-muted',
                        )}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="trackingInput"
                    className="text-xs font-medium flex items-center justify-between"
                  >
                    <span>Consignment / Tracking Reference</span>
                    <span className="text-[10px] text-muted-foreground">Required for tracking</span>
                  </Label>
                  <Input
                    id="trackingInput"
                    placeholder="e.g. SF-9840291, REDX-84920, RIDER-01…"
                    value={manualTrackingRef}
                    onChange={(e) => setManualTrackingRef(e.target.value)}
                    required
                    className="h-9 text-xs font-mono bg-card"
                  />
                </div>

                <div className="rounded-lg border bg-muted/20 p-3 space-y-1 text-[11px] text-muted-foreground">
                  <p className="font-semibold text-foreground flex items-center gap-1.5">
                    <Info className="size-3.5 text-primary" /> Offline Consignment Tracking
                  </p>
                  <p>
                    Manual carrier consignments transition to <strong>Booked</strong> status.
                    Milestones and delivery attempts can be recorded manually in the consignment
                    panel.
                  </p>
                </div>
              </form>
            )}
          </div>

          {/* Footer Actions */}
          <SheetFooter className="shrink-0 border-t border-border p-4 bg-muted/20 flex flex-row items-center justify-between gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>

            {mode === 'automated' ? (
              <Button
                type="submit"
                form="automated-booking-form"
                variant="default"
                size="sm"
                disabled={!hasIntegratedAccounts || submitting}
                className="gap-1.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" /> Requesting Booking…
                  </>
                ) : (
                  <>
                    <Truck className="size-3.5" /> Book with Carrier
                  </>
                )}
              </Button>
            ) : (
              <Button
                type="submit"
                form="manual-booking-form"
                variant="default"
                size="sm"
                disabled={!manualCarrierName.trim() || !manualTrackingRef.trim() || submitting}
                className="gap-1.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" /> Recording…
                  </>
                ) : (
                  <>
                    <Package className="size-3.5" /> Record Consignment
                  </>
                )}
              </Button>
            )}
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {discardConfirmDialog}
    </>
  );
}
