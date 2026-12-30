'use client';

import { useEffect, useState } from 'react';
import { ArrowLeftRight, CircleAlert, Loader2 } from 'lucide-react';

import {
  presentMoney,
  type ManualOrderLocationOptionDto,
  type OrderDetailDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';

interface ConvertDeliveryMethodDialogProps {
  readonly order: OrderDetailDto;
  readonly targetMethod: 'CUSTOMER_PICKUP' | 'HOME_DELIVERY';
  readonly onCompleted: () => void;
  readonly trigger?: React.ReactElement;
}

export function ConvertDeliveryMethodDialog({
  order,
  targetMethod,
  onCompleted,
  trigger,
}: ConvertDeliveryMethodDialogProps) {
  const toPickup = targetMethod === 'CUSTOMER_PICKUP';
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locations, setLocations] = useState<readonly ManualOrderLocationOptionDto[]>([]);
  const [pickupLocationId, setPickupLocationId] = useState(
    order.pickup?.locationId ?? order.fulfillments?.[0]?.locationId ?? '',
  );
  const [addressOverride, setAddressOverride] = useState(order.pickup?.addressOverride ?? '');
  const [instructions, setInstructions] = useState(order.pickup?.instructions ?? '');
  const [recipientName, setRecipientName] = useState(order.pickup?.recipientName ?? '');
  const [recipientPhone, setRecipientPhone] = useState(order.pickup?.recipientPhone ?? '');
  const [reason, setReason] = useState('');
  const hasPaidDeliveryFee =
    toPickup && Number(order.payment.collected) > 0 && Number(order.deliveryAmount) > 0;
  const [paidDeliveryHandling, setPaidDeliveryHandling] = useState<
    'REFUND_DELIVERY_FEE' | 'KEEP_CHARGED'
  >('REFUND_DELIVERY_FEE');

  // Home delivery fields when converting back
  const [deliveryRecipientName, setDeliveryRecipientName] = useState(
    order.address?.recipientName ?? order.customer.displayName ?? '',
  );
  const [deliveryPhone, setDeliveryPhone] = useState(
    order.address?.phone ?? order.customer.phone ?? '',
  );
  const [addressLine1, setAddressLine1] = useState(order.address?.addressLine1 ?? '');
  const [addressLine2, setAddressLine2] = useState(order.address?.addressLine2 ?? '');
  const [area, setArea] = useState(order.address?.area ?? '');
  const [city, setCity] = useState(order.address?.city ?? '');
  const [district, setDistrict] = useState(order.address?.district ?? '');
  const [deliveryAmount, setDeliveryAmount] = useState('');

  useEffect(() => {
    if (!open || !toPickup) return;
    let active = true;
    void fetchApiData<readonly ManualOrderLocationOptionDto[]>('/admin/orders/manual/locations')
      .then((rows) => {
        if (!active) return;
        const pickupLocations = (rows ?? []).filter((loc) => loc.supportsPickup !== false);
        setLocations(pickupLocations);
        if (!pickupLocationId && pickupLocations[0]) {
          setPickupLocationId(pickupLocations[0].id);
        }
      })
      .catch(() => {
        if (active) setLocations([]);
      });
    return () => {
      active = false;
    };
  }, [open, toPickup, pickupLocationId]);

  const selectedLocation = locations.find((loc) => loc.id === pickupLocationId);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fetchApiData(`/admin/orders/${order.id}/convert-delivery-method`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          expectedVersion: order.version,
          targetMethod,
          reason: reason.trim(),
          ...(toPickup
            ? {
                pickupLocationId,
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
                  recipientName: deliveryRecipientName.trim(),
                  phone: deliveryPhone.trim(),
                  addressLine1: addressLine1.trim(),
                  ...(addressLine2.trim() ? { addressLine2: addressLine2.trim() } : {}),
                  ...(area.trim() ? { area: area.trim() } : {}),
                  ...(city.trim() ? { city: city.trim() } : {}),
                  ...(district.trim() ? { district: district.trim() } : {}),
                  countryCode: 'BD',
                },
                ...(deliveryAmount.trim() ? { deliveryAmount: deliveryAmount.trim() } : {}),
              }),
        }),
      });
      setOpen(false);
      onCompleted();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not convert the delivery method.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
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
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>
            {toPickup ? 'Convert to Customer Pickup' : 'Convert to Home Delivery'}
          </SheetTitle>
          <SheetDescription>
            Order {order.displayReference ?? order.orderNumber} · Current delivery charge:{' '}
            <span className="font-mono tabular-nums">
              {presentMoney(order.deliveryAmount, { currency: order.currency }).text}
            </span>
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4 px-4 py-4">
          {toPickup ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="convert-pickup-location">Pickup Location</Label>
                <NativeSelect
                  id="convert-pickup-location"
                  value={pickupLocationId}
                  onChange={(e) => setPickupLocationId(e.target.value)}
                  required
                >
                  <option value="">Select pickup location…</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.code})
                    </option>
                  ))}
                </NativeSelect>
                {selectedLocation?.addressSummary && (
                  <p className="text-xs text-muted-foreground">
                    Default address: {selectedLocation.addressSummary}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="convert-pickup-address-override">
                  Custom Pickup Address (Optional)
                </Label>
                <Input
                  id="convert-pickup-address-override"
                  value={addressOverride}
                  onChange={(e) => setAddressOverride(e.target.value)}
                  placeholder="Leave blank to use the warehouse address"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="convert-pickup-name">Pickup Person (Optional)</Label>
                  <Input
                    id="convert-pickup-name"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Defaults to customer"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="convert-pickup-phone">Pickup Phone (Optional)</Label>
                  <Input
                    id="convert-pickup-phone"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    inputMode="tel"
                    placeholder="01XXXXXXXXX"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="convert-pickup-instructions">Pickup Instructions (Optional)</Label>
                <Textarea
                  id="convert-pickup-instructions"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  rows={2}
                  placeholder="Any timing or counter instruction"
                />
              </div>

              {hasPaidDeliveryFee ? (
                <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
                  <p className="font-semibold text-foreground">
                    Delivery fee already paid (
                    {presentMoney(order.deliveryAmount, { currency: order.currency }).text})
                  </p>
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="radio"
                      name="paidDeliveryHandling"
                      checked={paidDeliveryHandling === 'REFUND_DELIVERY_FEE'}
                      onChange={() => setPaidDeliveryHandling('REFUND_DELIVERY_FEE')}
                      className="mt-0.5 accent-primary"
                    />
                    <span>
                      <strong>Refund delivery fee</strong> — sets delivery charge to ৳0 and creates
                      a linked refund request in Payments.
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="radio"
                      name="paidDeliveryHandling"
                      checked={paidDeliveryHandling === 'KEEP_CHARGED'}
                      onChange={() => setPaidDeliveryHandling('KEEP_CHARGED')}
                      className="mt-0.5 accent-primary"
                    />
                    <span>
                      <strong>Keep already-paid amount</strong> — preserves original total without
                      creating a refund obligation.
                    </span>
                  </label>
                </div>
              ) : (
                <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                  Delivery charge will be set to <strong className="text-foreground">৳0</strong> and
                  the open payment intent will be revised automatically.
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="convert-hd-name">Recipient Name</Label>
                  <Input
                    id="convert-hd-name"
                    value={deliveryRecipientName}
                    onChange={(e) => setDeliveryRecipientName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="convert-hd-phone">Phone</Label>
                  <Input
                    id="convert-hd-phone"
                    value={deliveryPhone}
                    onChange={(e) => setDeliveryPhone(e.target.value)}
                    inputMode="tel"
                    required
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="convert-hd-line1">Address Line 1</Label>
                <Input
                  id="convert-hd-line1"
                  value={addressLine1}
                  onChange={(e) => setAddressLine1(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="convert-hd-line2">Address Line 2 (Optional)</Label>
                <Input
                  id="convert-hd-line2"
                  value={addressLine2}
                  onChange={(e) => setAddressLine2(e.target.value)}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="convert-hd-area">Area</Label>
                  <Input
                    id="convert-hd-area"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="convert-hd-city">City</Label>
                  <Input
                    id="convert-hd-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="convert-hd-district">District</Label>
                  <Input
                    id="convert-hd-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="convert-hd-charge">Delivery Charge Override (Optional)</Label>
                <Input
                  id="convert-hd-charge"
                  value={deliveryAmount}
                  onChange={(e) => setDeliveryAmount(e.target.value)}
                  inputMode="decimal"
                  className="font-mono tabular-nums"
                  placeholder="Auto from pricing rule if blank"
                />
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="convert-reason">Reason</Label>
            <Textarea
              id="convert-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              required
              placeholder={
                toPickup
                  ? 'e.g. Customer asked to collect directly from Mirpur location.'
                  : 'e.g. Customer requested home delivery instead of pickup.'
              }
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <SheetFooter>
            <Button type="submit" disabled={busy || !reason.trim() || (toPickup && !pickupLocationId)}>
              {busy && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              {toPickup ? 'Convert to Pickup' : 'Convert to Home Delivery'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
