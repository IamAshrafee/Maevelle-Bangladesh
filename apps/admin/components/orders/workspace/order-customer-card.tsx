'use client';

import Link from 'next/link';
import {
  ArrowLeftRight,
  Copy,
  ExternalLink,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldAlert,
  Store,
  User,
} from 'lucide-react';

import type { OrderDetailDto, OrderWorkspaceDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';

import { CorrectCustomerContactDialog } from '../correct-customer-contact-dialog';
import { CorrectDeliveryAddressDialog } from '../correct-delivery-address-dialog';

import {
  buildTelHref,
  buildWhatsAppHref,
  formatAddressLines,
  formatOrderMoney,
  orderDisplayRef,
} from './order-formatters';
import { InfoHint } from './info-hint';

interface OrderCustomerCardProps {
  readonly order: OrderWorkspaceDto;
  readonly legacyOrder: OrderDetailDto;
  readonly onUpdated: () => void;
  readonly onStaleConflict?: (() => void) | undefined;
  readonly onOpenPickupEdit: () => void;
  readonly onOpenConvertMethod: () => void;
}

export function OrderCustomerCard({
  order,
  legacyOrder,
  onUpdated,
  onStaleConflict,
  onOpenPickupEdit,
  onOpenConvertMethod,
}: OrderCustomerCardProps) {
  const { customer, permissions, capabilities } = order;
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';
  const ref = orderDisplayRef(order);

  const telHref = buildTelHref(customer.phone, customer.piiMasked);
  const waHref = buildWhatsAppHref(
    customer.phone,
    customer.piiMasked,
    `Hello ${customer.displayName}, regarding your Maevelle order ${ref}:`,
  );

  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.add({ title: `${label} copied`, type: 'success' });
    } catch {
      toast.add({ title: 'Clipboard unavailable', type: 'error' });
    }
  }

  return (
    <section
      id="section-customer"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="customer-heading"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
        <div className="flex items-center gap-2">
          <User className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="customer-heading" className="text-sm font-semibold text-foreground">
            Customer & {isPickup ? 'Pickup' : 'Address'}
          </h2>
        </div>

        {permissions.canManageOrders &&
        capabilities.canEditCustomerContact &&
        !customer.piiMasked ? (
          <CorrectCustomerContactDialog order={legacyOrder} onCompleted={onUpdated} />
        ) : null}
      </div>

      <div className="space-y-4 p-5">
        {/* Identity & Badges */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              {customer.customerId && permissions.canViewCustomers ? (
                <Link
                  href={`/customers/${customer.customerId}`}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-foreground hover:text-primary hover:underline"
                >
                  {customer.displayName}
                  <ExternalLink className="size-3 shrink-0 opacity-60" aria-hidden="true" />
                </Link>
              ) : (
                <p className="text-sm font-semibold text-foreground">{customer.displayName}</p>
              )}
              {customer.displayReference ? (
                <p className="font-mono text-[11px] text-muted-foreground">
                  {customer.displayReference}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1">
              {customer.totalOrders > 1 ? (
                <Badge variant="outline" className="border-primary/40 bg-primary-subtle text-primary text-[10px]">
                  Repeat
                </Badge>
              ) : (
                <Badge variant="secondary" className="text-[10px]">
                  New
                </Badge>
              )}
              {customer.segments.slice(0, 2).map((seg) => (
                <Badge key={seg.id} variant="outline" className="text-[10px]">
                  {seg.name}
                </Badge>
              ))}
            </div>
          </div>

          {customer.activeRestrictions.length > 0 ? (
            <div className="flex items-start gap-1.5 rounded-lg border border-warning/35 bg-warning/10 px-2.5 py-2 text-[11px]">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
              <span className="text-foreground">
                {customer.activeRestrictions[0]!.restrictionType.replaceAll('_', ' ')}:{' '}
                {customer.activeRestrictions[0]!.reason}
              </span>
            </div>
          ) : null}

          {/* Contact rows + quick actions */}
          <div className="space-y-1.5 pt-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-mono tabular-nums text-foreground">
                <Phone className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{customer.phone}</span>
              </span>
              {!customer.piiMasked ? (
                <div className="flex items-center gap-1 shrink-0">
                  {telHref ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Call customer"
                      nativeButton={false}
                      render={<a href={telHref} />}
                    >
                      <Phone className="size-3.5" />
                    </Button>
                  ) : null}
                  {waHref ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Message on WhatsApp"
                      nativeButton={false}
                      render={<a href={waHref} target="_blank" rel="noreferrer" />}
                    >
                      <MessageCircle className="size-3.5 text-success" />
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Copy phone number"
                    onClick={() => void copyValue(customer.phone, 'Phone number')}
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </div>
              ) : null}
            </div>

            {customer.email ? (
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
                  <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{customer.email}</span>
                </span>
                {!customer.piiMasked ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Copy email"
                    onClick={() => void copyValue(customer.email!, 'Email')}
                  >
                    <Copy className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* LTV & Reliability Mini Stats */}
        {customer.customerId ? (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/25 p-2.5 text-center">
            <div>
              <p className="inline-flex items-center justify-center gap-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                Orders
                <InfoHint text="Live non-cancelled orders across merged aliases." />
              </p>
              <p className="font-mono text-xs font-bold tabular-nums text-foreground">
                {customer.totalOrders}
              </p>
            </div>
            <div>
              <p className="inline-flex items-center justify-center gap-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                Spent
                <InfoHint text="Total value of non-cancelled orders." />
              </p>
              <p className="font-mono text-xs font-bold tabular-nums text-foreground truncate">
                {customer.lifetimeNetAmount
                  ? formatOrderMoney(customer.lifetimeNetAmount, order.currency)
                  : '—'}
              </p>
            </div>
            <div>
              <p className="inline-flex items-center justify-center gap-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                Success
                <InfoHint text="Delivered orders divided by all decided deliveries (delivered + failed/RTO)." />
              </p>
              <p className="font-mono text-xs font-bold tabular-nums text-foreground">
                {customer.deliverySuccessRate !== null ? `${customer.deliverySuccessRate}%` : '—'}
              </p>
            </div>
          </div>
        ) : null}

        {/* Delivery Address OR Pickup Location */}
        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {isPickup ? (
                <>
                  <Store className="size-3.5 text-primary" aria-hidden="true" />
                  Pickup Location
                </>
              ) : (
                <>
                  <MapPin className="size-3.5" aria-hidden="true" />
                  Delivery Address
                </>
              )}
            </p>
            <div className="flex items-center gap-1">
              {permissions.canManageOrders && isPickup && capabilities.canEditPickupDetails ? (
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onOpenPickupEdit}>
                  Edit
                </Button>
              ) : null}
              {permissions.canManageOrders && !isPickup && capabilities.canEditAddress ? (
                <CorrectDeliveryAddressDialog
                  order={legacyOrder}
                  onCompleted={onUpdated}
                  onStaleConflict={onStaleConflict}
                />
              ) : null}
            </div>
          </div>

          {isPickup && order.pickup ? (
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-foreground">{order.pickup.locationName}</p>
              {order.pickup.effectiveAddress ? (
                <p className="text-muted-foreground">{order.pickup.effectiveAddress}</p>
              ) : null}
              {order.pickup.recipientName || order.pickup.recipientPhone ? (
                <p className="text-foreground">
                  Collector: {order.pickup.recipientName ?? customer.displayName}
                  {order.pickup.recipientPhone ? (
                    <span className="ml-1 font-mono tabular-nums text-muted-foreground">
                      · {order.pickup.recipientPhone}
                    </span>
                  ) : null}
                </p>
              ) : null}
              {order.pickup.instructions ? (
                <p className="italic text-muted-foreground">{order.pickup.instructions}</p>
              ) : null}
            </div>
          ) : order.deliveryAddress ? (
            <div className="space-y-0.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-foreground">
                    {order.deliveryAddress.recipientName}
                  </p>
                  <p className="font-mono tabular-nums text-muted-foreground">
                    {order.deliveryAddress.phone}
                  </p>
                </div>
                {!customer.piiMasked ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Copy delivery address"
                    onClick={() =>
                      void copyValue(
                        [
                          order.deliveryAddress!.recipientName,
                          order.deliveryAddress!.phone,
                          ...formatAddressLines(order.deliveryAddress!),
                        ].join('\n'),
                        'Address',
                      )
                    }
                  >
                    <Copy className="size-3.5" />
                  </Button>
                ) : null}
              </div>
              {formatAddressLines(order.deliveryAddress).map((line) => (
                <p key={line} className="text-muted-foreground">
                  {line}
                </p>
              ))}
            </div>
          ) : (
            <p className="text-xs italic text-muted-foreground">No delivery address recorded.</p>
          )}

          {permissions.canManageOrders &&
          (capabilities.canConvertToPickup || capabilities.canConvertToHomeDelivery) ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1 w-full text-xs"
              onClick={onOpenConvertMethod}
            >
              <ArrowLeftRight className="mr-1.5 size-3.5" aria-hidden="true" />
              {isPickup ? 'Switch to Home Delivery' : 'Switch to Customer Pickup'}
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
