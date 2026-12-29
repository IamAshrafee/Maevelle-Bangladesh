'use client';

import { useState } from 'react';
import { Check, Copy, ExternalLink, Gift, Mail, MapPin, Phone, User } from 'lucide-react';
import Link from 'next/link';

import type { OrderDetailDto } from '@maevelle/contracts';
import { StatusBadge } from '@/components/status-badge';

import { CorrectCustomerContactDialog } from './correct-customer-contact-dialog';
import { CorrectDeliveryAddressDialog } from './correct-delivery-address-dialog';

interface OrderCustomerAddressCardProps {
  readonly order: OrderDetailDto;
  readonly onUpdated: () => void;
}

export function OrderCustomerAddressCard({
  order,
  onUpdated,
}: OrderCustomerAddressCardProps) {
  const [copiedPhone, setCopiedPhone] = useState(false);

  function copyPhone(phone: string) {
    void navigator.clipboard.writeText(phone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  }

  const { customer, address, billingAddress, capabilities, isGift, giftMessage, hidePricesOnParcel } = order;

  return (
    <div className="space-y-6">
      {isGift && (
        <section
          className="rounded-xl border border-primary/30 bg-primary-subtle p-5 space-y-2"
          aria-label="Gift Order Details"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Gift className="size-4 text-primary" aria-hidden="true" />
              <span>Gift / Third-Party Order</span>
            </div>
            {hidePricesOnParcel && (
              <StatusBadge status="Hide prices on parcel" tone="info" />
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Receipt &amp; order updates go to the buyer. Use &ldquo;Print Gift Slip&rdquo; for the
            parcel.
          </p>
          {giftMessage && (
            <div className="mt-2 rounded-lg border border-border bg-card p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Gift message
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{giftMessage}</p>
            </div>
          )}
        </section>
      )}

      {/* Customer Info Card */}
      <section className="rounded-xl border bg-card shadow-sm" aria-label="Customer Profile">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div className="flex items-center gap-2">
            <User className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-base font-semibold text-foreground">
              {isGift ? 'Buyer (Customer)' : 'Customer'}
            </h2>
          </div>
          {capabilities.canEditCustomerContact && (
            <CorrectCustomerContactDialog order={order} onCompleted={onUpdated} />
          )}
        </div>

        <div className="space-y-3 px-6 py-4 text-sm">
          <div>
            <span className="text-xs text-muted-foreground">Full Name</span>
            <div className="font-semibold text-foreground">
              {order.customerId ? (
                <Link
                  href={`/customers/${order.customerId}`}
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  {customer.displayName || 'Unnamed Customer'}
                  <ExternalLink className="size-3 opacity-70" />
                </Link>
              ) : (
                customer.displayName || 'Guest Customer'
              )}
            </div>
          </div>

          <div>
            <span className="text-xs text-muted-foreground">Phone Number</span>
            <div className="flex items-center gap-2 font-medium text-foreground">
              <a href={`tel:${customer.phone}`} className="hover:underline flex items-center gap-1">
                <Phone className="size-3.5 text-muted-foreground" />
                {customer.phone}
              </a>
              <button
                type="button"
                onClick={() => copyPhone(customer.phone)}
                className="text-muted-foreground hover:text-foreground p-0.5 rounded"
                title="Copy phone number"
              >
                {copiedPhone ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </button>
            </div>
          </div>

          {customer.email && (
            <div>
              <span className="text-xs text-muted-foreground">Email Address</span>
              <div className="text-foreground">
                <a
                  href={`mailto:${customer.email}`}
                  className="hover:underline flex items-center gap-1 text-primary"
                >
                  <Mail className="size-3.5 text-muted-foreground" />
                  {customer.email}
                </a>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Delivery Address Card */}
      <section className="rounded-xl border bg-card shadow-sm" aria-label="Delivery Address">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div className="flex items-center gap-2">
            <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-base font-semibold text-foreground">
              {isGift ? 'Recipient (Delivery Address)' : 'Delivery Address'}
            </h2>
          </div>
          {capabilities.canEditAddress && (
            <CorrectDeliveryAddressDialog order={order} onCompleted={onUpdated} />
          )}
        </div>

        <address className="space-y-1.5 px-6 py-4 text-sm not-italic">
          <p className="font-semibold text-foreground">{address.recipientName}</p>
          <p className="text-muted-foreground">{address.phone}</p>
          <p className="text-foreground">{address.addressLine1}</p>
          {address.addressLine2 && <p className="text-foreground">{address.addressLine2}</p>}
          <p className="text-muted-foreground text-xs">
            {[address.area, address.city, address.district, address.postalCode, address.countryCode]
              .filter(Boolean)
              .join(', ')}
          </p>
        </address>
      </section>

      {billingAddress && (
        <section className="rounded-xl border bg-card shadow-sm" aria-label="Billing Address">
          <div className="flex items-center gap-2 border-b px-6 py-4">
            <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-base font-semibold text-foreground">Billing Address</h2>
          </div>
          <address className="space-y-1.5 px-6 py-4 text-sm not-italic">
            <p className="font-semibold text-foreground">{billingAddress.recipientName}</p>
            <p className="text-muted-foreground">{billingAddress.phone}</p>
            <p className="text-foreground">{billingAddress.addressLine1}</p>
            {billingAddress.addressLine2 && (
              <p className="text-foreground">{billingAddress.addressLine2}</p>
            )}
            <p className="text-muted-foreground text-xs">
              {[
                billingAddress.area,
                billingAddress.city,
                billingAddress.district,
                billingAddress.postalCode,
                billingAddress.countryCode,
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
          </address>
        </section>
      )}
    </div>
  );
}
