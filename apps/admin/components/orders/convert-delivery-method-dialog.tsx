'use client';

import { useEffect, useState } from 'react';
import { ArrowLeftRight, ArrowRight, CircleAlert, Loader2, Store, Truck } from 'lucide-react';

import {
  checkoutDeliveryAreas,
  presentMoney,
  type ManualOrderLocationOptionDto,
  type OrderDetailDto,
} from '@maevelle/contracts';
import {
  BangladeshAddressFields,
  type BangladeshAddressValue,
} from '@/components/geography/bangladesh-address-fields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError, fetchApiData } from '@/lib/api';

interface AreaRatesState {
  readonly dhaka?: { readonly amount: string; readonly currency: string } | null;
  readonly nationwide?: { readonly amount: string; readonly currency: string } | null;
}

interface ConvertDeliveryMethodDialogProps {
  readonly order: OrderDetailDto;
  readonly targetMethod: 'CUSTOMER_PICKUP' | 'HOME_DELIVERY';
  readonly onCompleted: () => void;
  readonly onStaleConflict?: (() => void) | undefined;
  readonly trigger?: React.ReactElement;
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
}

function initialAddressFromOrder(order: OrderDetailDto): BangladeshAddressValue {
  const addr = order.address;
  return {
    recipientName: addr?.recipientName ?? order.customer.displayName ?? '',
    phone: addr?.phone ?? order.customer.phone ?? '',
    geographyNodeId: addr?.geographyNodeId ?? checkoutDeliveryAreas.dhaka.id,
    geographyNodeLabel:
      addr?.geographyNodeId === checkoutDeliveryAreas.nationwide.id
        ? 'Outside Dhaka'
        : addr?.geographyNodeId === checkoutDeliveryAreas.dhaka.id
          ? 'Inside Dhaka City'
          : (addr?.area ?? ''),
    addressLine1: addr?.addressLine1 ?? '',
    addressLine2: addr?.addressLine2 ?? '',
    area: addr?.area ?? '',
    city: addr?.city ?? 'Dhaka',
    district: addr?.district ?? '',
    postalCode: addr?.postalCode ?? '',
    countryCode: addr?.countryCode ?? 'BD',
  };
}

export function ConvertDeliveryMethodDialog({
  order,
  targetMethod,
  onCompleted,
  onStaleConflict,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: ConvertDeliveryMethodDialogProps) {
  const toPickup = targetMethod === 'CUSTOMER_PICKUP';
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) controlledOnOpenChange?.(next);
    else setUncontrolledOpen(next);
  };

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locations, setLocations] = useState<readonly ManualOrderLocationOptionDto[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(false);
  const [locationsError, setLocationsError] = useState('');
  const [areaRates, setAreaRates] = useState<AreaRatesState | null>(null);

  // Pickup target state
  const [pickupLocationId, setPickupLocationId] = useState(
    order.pickup?.locationId ?? order.fulfillments?.[0]?.locationId ?? '',
  );
  const [addressOverride, setAddressOverride] = useState(order.pickup?.addressOverride ?? '');
  const [instructions, setInstructions] = useState(order.pickup?.instructions ?? '');
  const [recipientName, setRecipientName] = useState(order.pickup?.recipientName ?? '');
  const [recipientPhone, setRecipientPhone] = useState(order.pickup?.recipientPhone ?? '');
  const hasPaidDeliveryFee =
    toPickup && Number(order.payment.collected) > 0 && Number(order.deliveryAmount) > 0;
  const [paidDeliveryHandling, setPaidDeliveryHandling] = useState<
    'REFUND_DELIVERY_FEE' | 'KEEP_CHARGED'
  >('REFUND_DELIVERY_FEE');

  // Home delivery target state — uses the exact shared BD checkout address structure
  const [addressValue, setAddressValue] = useState<BangladeshAddressValue>(() =>
    initialAddressFromOrder(order),
  );
  const [deliveryAmount, setDeliveryAmount] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setReason('');
    setPickupLocationId(order.pickup?.locationId ?? order.fulfillments?.[0]?.locationId ?? '');
    setAddressOverride(order.pickup?.addressOverride ?? '');
    setInstructions(order.pickup?.instructions ?? '');
    setRecipientName(order.pickup?.recipientName ?? '');
    setRecipientPhone(order.pickup?.recipientPhone ?? '');
    setPaidDeliveryHandling('REFUND_DELIVERY_FEE');
    setAddressValue(initialAddressFromOrder(order));
    setDeliveryAmount('');
  }, [open, order.id, targetMethod]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    if (toPickup) {
      setLocationsLoading(true);
      setLocationsError('');
      fetchApiData<readonly ManualOrderLocationOptionDto[]>('/admin/orders/manual/locations')
        .then((rows) => {
          if (!active) return;
          setLocations(rows ?? []);
          if (!pickupLocationId && rows?.[0]?.id) {
            setPickupLocationId(rows[0].id);
          }
        })
        .catch((caught) => {
          if (!active) return;
          setLocations([]);
          setLocationsError(
            caught instanceof Error ? caught.message : 'Pickup locations could not be loaded.',
          );
        })
        .finally(() => {
          if (active) setLocationsLoading(false);
        });
    } else {
      fetchApiData<{ deliveryRates?: AreaRatesState }>('/admin/orders/manual/bootstrap')
        .then((data) => {
          if (!active) return;
          setAreaRates(data?.deliveryRates ?? null);
        })
        .catch(() => {
          if (active) setAreaRates(null);
        });
    }
    return () => {
      active = false;
    };
  }, [open, toPickup]);

  const initialAddr = initialAddressFromOrder(order);
  const isDirty = toPickup
    ? Boolean(
        reason.trim() ||
          addressOverride !== (order.pickup?.addressOverride ?? '') ||
          instructions !== (order.pickup?.instructions ?? '') ||
          recipientName !== (order.pickup?.recipientName ?? '') ||
          recipientPhone !== (order.pickup?.recipientPhone ?? ''),
      )
    : Boolean(
        reason.trim() ||
          deliveryAmount.trim() ||
          addressValue.addressLine1 !== initialAddr.addressLine1 ||
          addressValue.addressLine2 !== initialAddr.addressLine2 ||
          addressValue.geographyNodeId !== initialAddr.geographyNodeId,
      );

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard conversion details?',
    description: 'You have entered delivery method changes. Are you sure you want to close?',
  });

  const selectedLocation = locations.find((loc) => loc.id === pickupLocationId);
  const currentChargeText = presentMoney(order.deliveryAmount, { currency: order.currency }).text;
  const displayRef = order.displayReference ?? order.orderNumber;
  const formId = `convert-delivery-method-form-${order.id}`;

  const matchedAreaRate =
    addressValue.geographyNodeId === checkoutDeliveryAreas.dhaka.id
      ? areaRates?.dhaka
      : addressValue.geographyNodeId === checkoutDeliveryAreas.nationwide.id
        ? areaRates?.nationwide
        : null;

  const targetChargeLabel = toPickup
    ? hasPaidDeliveryFee && paidDeliveryHandling === 'KEEP_CHARGED'
      ? currentChargeText
      : '৳0'
    : deliveryAmount.trim()
      ? presentMoney(deliveryAmount.trim(), { currency: order.currency }).text
      : matchedAreaRate
        ? presentMoney(matchedAreaRate.amount, { currency: matchedAreaRate.currency }).text
        : 'Auto';

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !reason.trim()) return;
    setBusy(true);
    setError('');
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/convert-delivery-method`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          expectedVersion: order.version,
          targetMethod,
          reason: reason.trim(),
          ...(toPickup
            ? {
                ...(pickupLocationId ? { pickupLocationId } : {}),
                pickupDetails: {
                  addressOverride: addressOverride.trim() || null,
                  instructions: instructions.trim() || null,
                  recipientName: recipientName.trim() || null,
                  recipientPhone: recipientPhone.trim() || null,
                },
                ...(hasPaidDeliveryFee ? { paidDeliveryHandling } : {}),
              }
            : {
                deliveryAddress: {
                  recipientName: addressValue.recipientName.trim(),
                  phone: addressValue.phone.trim(),
                  addressLine1: addressValue.addressLine1.trim(),
                  ...(addressValue.addressLine2.trim()
                    ? { addressLine2: addressValue.addressLine2.trim() }
                    : {}),
                  ...(addressValue.geographyNodeId
                    ? { geographyNodeId: addressValue.geographyNodeId }
                    : {}),
                  ...(addressValue.area.trim() ? { area: addressValue.area.trim() } : {}),
                  ...(addressValue.city.trim() ? { city: addressValue.city.trim() } : {}),
                  ...(addressValue.district.trim()
                    ? { district: addressValue.district.trim() }
                    : {}),
                  ...(addressValue.postalCode.trim()
                    ? { postalCode: addressValue.postalCode.trim() }
                    : {}),
                  countryCode: addressValue.countryCode || 'BD',
                },
                ...(deliveryAmount.trim() ? { deliveryAmount: deliveryAmount.trim() } : {}),
              }),
        }),
      });
      toast.add({
        title: toPickup ? 'Switched to Customer Pickup' : 'Switched to Home Delivery',
        type: 'success',
      });
      setOpen(false);
      onCompleted();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setError(
        caught instanceof Error ? caught.message : 'Could not convert the delivery method.',
      );
    } finally {
      setBusy(false);
    }
  }

  const submitDisabled =
    busy ||
    !reason.trim() ||
    (toPickup && !pickupLocationId) ||
    (!toPickup &&
      (!addressValue.recipientName.trim() ||
        !addressValue.phone.trim() ||
        !addressValue.addressLine1.trim() ||
        !addressValue.geographyNodeId));

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      {!isControlled ? (
        <SheetTrigger
          render={
            trigger ?? (
              <Button variant="outline" size="sm">
                <ArrowLeftRight className="mr-1.5 size-3.5" aria-hidden="true" />
                {toPickup ? 'Convert to Pickup' : 'Convert to Home Delivery'}
              </Button>
            )
          }
        />
      ) : null}

      <SheetContent className="sm:max-w-lg">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            {toPickup ? (
              <Store className="size-4 text-primary" aria-hidden="true" />
            ) : (
              <Truck className="size-4 text-primary" aria-hidden="true" />
            )}
            {toPickup ? 'Convert to Customer Pickup' : 'Convert to Home Delivery'}
          </SheetTitle>
          <SheetDescription>
            Order <span className="font-mono">{displayRef}</span>
          </SheetDescription>
        </SheetHeader>

        {/* Visual transition summary strip */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/25 px-5 py-2.5 text-xs">
          <div className="min-w-0">
            <span className="text-muted-foreground">From</span>
            <p className="font-medium text-foreground">
              {toPickup ? 'Home Delivery' : 'Customer Pickup'}{' '}
              <span className="font-mono tabular-nums text-muted-foreground">
                ({currentChargeText})
              </span>
            </p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 text-right">
            <span className="text-muted-foreground">To</span>
            <p className="font-semibold text-foreground">
              {toPickup ? 'Customer Pickup' : 'Home Delivery'}{' '}
              <span className="font-mono tabular-nums text-primary">({targetChargeLabel})</span>
            </p>
          </div>
        </div>

        <SheetBody className="px-5 py-4">
          <form id={formId} onSubmit={handleSubmit} className="space-y-4">
            {toPickup ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="convert-pickup-location">Pickup Warehouse *</Label>
                  <NativeSelect
                    id="convert-pickup-location"
                    value={pickupLocationId}
                    disabled={locationsLoading || busy}
                    onChange={(e) => setPickupLocationId(e.target.value)}
                    required
                  >
                    <option value="">
                      {locationsLoading ? 'Loading pickup locations…' : 'Select pickup location…'}
                    </option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.code})
                      </option>
                    ))}
                  </NativeSelect>
                  {locationsError ? (
                    <p className="text-xs text-destructive">{locationsError}</p>
                  ) : selectedLocation?.addressSummary ? (
                    <p className="text-xs text-muted-foreground">
                      Default address: {selectedLocation.addressSummary}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="convert-pickup-address-override">
                    Custom Pickup Address (Optional)
                  </Label>
                  <Textarea
                    id="convert-pickup-address-override"
                    value={addressOverride}
                    onChange={(e) => setAddressOverride(e.target.value.slice(0, 500))}
                    rows={2}
                    placeholder="Leave blank to use the warehouse address"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="convert-pickup-name">Pickup Person</Label>
                    <Input
                      id="convert-pickup-name"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value.slice(0, 160))}
                      placeholder="Defaults to customer"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="convert-pickup-phone">Pickup Phone</Label>
                    <Input
                      id="convert-pickup-phone"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value.slice(0, 40))}
                      inputMode="tel"
                      placeholder="01XXXXXXXXX"
                      className="font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="convert-pickup-instructions">Pickup Instructions (Optional)</Label>
                  <Textarea
                    id="convert-pickup-instructions"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value.slice(0, 500))}
                    rows={2}
                    placeholder="e.g. Open 11 AM–8 PM, ask at pickup counter"
                  />
                </div>

                {hasPaidDeliveryFee ? (
                  <div className="space-y-2.5 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs">
                    <p className="font-semibold text-foreground">
                      Delivery fee already paid ({currentChargeText})
                    </p>
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="radio"
                        name="paidDeliveryHandling"
                        checked={paidDeliveryHandling === 'REFUND_DELIVERY_FEE'}
                        onChange={() => setPaidDeliveryHandling('REFUND_DELIVERY_FEE')}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span>
                        <strong className="text-foreground">Refund delivery fee</strong> — sets
                        delivery charge to ৳0 and creates a linked refund request in Payments.
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="radio"
                        name="paidDeliveryHandling"
                        checked={paidDeliveryHandling === 'KEEP_CHARGED'}
                        onChange={() => setPaidDeliveryHandling('KEEP_CHARGED')}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span>
                        <strong className="text-foreground">Keep already-paid amount</strong> —
                        preserves original total without creating a refund obligation.
                      </span>
                    </label>
                  </div>
                ) : (
                  <div className="rounded-xl border border-border bg-muted/35 p-3 text-xs text-muted-foreground">
                    Delivery charge will be set to <strong className="text-foreground">৳0</strong>{' '}
                    and the open payment intent will be updated automatically.
                  </div>
                )}
              </>
            ) : (
              <>
                <BangladeshAddressFields
                  idPrefix="convert-hd"
                  value={addressValue}
                  onChange={(changes) => setAddressValue((prev) => ({ ...prev, ...changes }))}
                  areaRates={areaRates}
                  disabled={busy}
                />

                <div className="space-y-1.5 border-t border-border pt-3">
                  <Label htmlFor="convert-hd-charge">Delivery Charge Override (Optional)</Label>
                  <Input
                    id="convert-hd-charge"
                    value={deliveryAmount}
                    onChange={(e) => setDeliveryAmount(e.target.value)}
                    inputMode="decimal"
                    className="font-mono tabular-nums"
                    placeholder={
                      matchedAreaRate
                        ? `Auto: ৳${Number(matchedAreaRate.amount)} (leave blank to use rule)`
                        : 'Auto-calculated from pricing rule if blank'
                    }
                  />
                </div>
              </>
            )}

            <div className="space-y-1.5 border-t border-border pt-3">
              <Label htmlFor="convert-reason">Reason for Change *</Label>
              <Textarea
                id="convert-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value.slice(0, 1000))}
                rows={2}
                required
                placeholder={
                  toPickup
                    ? 'e.g. Customer asked to collect directly from pickup counter.'
                    : 'e.g. Customer requested home delivery instead of pickup.'
                }
              />
            </div>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}
          </form>
        </SheetBody>

        <SheetFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => lifecycle.handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={submitDisabled}>
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            {toPickup ? 'Convert to Pickup' : 'Convert to Home Delivery'}
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
