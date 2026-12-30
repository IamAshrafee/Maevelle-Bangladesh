'use client';

import { normalizeDisplayReference } from '@maevelle/contracts';

import { AlertCircle, ChevronRight, Loader2, RotateCcw, Search } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

import { fetchApiData } from '@/lib/api';
import { formatMoney } from '@/lib/format/numbers';
import { toLegacyOrderDetailDto } from '@/components/orders/workspace/order-adapter';
import type { OrderDetailDto, OrderWorkspaceDto } from '@maevelle/contracts';

interface OrderSummary {
  readonly displayReference?: string | null;
  id: string;
  orderNumber: string;
  customerName?: string;
  customerPhone?: string;
  status: string;
  deliveryStatus?: string;
  total?: string;
  totalAmount?: string;
}

interface ReturnCreateDialogProps {
  initialOrderId?: string | undefined;
  defaultOpen?: boolean | undefined;
  onSuccess: (newReturnId?: string) => Promise<void> | void;
}

export function ReturnCreateDialog({
  initialOrderId,
  defaultOpen = false,
  onSuccess,
}: ReturnCreateDialogProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [orders, setOrders] = useState<readonly OrderSummary[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(initialOrderId ?? '');
  const [orderDetail, setOrderDetail] = useState<OrderDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reasonCode, setReasonCode] = useState('CUSTOMER_CHANGED_MIND');
  const [reasonText, setReasonText] = useState('');
  const [lineQuantities, setLineQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isDirty =
    reasonText.trim().length > 0 ||
    Boolean(selectedOrderId && selectedOrderId !== initialOrderId) ||
    Object.values(lineQuantities).some((q) => q > 0);

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard return draft?',
    description: 'You have entered return items and notes. Are you sure you want to dismiss?',
  });

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const res = await fetchApiData<{ items: readonly OrderSummary[] } | readonly OrderSummary[]>(
        '/admin/orders?deliveryStatus=DELIVERED&pageSize=50',
      );
      const items: readonly OrderSummary[] = Array.isArray(res)
        ? res
        : res && typeof res === 'object' && 'items' in res
          ? (res.items ?? [])
          : [];
      setOrders(items);
    } catch {
      setOrders([]);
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
    setError('');
    try {
      const workspace = await fetchApiData<OrderWorkspaceDto>(
        `/admin/orders/${encodeURIComponent(orderId)}/workspace`,
      );
      const data = toLegacyOrderDetailDto(workspace);
      setOrderDetail(data);
      const initial: Record<string, number> = {};
      data.lines.forEach((l) => {
        initial[l.id] = 0;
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
      setError('');
      if (initialOrderId) {
        setSelectedOrderId(initialOrderId);
        void loadOrderDetail(initialOrderId);
      } else {
        void loadOrders();
      }
    }
  }, [open, initialOrderId, loadOrders, loadOrderDetail]);

  const handleOrderSelect = (orderId: string) => {
    setSelectedOrderId(orderId);
    void loadOrderDetail(orderId);
  };

  const filteredOrders = orders.filter((order) => {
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
      (order.customerName && order.customerName.toLowerCase().includes(term)) ||
      (order.customerPhone && order.customerPhone.toLowerCase().includes(term))
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderDetail || busy) return;

    setError('');
    const linesToReturn = orderDetail.lines
      .map((line) => {
        const qty = lineQuantities[line.id] ?? 0;
        const max = Number(line.quantity);
        const effective = Math.min(max, Math.max(0, qty));
        return {
          orderLineId: line.id,
          quantity: String(effective),
        };
      })
      .filter((l) => Number(l.quantity) > 0);

    if (linesToReturn.length === 0) {
      setError('Please select at least one item quantity to return.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetchApiData<{ id: string }>('/admin/returns', {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          orderId: orderDetail.id,
          reasonCode,
          reasonText: reasonText.trim() || undefined,
          lines: linesToReturn,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setOpen(false);
      await onSuccess(res?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Customer Return.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      <SheetTrigger render={<Button className="gap-1.5" />}>
        <RotateCcw className="size-4" /> New Customer Return
      </SheetTrigger>
      <SheetContent side="right" className="gap-0 p-0 sm:max-w-2xl">
        <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
          <SheetTitle className="flex items-center gap-2 text-lg">
            <RotateCcw className="size-5 text-primary" /> Create Customer Return Request
          </SheetTitle>
          <SheetDescription>
            Register a return request from a customer. Authorization and reverse shipment are
            managed afterward.
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col text-xs">
          <SheetBody className="space-y-4 px-5 py-4">
            {error ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <p>{error}</p>
              </div>
            ) : null}
            {/* Step 1: Select Order */}
            {!initialOrderId ? (
              <div className="space-y-2">
                <Label className="text-xs font-medium">Select Order</Label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Search order # or customer name…"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    className="pl-8 text-base md:text-xs pointer-coarse:text-base h-8 md:h-8 pointer-coarse:h-9"
                  />
                </div>

                {ordersLoading ? (
                  <div className="flex items-center justify-center p-4 text-muted-foreground">
                    <Loader2 className="size-4 animate-spin mr-2" /> Loading orders…
                  </div>
                ) : filteredOrders.length > 0 ? (
                  <div className="max-h-36 overflow-y-auto rounded-lg border divide-y">
                    {filteredOrders.map((ord) => (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => handleOrderSelect(ord.id)}
                        className={`w-full text-left p-2.5 flex items-center justify-between text-xs transition-colors hover:bg-muted ${
                          selectedOrderId === ord.id
                            ? 'bg-primary/10 font-semibold text-primary'
                            : ''
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-medium">
                              #{ord.displayReference ?? ord.orderNumber}
                            </span>
                            {ord.deliveryStatus && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-muted font-mono uppercase text-muted-foreground">
                                {ord.deliveryStatus}
                              </span>
                            )}
                          </div>
                          <span className="text-muted-foreground text-[11px] block">
                            {ord.customerName || 'Guest'}
                            {ord.customerPhone ? ` · ${ord.customerPhone}` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {formatMoney(ord.total || ord.totalAmount || 0)}
                          </span>
                          <ChevronRight className="size-3 text-muted-foreground" />
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic py-1">
                    No orders found matching your search.
                  </p>
                )}
              </div>
            ) : null}

            {/* Reason Configuration */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="reasonSelect" className="text-xs font-medium">
                  Return Reason
                </Label>
                <NativeSelect
                  id="reasonSelect"
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                >
                  <NativeSelectOption value="CUSTOMER_CHANGED_MIND">
                    Customer Changed Mind
                  </NativeSelectOption>
                  <NativeSelectOption value="WRONG_ITEM_SENT">Wrong Item Sent</NativeSelectOption>
                  <NativeSelectOption value="WRONG_SIZE">Wrong Size / Fit Issue</NativeSelectOption>
                  <NativeSelectOption value="DAMAGED_ON_ARRIVAL">
                    Damaged on Arrival
                  </NativeSelectOption>
                  <NativeSelectOption value="DEFECTIVE_PRODUCT">
                    Defective / Quality Problem
                  </NativeSelectOption>
                  <NativeSelectOption value="QUALITY_NOT_EXPECTED">
                    Quality Below Expectation
                  </NativeSelectOption>
                  <NativeSelectOption value="OTHER">Other Reason</NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reasonNotes" className="text-xs font-medium">
                  Customer Context / Notes
                </Label>
                <Input
                  id="reasonNotes"
                  placeholder="e.g. Buyer requested size exchange for XL"
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                />
              </div>
            </div>

            {/* Order Lines Selection */}
            {detailLoading ? (
              <div className="flex items-center justify-center p-8 text-muted-foreground">
                <Loader2 className="size-4 animate-spin mr-2" /> Loading order items…
              </div>
            ) : orderDetail ? (
              <div className="space-y-2 pt-2 border-t">
                {orderDetail.deliveryStatus !== 'DELIVERED' && (
                  <div className="rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-xs text-warning flex items-start gap-2 mb-2">
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                    <p>
                      Order #{orderDetail.displayReference ?? orderDetail.orderNumber} has delivery
                      status <strong>{orderDetail.deliveryStatus || 'PENDING'}</strong>. Customer
                      returns require items to be delivered before physical return receipts can be
                      processed.
                    </p>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-foreground text-xs">
                    Select Items to Return for{' '}
                    {orderDetail.displayReference ?? orderDetail.orderNumber}
                  </h4>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="text-[11px] text-primary hover:underline font-medium"
                      onClick={() => {
                        const all: Record<string, number> = {};
                        orderDetail.lines.forEach((l) => {
                          all[l.id] = Number(l.quantity) || 1;
                        });
                        setLineQuantities(all);
                      }}
                    >
                      Return All
                    </button>
                    <span className="text-muted-foreground">•</span>
                    <button
                      type="button"
                      className="text-[11px] text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        const empty: Record<string, number> = {};
                        orderDetail.lines.forEach((l) => {
                          empty[l.id] = 0;
                        });
                        setLineQuantities(empty);
                      }}
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50 border-b">
                      <tr>
                        <th className="text-left font-medium p-2.5">Item / SKU</th>
                        <th className="text-center font-medium p-2.5">Purchased</th>
                        <th className="text-right font-medium p-2.5 w-28">Return Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {orderDetail.lines.map((line) => {
                        const maxQty = Number(line.quantity);
                        const currentVal = lineQuantities[line.id] ?? 0;

                        return (
                          <tr key={line.id} className="hover:bg-muted/20">
                            <td className="p-2.5">
                              <p className="font-medium text-foreground">{line.productTitle}</p>
                              <p className="text-[10px] font-mono text-muted-foreground">
                                {line.sku}
                              </p>
                            </td>
                            <td className="p-2.5 text-center font-semibold text-muted-foreground">
                              {maxQty}
                            </td>
                            <td className="p-2.5 text-right">
                              <Input
                                type="number"
                                min="0"
                                max={maxQty}
                                step="1"
                                value={currentVal}
                                onChange={(e) => {
                                  const val = Math.max(0, Math.min(maxQty, Number(e.target.value)));
                                  setLineQuantities((prev) => ({ ...prev, [line.id]: val }));
                                }}
                                className="w-20 text-right text-xs h-7 ml-auto"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </SheetBody>

          <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => lifecycle.handleOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !orderDetail} className="gap-1.5">
              {busy ? (
                <>
                  <Loader2 className="size-3.5 animate-spin mr-1" /> Submitting…
                </>
              ) : (
                'Create Return Request'
              )}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
