'use client';

import { useEffect, useRef, useState } from 'react';
import type {
  ShopperReturnEligibilityDto,
  ShopperReturnReasonCode,
  ShopperReturnResolution,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Notice } from '@/components/ui/notice';
import { Select } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/selection-control';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { Textarea } from '@/components/ui/textarea';
import { ShoppingBagIcon } from '@/components/ui/icons';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { formatOrderDate } from '../orders/order-api';
import {
  returnReasonOptions,
  returnResolutionOptions,
  submitShopperReturnRequest,
} from './shopper-return-api';

interface LineSelection {
  selected: boolean;
  quantity: number;
  requestedVariantId: string;
}

export function ReturnRequestDialog({
  open,
  orderId,
  orderLabel,
  partition,
  eligibility,
  isGift = false,
  onClose,
  onSubmitted,
  onConflict,
}: {
  readonly open: boolean;
  readonly orderId: string;
  readonly orderLabel: string;
  readonly partition: string;
  readonly eligibility: ShopperReturnEligibilityDto;
  readonly isGift?: boolean;
  readonly onClose: () => void;
  readonly onSubmitted: (returnNumber: string) => void;
  readonly onConflict?: () => void;
}) {
  const idempotencyKeyRef = useRef<string>('');
  const [reasonCode, setReasonCode] = useState<ShopperReturnReasonCode>('WRONG_SIZE');
  const [resolution, setResolution] = useState<ShopperReturnResolution>('EXCHANGE');
  const [customerNote, setCustomerNote] = useState('');
  const [selections, setSelections] = useState<Record<string, LineSelection>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    idempotencyKeyRef.current = crypto.randomUUID();
    setError('');
    setCustomerNote('');
    setReasonCode('WRONG_SIZE');
    setResolution('EXCHANGE');
    const initial: Record<string, LineSelection> = {};
    const eligibleLines = eligibility.lines.filter((line) => line.eligibleQuantity > 0);
    for (const line of eligibleLines) {
      initial[line.orderLineId] = {
        selected: eligibleLines.length === 1,
        quantity: 1,
        requestedVariantId: '',
      };
    }
    setSelections(initial);
  }, [eligibility.lines, open]);

  const eligibleLines = eligibility.lines.filter((line) => line.eligibleQuantity > 0);
  const chosenLines = eligibleLines.filter((line) => selections[line.orderLineId]?.selected);

  async function handleSubmit() {
    if (submitting) return;
    setError('');
    if (chosenLines.length === 0) {
      setError('Select at least one delivered item to return or exchange.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await submitShopperReturnRequest(
        partition,
        {
          orderId,
          reasonCode,
          preferredResolution: resolution,
          customerNote: customerNote.trim() || null,
          lines: chosenLines.map((line) => {
            const sel = selections[line.orderLineId]!;
            return {
              orderLineId: line.orderLineId,
              quantity: Math.min(Math.max(1, sel.quantity), line.eligibleQuantity),
              ...(resolution === 'EXCHANGE' && sel.requestedVariantId
                ? { requestedVariantId: sel.requestedVariantId }
                : {}),
            };
          }),
        },
        idempotencyKeyRef.current || crypto.randomUUID(),
      );
      onSubmitted(response.returnNumber);
    } catch (cause) {
      if (cause instanceof StorefrontClientApiError && cause.status === 409) {
        onConflict?.();
      }
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : 'Could not submit your request right now. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={submitting ? () => undefined : onClose}
      title="Request return / exchange"
      description={`Order ${orderLabel}${
        eligibility.windowEndsAt
          ? ` · Return window ends ${formatOrderDate(eligibility.windowEndsAt)}`
          : ''
      }`}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            disabled={submitting}
            onClick={onClose}
            className="rounded-full"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            loading={submitting}
            disabled={submitting || chosenLines.length === 0}
            onClick={() => void handleSubmit()}
            className="rounded-full"
          >
            Submit request
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {error && (
          <Notice role="alert" variant="danger">
            {error}
          </Notice>
        )}

        {isGift && (
          <Notice variant="warning" title="Gift order pickup reminder">
            This was a gift order — confirm pickup details with the recipient and include any
            coordination instructions in the note below.
          </Notice>
        )}

        <div className="space-y-2.5">
          <p className="text-label-md font-semibold text-on-surface">1. Select delivered items</p>
          <ul className="space-y-2.5">
            {eligibleLines.map((line) => {
              const sel = selections[line.orderLineId] ?? {
                selected: false,
                quantity: 1,
                requestedVariantId: '',
              };
              return (
                <li
                  key={line.orderLineId}
                  className="space-y-3 rounded-2xl border border-border-subtle bg-surface-container-low/40 p-3"
                >
                  <div className="flex items-start gap-3">
                    <Checkbox
                      checked={sel.selected}
                      id={`return-line-${line.orderLineId}`}
                      label={line.title}
                      description={`${line.variantLabel ? `${line.variantLabel} · ` : ''}${line.eligibleQuantity} eligible`}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelections((prev) => ({
                          ...prev,
                          [line.orderLineId]: { ...sel, selected: checked },
                        }));
                      }}
                    />
                    <div className="ml-auto size-12 shrink-0 overflow-hidden rounded-xl border border-border-subtle bg-surface-container-lowest">
                      {line.thumbnailUrl ? (
                        <StorefrontImage
                          alt={line.title}
                          className="size-full object-cover"
                          height={48}
                          src={line.thumbnailUrl}
                          width={48}
                        />
                      ) : (
                        <div className="flex size-full items-center justify-center text-on-surface-variant/60">
                          <ShoppingBagIcon size={16} />
                        </div>
                      )}
                    </div>
                  </div>

                  {sel.selected && (
                    <div className="grid gap-3 border-t border-border-subtle pt-3 sm:grid-cols-2">
                      {line.eligibleQuantity > 1 && (
                        <Field id={`return-qty-${line.orderLineId}`} label="Quantity">
                          <Select
                            id={`return-qty-${line.orderLineId}`}
                            value={String(sel.quantity)}
                            onChange={(event) => {
                              const nextQty = Math.max(1, Number(event.target.value) || 1);
                              setSelections((prev) => ({
                                ...prev,
                                [line.orderLineId]: { ...sel, quantity: nextQty },
                              }));
                            }}
                          >
                            {Array.from({ length: line.eligibleQuantity }, (_, idx) => idx + 1).map(
                              (qty) => (
                                <option key={qty} value={String(qty)}>
                                  {qty}
                                </option>
                              ),
                            )}
                          </Select>
                        </Field>
                      )}

                      {resolution === 'EXCHANGE' && line.exchangeOptions.length > 0 && (
                        <Field
                          id={`return-variant-${line.orderLineId}`}
                          label="Preferred replacement"
                          optional
                        >
                          <Select
                            id={`return-variant-${line.orderLineId}`}
                            value={sel.requestedVariantId}
                            onChange={(event) => {
                              setSelections((prev) => ({
                                ...prev,
                                [line.orderLineId]: {
                                  ...sel,
                                  requestedVariantId: event.target.value,
                                },
                              }));
                            }}
                          >
                            <option value="">Choose replacement option…</option>
                            {line.exchangeOptions.map((option) => (
                              <option
                                key={option.variantId}
                                disabled={!option.inStock}
                                value={option.variantId}
                              >
                                {option.label}
                                {option.inStock ? '' : ' (Out of stock)'}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="return-reason" label="2. Reason" required>
            <Select
              id="return-reason"
              value={reasonCode}
              onChange={(event) => {
                const nextReason = event.target.value as ShopperReturnReasonCode;
                setReasonCode(nextReason);
                // Clear pre-selected replacement size when switching away from size issue (#6).
                if (nextReason !== 'WRONG_SIZE') {
                  setSelections((prev) => {
                    const updated: Record<string, LineSelection> = {};
                    for (const [k, v] of Object.entries(prev)) {
                      updated[k] = { ...v, requestedVariantId: '' };
                    }
                    return updated;
                  });
                }
              }}
            >
              {returnReasonOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field id="return-resolution" label="3. Preferred resolution" required>
            <Select
              id="return-resolution"
              value={resolution}
              onChange={(event) => setResolution(event.target.value as ShopperReturnResolution)}
            >
              {returnResolutionOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field
          id="return-customer-note"
          label="Additional details"
          optional
          hint={`${customerNote.length}/1000`}
        >
          <Textarea
            id="return-customer-note"
            maxLength={1000}
            placeholder="Share fit feedback, damage details, or preferred pickup time."
            rows={3}
            value={customerNote}
            onChange={(event) => setCustomerNote(event.target.value)}
          />
        </Field>

        <p className="text-caption leading-relaxed text-on-surface-variant">
          Our team will review your request and share pickup or courier instructions. You can cancel
          a request anytime before it is approved.
        </p>
      </div>
    </ModalDialog>
  );
}
