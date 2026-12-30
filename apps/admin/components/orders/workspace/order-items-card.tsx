'use client';

import Link from 'next/link';
import {
  Box,
  ExternalLink,
  Gift,
  Package,
  Tag,
  Warehouse,
} from 'lucide-react';

import type { OrderDetailDto, OrderWorkspaceDto, OrderWorkspaceLine } from '@maevelle/contracts';

import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

import { CancelOrderLineDialog } from '../cancel-order-line-dialog';

import { formatOrderMoney, formatOrderQty } from './order-formatters';
import { InfoHint } from './info-hint';

interface OrderItemsCardProps {
  readonly order: OrderWorkspaceDto;
  readonly legacyOrder: OrderDetailDto;
  readonly onUpdated: () => void;
  readonly onStaleConflict?: (() => void) | undefined;
  readonly onOpenGiftSheet: () => void;
}

function ReservationBadges({
  line,
  canViewInventory,
}: {
  readonly line: OrderWorkspaceLine;
  readonly canViewInventory: boolean;
}) {
  if (line.status === 'CANCELLED') return null;
  if (line.reservations.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
        <Box className="size-3" aria-hidden="true" />
        No active reservation
      </span>
    );
  }
  return (
    <div className="flex flex-wrap gap-1">
      {line.reservations.map((res) => {
        const toneClass =
          res.status === 'ACTIVE'
            ? 'border-success/30 bg-success/10 text-success'
            : res.status === 'CONSUMED'
              ? 'border-info/30 bg-info/10 text-info'
              : res.status === 'EXPIRED'
                ? 'border-warning/30 bg-warning/10 text-warning'
                : 'border-border bg-muted text-muted-foreground';
        const content = (
          <>
            <Warehouse className="size-3 shrink-0" aria-hidden="true" />
            <span>{res.locationName}</span>
            <span className="font-mono tabular-nums">· {formatOrderQty(res.quantity)}</span>
            <span className="opacity-80">{res.status.replaceAll('_', ' ').toLowerCase()}</span>
            {res.availableAtLocation !== null ? (
              <span className="font-mono tabular-nums opacity-75">
                ({formatOrderQty(res.availableAtLocation)} free)
              </span>
            ) : null}
          </>
        );
        return (
          <span key={res.reservationId} className="inline-flex items-center gap-1">
            {canViewInventory ? (
              <Link
                href="/inventory/reservations"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:opacity-85 ${toneClass}`}
              >
                {content}
              </Link>
            ) : (
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${toneClass}`}
              >
                {content}
              </span>
            )}
            <InfoHint
              label="Reservation details"
              text={`Reserved ${formatOrderQty(res.quantity)} unit(s) at ${res.locationName} (${res.status}). Free = sellable stock minus active reservations.`}
            />
          </span>
        );
      })}
    </div>
  );
}

export function OrderItemsCard({
  order,
  legacyOrder,
  onUpdated,
  onStaleConflict,
  onOpenGiftSheet,
}: OrderItemsCardProps) {
  const activeCount = order.lines.filter((line) => line.status === 'ACTIVE').length;
  const showTax = Number(order.taxAmount) > 0;
  const showFees = Number(order.paymentFees) > 0;
  const showRounding = Number(order.roundingAdjustment) !== 0;

  return (
    <section
      id="section-items"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="items-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2">
          <Package className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="items-heading" className="text-base font-semibold text-foreground">
            Items & Stock Allocation
          </h2>
          <Badge variant="secondary" className="font-mono tabular-nums">
            {activeCount} active
          </Badge>
        </div>

        {order.permissions.canManageOrders && order.capabilities.canEditGift ? (
          <Button type="button" variant="ghost" size="sm" onClick={onOpenGiftSheet}>
            <Gift className="mr-1.5 size-3.5" aria-hidden="true" />
            {order.isGift ? 'Edit Gift' : 'Gift Options'}
          </Button>
        ) : null}
      </div>

      {order.isGift ? (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-info/25 bg-info/10 px-5 py-3 text-xs sm:px-6">
          <div className="space-y-0.5">
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              <Gift className="size-3.5 text-info" aria-hidden="true" />
              Gift Order
              {order.hidePricesOnParcel ? (
                <Badge variant="outline" className="ml-1 border-info/40 text-info">
                  Prices hidden on parcel
                </Badge>
              ) : null}
            </p>
            {order.giftMessage ? (
              <p className="whitespace-pre-wrap text-muted-foreground">“{order.giftMessage}”</p>
            ) : (
              <p className="text-muted-foreground">No gift message attached.</p>
            )}
          </div>
        </div>
      ) : null}

      {/* Desktop table */}
      <div className="hidden md:block overflow-x-auto">
        <Table density="comfortable">
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Unit Price</TableHead>
              <TableHead className="text-right">Discount</TableHead>
              <TableHead className="text-right">Net Total</TableHead>
              {order.capabilities.canCancelLines && order.permissions.canManageOrders ? (
                <TableHead className="w-[72px] text-right">Action</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.lines.map((line) => {
              const cancelled = line.status === 'CANCELLED';
              const legacyLine = legacyOrder.lines.find((l) => l.id === line.id);
              return (
                <TableRow key={line.id} className={cancelled ? 'opacity-60' : undefined}>
                  <TableCell>
                    <div className="flex items-start gap-3">
                      <div className="size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
                        {line.imageUrl ? (
                          <img
                            src={line.imageUrl}
                            alt={line.productTitle}
                            className="size-full object-cover"
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground">
                            <Package className="size-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {line.productId ? (
                            <Link
                              href={`/products/${line.productId}`}
                              className={`inline-flex items-center gap-1 text-sm font-medium text-foreground hover:text-primary hover:underline ${cancelled ? 'line-through' : ''}`}
                            >
                              {line.productTitle}
                              <ExternalLink className="size-3 shrink-0 opacity-60" aria-hidden="true" />
                            </Link>
                          ) : (
                            <span
                              className={`text-sm font-medium text-foreground ${cancelled ? 'line-through' : ''}`}
                            >
                              {line.productTitle}
                            </span>
                          )}
                          {cancelled ? <StatusBadge status="CANCELLED" /> : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          <span className="font-mono">{line.sku}</span>
                          {line.variantTitle ? <span>· {line.variantTitle}</span> : null}
                          {line.options.map((opt) => (
                            <span key={`${opt.name}-${opt.value}`}>
                              · {opt.name}: {opt.value}
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <ReservationBadges
                            line={line}
                            canViewInventory={order.permissions.canViewInventory}
                          />
                          {Number(line.fulfilledQuantity) > 0 && !cancelled ? (
                            <span className="rounded bg-primary-subtle px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-primary">
                              {formatOrderQty(line.fulfilledQuantity)} packed
                            </span>
                          ) : null}
                        </div>

                        {cancelled && line.cancellationReasonCode ? (
                          <p className="text-[11px] text-destructive">
                            Cancelled: {line.cancellationReasonCode.replaceAll('_', ' ')}
                            {line.cancellationReasonText ? ` — ${line.cancellationReasonText}` : ''}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums align-top">
                    {formatOrderQty(line.quantity)}
                  </TableCell>
                  <TableCell className="text-right align-top">
                    <div className="font-mono tabular-nums">
                      {formatOrderMoney(line.unitPrice, order.currency)}
                    </div>
                    {line.priceSource === 'MANUAL_OVERRIDE' ? (
                      <span className="mt-1 inline-flex items-center gap-1 justify-end">
                        <Badge
                          variant="outline"
                          className="border-warning/40 bg-warning/10 text-[10px] font-medium text-warning"
                        >
                          Adjusted
                        </Badge>
                        <InfoHint
                          label="Manual price note"
                          text={
                            line.priceOverrideReason
                              ? `Custom price set: ${line.priceOverrideReason}`
                              : 'Custom unit price was set during manual order creation.'
                          }
                        />
                      </span>
                    ) : null}
                    {line.currentCatalogPrice &&
                    Number(line.currentCatalogPrice) !== Number(line.unitPrice) ? (
                      <p className="mt-0.5 inline-flex items-center gap-1 justify-end text-[10px] text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          Now {formatOrderMoney(line.currentCatalogPrice, order.currency)}
                        </span>
                        <InfoHint
                          label="Catalog price difference"
                          text="Live catalog price has changed since this order was placed. Existing order pricing remains locked."
                        />
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums text-muted-foreground align-top">
                    {Number(line.discount) > 0
                      ? `−${formatOrderMoney(line.discount, order.currency)}`
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono font-semibold tabular-nums align-top">
                    {formatOrderMoney(line.net, order.currency)}
                  </TableCell>
                  {order.capabilities.canCancelLines && order.permissions.canManageOrders ? (
                    <TableCell className="text-right align-top">
                      {!cancelled && legacyLine ? (
                        <CancelOrderLineDialog
                          orderId={order.id}
                          orderVersion={order.version}
                          line={legacyLine}
                          onCompleted={onUpdated}
                          onStaleConflict={onStaleConflict}
                          compact
                        />
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Mobile stacked item cards */}
      <ul className="divide-y divide-border md:hidden">
        {order.lines.map((line) => {
          const cancelled = line.status === 'CANCELLED';
          const legacyLine = legacyOrder.lines.find((l) => l.id === line.id);
          return (
            <li key={line.id} className={`p-4 space-y-2.5 ${cancelled ? 'opacity-60' : ''}`}>
              <div className="flex items-start gap-3">
                <div className="size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
                  {line.imageUrl ? (
                    <img
                      src={line.imageUrl}
                      alt={line.productTitle}
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      <Package className="size-4" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    {line.productId ? (
                      <Link
                        href={`/products/${line.productId}`}
                        className={`text-sm font-medium text-foreground hover:text-primary ${cancelled ? 'line-through' : ''}`}
                      >
                        {line.productTitle}
                      </Link>
                    ) : (
                      <span
                        className={`text-sm font-medium text-foreground ${cancelled ? 'line-through' : ''}`}
                      >
                        {line.productTitle}
                      </span>
                    )}
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">
                      {formatOrderMoney(line.net, order.currency)}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">
                    {line.sku}
                    {line.variantTitle ? ` · ${line.variantTitle}` : ''}
                  </p>
                  <p className="font-mono text-xs tabular-nums text-muted-foreground">
                    {formatOrderQty(line.quantity)} ×{' '}
                    {formatOrderMoney(line.unitPrice, order.currency)}
                    {line.priceSource === 'MANUAL_OVERRIDE' ? ' (Adjusted)' : ''}
                    {Number(line.discount) > 0
                      ? ` · Disc −${formatOrderMoney(line.discount, order.currency)}`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ReservationBadges
                  line={line}
                  canViewInventory={order.permissions.canViewInventory}
                />
                {!cancelled &&
                order.capabilities.canCancelLines &&
                order.permissions.canManageOrders &&
                legacyLine ? (
                  <CancelOrderLineDialog
                    orderId={order.id}
                    orderVersion={order.version}
                    line={legacyLine}
                    onCompleted={onUpdated}
                    onStaleConflict={onStaleConflict}
                  />
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {/* Commercial Totals */}
      <div className="border-t border-border bg-muted/20 px-5 py-4 sm:px-6">
        {order.discounts.length > 0 ? (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {order.discounts.map((d, idx) => (
              <Badge
                key={`${d.promotionName}-${idx}`}
                variant="outline"
                className="border-success/30 bg-success/10 text-success text-xs font-normal"
              >
                <Tag className="mr-1 size-3" aria-hidden="true" />
                {d.promotionName}
                {d.couponCode ? ` (${d.couponCode})` : ''}
                <span className="ml-1.5 font-mono tabular-nums">
                  −{formatOrderMoney(d.discountAmount, order.currency)}
                </span>
              </Badge>
            ))}
          </div>
        ) : null}

        <dl className="ml-auto max-w-sm space-y-1.5 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <dt>Subtotal</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatOrderMoney(order.merchandiseGross, order.currency)}
            </dd>
          </div>
          {Number(order.discountTotal) > 0 ? (
            <div className="flex justify-between text-success">
              <dt>Discounts</dt>
              <dd className="font-mono tabular-nums">
                −{formatOrderMoney(order.discountTotal, order.currency)}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between text-muted-foreground">
            <dt>
              {order.deliveryMethod === 'CUSTOMER_PICKUP' ? 'Pickup Fee' : 'Delivery Charge'}
              {order.deliveryPricingSnapshot?.ruleName
                ? ` (${order.deliveryPricingSnapshot.ruleName})`
                : ''}
            </dt>
            <dd className="font-mono tabular-nums text-foreground">
              {formatOrderMoney(order.deliveryAmount, order.currency)}
            </dd>
          </div>
          {showTax ? (
            <div className="flex justify-between text-muted-foreground">
              <dt>Tax / VAT</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {formatOrderMoney(order.taxAmount, order.currency)}
              </dd>
            </div>
          ) : null}
          {showFees ? (
            <div className="flex justify-between text-muted-foreground">
              <dt>Payment Fees</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {formatOrderMoney(order.paymentFees, order.currency)}
              </dd>
            </div>
          ) : null}
          {showRounding ? (
            <div className="flex justify-between text-muted-foreground">
              <dt>Rounding Adjustment</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {Number(order.roundingAdjustment) > 0 ? '+' : ''}
                {formatOrderMoney(order.roundingAdjustment, order.currency)}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-foreground">
            <dt>Order Total</dt>
            <dd className="font-mono tabular-nums">
              {formatOrderMoney(order.total, order.currency)}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
