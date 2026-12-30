'use client';

import { normalizeDisplayReference } from '@maevelle/contracts';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  ChevronRight,
  Loader2,
  Minus,
  PackagePlus,
  Plus,
  Search,
  Warehouse,
  X,
} from 'lucide-react';
import type {
  OrderDetailDto,
  OrderWorkspaceDto,
  WarehouseLocationDto,
} from '@maevelle/contracts';
import { toLegacyOrderDetailDto } from '@/components/orders/workspace/order-adapter';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { fetchApiData } from '@/lib/api';
import { formatMoney, formatQuantity } from '@/lib/format/numbers';
import { cn } from '@/lib/utils';

interface EligibleOrderSummary {
  readonly displayReference?: string | null;
  readonly id: string;
  readonly orderNumber: string;
  readonly customerName?: string | null;
  readonly status: string;
  readonly fulfillmentStatus: string;
  readonly totalAmount: string;
  readonly createdAt: string;
}

interface FulfillmentCreateDialogProps {
  readonly locations: readonly WarehouseLocationDto[];
  readonly initialOrderId?: string | undefined;
  readonly onSuccess: (newFulfillmentId?: string) => Promise<void> | void;
}

export function FulfillmentCreateDialog({
  locations,
  initialOrderId,
  onSuccess,
}: FulfillmentCreateDialogProps) {
  const [open, setOpen] = useState(false);
  const [eligibleOrders, setEligibleOrders] = useState<readonly EligibleOrderSummary[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(initialOrderId ?? '');
  const [orderDetail, setOrderDetail] = useState<OrderDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [lineQuantities, setLineQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadEligibleOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const res = await fetchApiData<{ items: readonly EligibleOrderSummary[] }>(
        '/admin/orders?fulfillmentStatus=UNFULFILLED&pageSize=50',
      );
      setEligibleOrders(res?.items ?? []);
    } catch {
      try {
        const fallbackRes = await fetchApiData<{ items: readonly EligibleOrderSummary[] }>(
          '/admin/orders?pageSize=50',
        );
        const filtered = (fallbackRes?.items ?? []).filter(
          (o) =>
            ['CONFIRMED', 'PAID', 'PENDING'].includes(o.status) &&
            o.fulfillmentStatus !== 'FULFILLED' &&
            o.fulfillmentStatus !== 'CANCELLED',
        );
        setEligibleOrders(filtered);
      } catch {
        setEligibleOrders([]);
      }
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const loadOrderDetail = useCallback(async (orderId: string) => {
    if (!orderId) {
      setOrderDetail(null);
      setLineQuantities({});
      return;
    }
    setDetailLoading(true);
    setError(null);
    try {
      const workspace = await fetchApiData<OrderWorkspaceDto>(
        `/admin/orders/${encodeURIComponent(orderId)}/workspace`,
      );
      const data = toLegacyOrderDetailDto(workspace);
      setOrderDetail(data);
      // Auto-populate default fulfillable quantities
      const initial: Record<string, number> = {};
      data.lines.forEach((line) => {
        if (line.status === 'ACTIVE') {
          const remaining = Number(line.remainingFulfillableQuantity ?? line.quantity);
          initial[line.id] = Math.max(0, remaining);
        }
      });
      setLineQuantities(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load order lines.');
      setOrderDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setError(null);
      if (locations.length > 0 && !selectedLocationId) {
        setSelectedLocationId(locations[0]?.id ?? '');
      }
      if (initialOrderId) {
        setSelectedOrderId(initialOrderId);
        void loadOrderDetail(initialOrderId);
      } else {
        void loadEligibleOrders();
      }
    }
  }, [open, locations, initialOrderId, loadEligibleOrders, loadOrderDetail, selectedLocationId]);

  const handleOrderSelect = (orderId: string) => {
    setSelectedOrderId(orderId);
    void loadOrderDetail(orderId);
  };

  const handleSetAllMax = () => {
    if (!orderDetail) return;
    const updated: Record<string, number> = {};
    orderDetail.lines.forEach((line) => {
      if (line.status === 'ACTIVE') {
        const remaining = Number(line.remainingFulfillableQuantity ?? line.quantity);
        updated[line.id] = Math.max(0, remaining);
      }
    });
    setLineQuantities(updated);
  };

  const handleResetQuantities = () => {
    if (!orderDetail) return;
    const updated: Record<string, number> = {};
    orderDetail.lines.forEach((line) => {
      updated[line.id] = 0;
    });
    setLineQuantities(updated);
  };

  const updateQuantity = (lineId: string, maxQty: number, delta: number) => {
    setLineQuantities((prev) => {
      const current = prev[lineId] ?? 0;
      const next = Math.max(0, Math.min(maxQty, current + delta));
      return { ...prev, [lineId]: next };
    });
  };

  const setExplicitQuantity = (lineId: string, maxQty: number, value: number) => {
    const next = Math.max(0, Math.min(maxQty, value));
    setLineQuantities((prev) => ({ ...prev, [lineId]: next }));
  };

  const filteredOrders = eligibleOrders.filter((order) => {
    if (!orderSearch.trim()) return true;
    const term = orderSearch.toLowerCase();
    const normalizedTerm = normalizeDisplayReference(term);
    return (
      order.orderNumber.toLowerCase().includes(term) ||
      Boolean(
        order.displayReference &&
        normalizedTerm &&
        normalizeDisplayReference(order.displayReference).includes(normalizedTerm),
      ) ||
      (order.customerName && order.customerName.toLowerCase().includes(term))
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderDetail || !selectedLocationId || busy) return;

    setError(null);
    const activeLines = orderDetail.lines.filter((l) => l.status === 'ACTIVE');

    const linesToFulfill = activeLines
      .map((line) => {
        const requested = lineQuantities[line.id] ?? 0;
        const remaining = Number(line.remainingFulfillableQuantity ?? line.quantity);
        const effective = Math.min(remaining, Math.max(0, requested));
        return {
          orderLineId: line.id,
          quantity: String(effective),
        };
      })
      .filter((l) => Number(l.quantity) > 0);

    if (linesToFulfill.length === 0) {
      setError('Please specify at least one item quantity greater than 0.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetchApiData<{ id: string }>(
        `/admin/orders/${orderDetail.id}/fulfillments`,
        {
          method: 'POST',
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify({
            locationId: selectedLocationId,
            lines: linesToFulfill,
          }),
        },
      );
      setOpen(false);
      await onSuccess(res?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fulfillment creation was rejected.');
    } finally {
      setBusy(false);
    }
  };

  const activeLines = orderDetail?.lines.filter((l) => l.status === 'ACTIVE') ?? [];
  const totalAllocated = Object.values(lineQuantities).reduce((acc, q) => acc + (q || 0), 0);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button className="gap-1.5 shadow-2xs" />}>
        <PackagePlus className="size-4" />
        <span>Create Fulfillment</span>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="w-full sm:max-w-2xl p-0 flex flex-col h-full bg-background border-l border-border"
      >
        <SheetHeader className="p-5 border-b border-border/80 bg-card shrink-0">
          <SheetTitle className="flex items-center gap-2 text-base font-bold text-foreground">
            <Boxes className="size-5 text-primary" />
            <span>Create Warehouse Fulfillment</span>
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground mt-0.5">
            Allocate reserved stock from an eligible warehouse for floor picking, packing, and
            courier handover.
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {error ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <p className="flex-1">{error}</p>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          {/* Step 1: Order Selection (if not preselected) */}
          {!initialOrderId ? (
            <div className="space-y-2 rounded-xl border border-border/80 bg-card p-4">
              <Label className="text-xs font-semibold text-foreground flex items-center justify-between">
                <span>Step 1: Select Unfulfilled Order</span>
                {selectedOrderId ? (
                  <span className="font-mono text-primary text-[11px]">Selected</span>
                ) : null}
              </Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder="Search by order # or customer name…"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  className="pl-8 text-xs h-8 bg-background"
                />
              </div>

              {ordersLoading ? (
                <div className="flex items-center justify-center p-4 text-muted-foreground">
                  <Loader2 className="size-4 animate-spin mr-2" /> Loading unfulfilled orders…
                </div>
              ) : filteredOrders.length > 0 ? (
                <div className="max-h-40 overflow-y-auto rounded-lg border border-border/60 divide-y divide-border/60">
                  {filteredOrders.map((ord) => {
                    const isOrdSelected = selectedOrderId === ord.id;
                    return (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => handleOrderSelect(ord.id)}
                        className={cn(
                          'w-full text-left p-2.5 flex items-center justify-between text-xs transition-colors hover:bg-muted/40 min-h-[44px]',
                          isOrdSelected ? 'bg-primary/10 font-semibold text-primary' : '',
                        )}
                      >
                        <div>
                          <span className="font-mono">
                            {ord.displayReference ?? ord.orderNumber}
                          </span>
                          {ord.customerName ? (
                            <span className="text-muted-foreground"> · {ord.customerName}</span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {formatMoney(ord.totalAmount)}
                          </span>
                          <ChevronRight className="size-3 text-muted-foreground" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground italic py-1">
                  No unfulfilled orders found matching your search.
                </p>
              )}
            </div>
          ) : null}

          {/* Step 2: Location Selection */}
          <div className="space-y-2 rounded-xl border border-border/80 bg-card p-4">
            <Label
              htmlFor="locationSelect"
              className="text-xs font-semibold text-foreground flex items-center gap-1.5"
            >
              <Warehouse className="size-3.5 text-primary" />
              <span>Step 2: Source Warehouse Location</span>
            </Label>
            {locations.length === 0 ? (
              <p className="text-xs text-destructive bg-destructive/10 p-2.5 rounded border border-destructive/20">
                No active stock-holding warehouses available. Create an eligible warehouse in
                Inventory first.
              </p>
            ) : (
              <NativeSelect
                id="locationSelect"
                value={selectedLocationId}
                onChange={(e) => setSelectedLocationId(e.target.value)}
                required
                className="h-9 text-xs bg-background"
              >
                {locations.map((loc) => (
                  <NativeSelectOption key={loc.id} value={loc.id}>
                    {loc.name} ({loc.code})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </div>

          {/* Step 3: Partial Fulfillment Line Breakdown */}
          {detailLoading ? (
            <div className="flex items-center justify-center p-8 text-muted-foreground">
              <Loader2 className="size-4 animate-spin mr-2" /> Loading order items…
            </div>
          ) : orderDetail ? (
            <div className="space-y-3 rounded-xl border border-border/80 bg-card p-4">
              <div className="flex items-center justify-between pb-2 border-b border-border/60 flex-wrap gap-2">
                <div>
                  <h4 className="font-semibold text-foreground text-xs">
                    Step 3: Allocate Items (
                    {orderDetail.displayReference ?? orderDetail.orderNumber})
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Total allocating:{' '}
                    <strong className="text-primary font-mono">{totalAllocated}</strong> units
                  </p>
                </div>
                <div className="flex gap-2 text-xs">
                  <button
                    type="button"
                    onClick={handleSetAllMax}
                    className="text-[11px] text-primary hover:underline font-medium"
                  >
                    Fulfill all remaining
                  </button>
                  <span className="text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={handleResetQuantities}
                    className="text-[11px] text-muted-foreground hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-border/80 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b border-border/80">
                    <tr>
                      <th className="text-left font-medium p-2.5">Item / SKU</th>
                      <th className="text-center font-medium p-2.5 w-16">Rem.</th>
                      <th className="text-right font-medium p-2.5 w-36">Fulfill Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {activeLines.map((line) => {
                      const orderedQty = Number(line.quantity);
                      const fulfilledQty = Number(line.fulfilledQuantity ?? 0);
                      const remainingQty = Number(
                        line.remainingFulfillableQuantity ?? orderedQty - fulfilledQty,
                      );
                      const currentVal = lineQuantities[line.id] ?? 0;

                      return (
                        <tr key={line.id} className="hover:bg-muted/10 transition-colors">
                          <td className="p-2.5">
                            <p className="font-medium text-foreground">{line.productTitle}</p>
                            <span className="text-[10px] font-mono text-muted-foreground">
                              {line.sku}
                            </span>
                          </td>
                          <td className="p-2.5 text-center font-mono font-semibold tabular-nums text-foreground">
                            {formatQuantity(remainingQty)}
                          </td>
                          <td className="p-2.5 text-right">
                            <div className="flex items-center gap-1 justify-end">
                              <button
                                type="button"
                                disabled={currentVal <= 0}
                                onClick={() => updateQuantity(line.id, remainingQty, -1)}
                                className="size-7 rounded border border-border flex items-center justify-center hover:bg-muted disabled:opacity-30 transition-colors"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="size-3" />
                              </button>
                              <Input
                                type="number"
                                min="0"
                                max={remainingQty}
                                step="1"
                                value={currentVal}
                                disabled={remainingQty <= 0}
                                onChange={(e) =>
                                  setExplicitQuantity(
                                    line.id,
                                    remainingQty,
                                    Number(e.target.value) || 0,
                                  )
                                }
                                className="w-14 text-center font-mono font-bold text-xs h-7 px-1"
                              />
                              <button
                                type="button"
                                disabled={currentVal >= remainingQty}
                                onClick={() => updateQuantity(line.id, remainingQty, 1)}
                                className="size-7 rounded border border-border flex items-center justify-center hover:bg-muted disabled:opacity-30 transition-colors"
                                aria-label="Increase quantity"
                              >
                                <Plus className="size-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {/* Sticky Sheet Footer */}
          <SheetFooter className="p-4 border-t border-border/80 bg-card shrink-0 flex-row items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                busy ||
                !orderDetail ||
                !selectedLocationId ||
                locations.length === 0 ||
                totalAllocated === 0
              }
              className="gap-1.5 shadow-2xs"
            >
              {busy ? (
                <>
                  <Loader2 className="size-3.5 animate-spin mr-1" /> Creating…
                </>
              ) : (
                <>
                  <Boxes className="size-3.5" /> Create Fulfillment
                </>
              )}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
