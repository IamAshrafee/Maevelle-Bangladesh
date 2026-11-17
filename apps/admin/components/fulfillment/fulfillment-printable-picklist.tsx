'use client';

import React from 'react';
import type { FulfillmentDto } from '@maevelle/contracts';
import { formatMoney, formatQuantity } from '@/lib/format/numbers';

export function FulfillmentPrintablePicklist({
  fulfillment,
}: {
  readonly fulfillment: FulfillmentDto;
}) {
  const recipient = fulfillment.recipient;
  const isCod = fulfillment.paymentMethod === 'COD' || fulfillment.delivery?.codRequired;
  const codAmount = fulfillment.delivery?.codExpectedAmount || fulfillment.totalAmount;

  return (
    <section
      aria-label={`Printable picklist for fulfillment ${fulfillment.fulfillmentNumber}`}
      className="printable-document hidden print:block space-y-6 bg-white p-8 text-black min-h-screen text-xs"
    >
      {/* Header */}
      <header className="flex items-start justify-between border-b-2 border-neutral-900 pb-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-neutral-600">
            Maevelle Commerce Logistics · Warehouse Operations
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-neutral-950 uppercase">
            Picklist & Packing Slip
          </h1>
          <p className="mt-1 font-semibold text-neutral-700">
            Source Warehouse: {fulfillment.locationName}
          </p>
        </div>

        <div className="text-right font-mono">
          <p className="font-black text-lg text-neutral-950">{fulfillment.fulfillmentNumber}</p>
          <p className="text-neutral-700 font-medium">Order: {fulfillment.orderNumber}</p>
          <p className="text-neutral-600 text-[11px]">
            Created: {new Date(fulfillment.createdAt).toLocaleDateString('en-BD')}
          </p>
        </div>
      </header>

      {/* Customer & Shipping Summary */}
      <div className="grid grid-cols-2 gap-6 rounded border border-neutral-300 p-4 bg-neutral-50/50">
        <div className="space-y-1">
          <p className="text-[10px] uppercase font-bold tracking-wider text-neutral-500">
            Customer Delivery Destination
          </p>
          <p className="font-bold text-sm text-neutral-900">{recipient?.name || 'Customer'}</p>
          {recipient?.phone ? (
            <p className="font-mono text-neutral-800 font-semibold">{recipient.phone}</p>
          ) : null}
          {recipient?.address ? (
            <p className="text-neutral-700 mt-1 leading-relaxed">
              {recipient.address}
              {recipient.city ? `, ${recipient.city}` : ''}
              {recipient.district ? `, ${recipient.district}` : ''}
            </p>
          ) : null}
        </div>

        <div className="space-y-1 text-right font-mono">
          <p className="text-[10px] uppercase font-bold tracking-wider text-neutral-500 font-sans">
            Payment & Consignment
          </p>
          <p className="font-bold text-neutral-900">
            Payment Method: {fulfillment.paymentMethod || 'STANDARD'}
          </p>
          {isCod && codAmount ? (
            <div className="mt-2 inline-block rounded border border-neutral-900 p-2 bg-white text-right">
              <span className="text-[10px] uppercase font-bold block text-neutral-600">
                COD Due at Handover:
              </span>
              <span className="text-base font-black text-neutral-950">
                {formatMoney(codAmount)}
              </span>
            </div>
          ) : (
            <p className="text-emerald-700 font-bold mt-1">Prepaid / Card Order</p>
          )}

          {fulfillment.delivery?.courierName ? (
            <p className="text-neutral-700 mt-1">
              Courier: {fulfillment.delivery.courierName}
              {fulfillment.delivery.trackingReference
                ? ` (#${fulfillment.delivery.trackingReference})`
                : ''}
            </p>
          ) : null}
        </div>
      </div>

      {/* Line Items Table */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-700">
          Items to Pick & Verify ({fulfillment.lines.length} lines)
        </h2>
        <table className="w-full border-collapse border border-neutral-300 text-xs">
          <thead>
            <tr className="border-b border-neutral-400 bg-neutral-100 text-left uppercase text-neutral-700 text-[10px]">
              <th className="py-2.5 px-3 w-12 text-center font-bold">Pick</th>
              <th className="py-2.5 px-3 w-36 font-bold">SKU</th>
              <th className="py-2.5 px-3 font-bold">Item Description</th>
              <th className="py-2.5 px-3 text-center w-24 font-bold">Required Qty</th>
              <th className="py-2.5 px-3 text-right w-24 font-bold">Checked</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 font-sans">
            {fulfillment.lines.map((line) => (
              <tr key={line.id}>
                <td className="py-3 px-3 text-center font-mono font-bold text-sm text-neutral-400">
                  [ ]
                </td>
                <td className="py-3 px-3 font-mono font-bold text-neutral-900">{line.sku}</td>
                <td className="py-3 px-3 font-medium text-neutral-900">{line.productTitle}</td>
                <td className="py-3 px-3 text-center font-mono font-black text-sm tabular-nums text-neutral-950">
                  {formatQuantity(line.quantity)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-neutral-400">
                  _____
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Verification Sign-offs */}
      <footer className="grid grid-cols-2 gap-8 border-t-2 border-neutral-300 pt-8 mt-12 text-xs text-neutral-800">
        <div className="space-y-4">
          <p className="font-bold uppercase tracking-wider text-neutral-600 text-[10px]">
            1. Shelf Picking Sign-off
          </p>
          <div className="border-b border-neutral-400 pb-1 flex justify-between text-neutral-500">
            <span>Picker Name & Sign:</span>
            <span>Date & Time:</span>
          </div>
        </div>

        <div className="space-y-4">
          <p className="font-bold uppercase tracking-wider text-neutral-600 text-[10px]">
            2. Parcel Packing & Quality Check
          </p>
          <div className="border-b border-neutral-400 pb-1 flex justify-between text-neutral-500">
            <span>Packer Name & Sign:</span>
            <span>Date & Time:</span>
          </div>
        </div>
      </footer>
    </section>
  );
}
