'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  PackageCheck,
  Printer,
  ShieldAlert,
  Store,
  User,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import type { OrderSummaryDto } from '@maevelle/contracts';

import {
  buildWhatsAppHref,
  formatOrderMoney,
} from '@/components/orders/workspace/order-formatters';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';

import { listPaymentMethodLabel, safeTagHexColor } from './order-list-constants';

export async function copyOrderValue(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.add({ title: `${label} copied`, type: 'success' });
  } catch {
    toast.add({
      title: 'Clipboard unavailable',
      description: `Select and copy ${label.toLowerCase()} manually.`,
      type: 'error',
    });
  }
}

export function buildQuickOrderSummary(order: OrderSummaryDto): string {
  const ref = order.displayReference ?? order.orderNumber;
  const total = formatOrderMoney(order.total, order.currency);
  const method = listPaymentMethodLabel(order.paymentMethod, order.deliveryMethod);
  const items = `${order.itemCount ?? 0} item${(order.itemCount ?? 0) === 1 ? '' : 's'}`;
  const dest =
    order.deliveryMethod === 'CUSTOMER_PICKUP'
      ? `Pickup: ${order.pickupLocationName ?? 'Store'}`
      : [order.deliveryArea, order.deliveryCity].filter(Boolean).join(', ');
  return [
    `Order ${ref}`,
    `${order.customerName || 'Guest'} · ${items}`,
    `Total: ${total} (${method})`,
    dest || null,
    `Status: ${order.status.replaceAll('_', ' ')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function OrderItemThumbnail({ src }: { readonly src: string | null | undefined }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="size-9 rounded-md border border-border object-cover shrink-0 bg-muted"
    />
  );
}

export function OrderDestinationLine({ order }: { readonly order: OrderSummaryDto }) {
  if (order.deliveryMethod === 'CUSTOMER_PICKUP') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-primary font-medium min-w-0 max-w-[210px]">
        <Store className="size-3 shrink-0" aria-hidden="true" />
        <span className="truncate">{order.pickupLocationName ?? 'Customer Pickup'}</span>
      </span>
    );
  }
  const locationParts = [order.deliveryArea, order.deliveryCity ?? order.deliveryDistrict].filter(
    Boolean,
  );
  if (locationParts.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground min-w-0 max-w-[210px]">
      <MapPin className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{locationParts.join(', ')}</span>
    </span>
  );
}

export function OrderTagsRow({
  order,
  maxVisible = 2,
}: {
  readonly order: OrderSummaryDto;
  readonly maxVisible?: number;
}) {
  const tags = order.tags ?? [];
  if (tags.length === 0 && !order.isGift) return null;
  const visible = tags.slice(0, maxVisible);
  const hiddenCount = tags.length - visible.length;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {order.isGift ? (
        <span className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary-subtle px-1.5 py-0.5 text-[10px] font-semibold text-primary">
          <Gift className="size-2.5" aria-hidden="true" />
          Gift
        </span>
      ) : null}
      {visible.map((tag) => {
        const hex = safeTagHexColor(tag.color);
        return (
          <span
            key={tag.id}
            className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-foreground"
          >
            <span
              className="size-1.5 rounded-full bg-muted-foreground shrink-0"
              style={hex ? { backgroundColor: hex } : undefined}
              aria-hidden="true"
            />
            {tag.label ?? tag.name}
          </span>
        );
      })}
      {hiddenCount > 0 ? (
        <span className="text-[10px] font-mono tabular-nums text-muted-foreground">
          +{hiddenCount}
        </span>
      ) : null}
    </div>
  );
}

export function OrderRiskBadge({ riskLevel }: { readonly riskLevel?: OrderSummaryDto['riskLevel'] }) {
  if (riskLevel === 'ELEVATED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-destructive/35 bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive whitespace-nowrap">
        <ShieldAlert className="size-3 shrink-0" aria-hidden="true" />
        Elevated
      </span>
    );
  }
  if (riskLevel === 'MODERATE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-warning/35 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning whitespace-nowrap">
        <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
        Moderate
      </span>
    );
  }
  if (riskLevel === 'LOW') {
    return <span className="text-[11px] text-success font-medium">Low</span>;
  }
  return <span className="text-[11px] text-muted-foreground">—</span>;
}

export function OrderBalanceNote({ order }: { readonly order: OrderSummaryDto }) {
  if (order.status === 'CANCELLED') return null;
  if (order.paymentStatus === 'REFUNDED') {
    return (
      <div className="mt-0.5 text-[11px] font-medium text-info">Refunded</div>
    );
  }
  if (order.paymentStatus === 'PARTIALLY_REFUNDED') {
    return (
      <div className="mt-0.5 text-[11px] font-medium text-info">Part. refunded</div>
    );
  }

  const due = Number(order.balanceDue ?? 0);
  const collected = Number(order.collectedAmount ?? 0);
  const pendingClaims = order.pendingAttemptCount ?? 0;

  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
      {pendingClaims > 0 ? (
        <span className="inline-flex items-center rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
          {pendingClaims} claim{pendingClaims === 1 ? '' : 's'}
        </span>
      ) : null}
      {due > 0 && collected > 0 ? (
        <span className="font-mono tabular-nums text-warning">
          Due {formatOrderMoney(order.balanceDue, order.currency)}
        </span>
      ) : due === 0 && collected > 0 ? (
        <span className="text-success font-medium">Settled</span>
      ) : null}
    </div>
  );
}

export interface OrderRowActionHandlers {
  readonly canManageOrders: boolean;
  readonly onFilterByCustomer: (customerId: string) => void;
  readonly onConfirmOrder: (order: OrderSummaryDto) => void;
  readonly onMarkPickupReady: (order: OrderSummaryDto) => void;
}

export function OrderRowActions({
  order,
  handlers,
}: {
  readonly order: OrderSummaryDto;
  readonly handlers: OrderRowActionHandlers;
}) {
  const ref = order.displayReference ?? order.orderNumber;
  const canConfirm =
    handlers.canManageOrders && order.status === 'PENDING' && typeof order.version === 'number';
  const canMarkPickupReady =
    handlers.canManageOrders &&
    order.deliveryMethod === 'CUSTOMER_PICKUP' &&
    order.status === 'CONFIRMED' &&
    ['NOT_STARTED', 'PENDING'].includes(order.deliveryStatus);
  const whatsappHref = buildWhatsAppHref(
    order.customerPhone,
    Boolean(order.piiMasked),
    buildQuickOrderSummary(order),
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for order ${ref}`}
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem render={<Link href={`/orders/${order.id}`} />}>
          Open order
        </DropdownMenuItem>
        <DropdownMenuItem
          render={
            <a href={`/admin/orders/${order.id}`} target="_blank" rel="noopener noreferrer" />
          }
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          Open in new tab
        </DropdownMenuItem>
        <DropdownMenuItem
          render={
            <a
              href={`/admin/orders/print?ids=${encodeURIComponent(order.id)}`}
              target="_blank"
              rel="noopener noreferrer"
            />
          }
        >
          <Printer className="size-3.5" aria-hidden="true" />
          Print invoice / slip
        </DropdownMenuItem>

        {canConfirm || canMarkPickupReady ? (
          <>
            <DropdownMenuSeparator />
            {canConfirm ? (
              <DropdownMenuItem onClick={() => handlers.onConfirmOrder(order)}>
                <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                Confirm order
              </DropdownMenuItem>
            ) : null}
            {canMarkPickupReady ? (
              <DropdownMenuItem onClick={() => handlers.onMarkPickupReady(order)}>
                <PackageCheck className="size-3.5 text-info" aria-hidden="true" />
                Mark ready for pickup
              </DropdownMenuItem>
            ) : null}
          </>
        ) : null}

        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void copyOrderValue(ref, 'Order reference')}>
          <Copy className="size-3.5" aria-hidden="true" />
          Copy reference
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => void copyOrderValue(buildQuickOrderSummary(order), 'Order summary')}
        >
          <Copy className="size-3.5" aria-hidden="true" />
          Copy summary
        </DropdownMenuItem>
        {order.customerPhone && !order.piiMasked ? (
          <DropdownMenuItem
            onClick={() => void copyOrderValue(order.customerPhone!, 'Customer phone')}
          >
            <Copy className="size-3.5" aria-hidden="true" />
            Copy phone
          </DropdownMenuItem>
        ) : null}
        {whatsappHref ? (
          <DropdownMenuItem
            render={<a href={whatsappHref} target="_blank" rel="noopener noreferrer" />}
          >
            <MessageCircle className="size-3.5 text-success" aria-hidden="true" />
            Message on WhatsApp
          </DropdownMenuItem>
        ) : null}
        {order.customerId ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => handlers.onFilterByCustomer(order.customerId!)}>
              <User className="size-3.5" aria-hidden="true" />
              Filter this customer
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
