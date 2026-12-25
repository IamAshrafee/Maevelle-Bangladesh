'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import {
  AlertCircleIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  MapPinIcon,
  RefreshCwIcon,
  TruckIcon,
} from '@/components/ui/icons';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { copyTextToClipboard } from '@/lib/browser/clipboard';
import { CopyOrderButton } from './copy-order-button';
import {
  formatTrackingDate,
  formatTrackingDateTime,
  formatTrackingQuantity,
  type ConsignmentData,
  type ConsignmentShipment,
  type ConsignmentTone,
} from '../types';

export interface OrderTrackActiveConsignmentProps {
  readonly consignment: ConsignmentData;
  readonly isRefreshing?: boolean;
  readonly onRefresh?: () => void;
  readonly onTrackAnother?: () => void;
}

const TONE_BADGE: Record<ConsignmentTone, string> = {
  neutral: 'border-border-subtle bg-surface-container-low text-on-surface',
  brand: 'border-primary/25 bg-primary-subtle text-primary',
  success: 'border-success/25 bg-success/10 text-success',
  warning: 'border-warning/30 bg-warning/10 text-on-surface',
  danger: 'border-error/25 bg-error-container text-on-error-container',
};

function CopyWaybillButton({ value }: { readonly value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopied(true);
      showStorefrontToast({ message: 'Tracking number copied', icon: 'check' });
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      showStorefrontToast({
        message: 'Could not copy automatically. Select and copy the tracking number.',
        icon: 'alert',
        tone: 'danger',
      });
    }
  };

  return (
    <button
      aria-label={copied ? 'Tracking number copied' : `Copy tracking number ${value}`}
      className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-primary transition-colors hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      onClick={() => void handleCopy()}
      title="Copy tracking number"
      type="button"
    >
      {copied ? <CheckIcon className="text-success" size={14} /> : <CopyIcon size={14} />}
    </button>
  );
}

function ShipmentCard({
  shipment,
  index,
  total,
}: {
  readonly shipment: ConsignmentShipment;
  readonly index: number;
  readonly total: number;
}) {
  return (
    <article className="rounded-xl border border-border-subtle bg-surface-container-low/65 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-caption font-semibold tracking-wider text-on-surface-variant uppercase">
            {total > 1 ? `Shipment ${index + 1} of ${total}` : 'Shipment'} ·{' '}
            <span className="font-mono tabular-nums">{shipment.deliveryNumber}</span>
          </p>
          <p className="mt-0.5 text-body-sm font-semibold text-on-surface">
            {shipment.statusLabel}
          </p>
        </div>
        {shipment.trackingUrl ? (
          <a
            className="inline-flex min-h-9 items-center justify-center rounded-full border border-primary/30 bg-surface-container-lowest px-3.5 text-caption font-semibold text-primary transition-colors hover:border-primary hover:bg-primary-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={shipment.trackingUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            Track with courier
          </a>
        ) : null}
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-lg bg-surface-container-lowest p-3">
          <dt className="text-caption text-on-surface-variant">Courier</dt>
          <dd className="mt-0.5 text-body-sm font-semibold text-on-surface">
            {shipment.carrierName}
          </dd>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-3">
          <dt className="text-caption text-on-surface-variant">Tracking reference</dt>
          <dd className="mt-0.5 flex items-center justify-between gap-1.5">
            <span className="truncate font-mono text-body-sm font-medium text-on-surface tabular-nums">
              {shipment.trackingWaybill ?? 'Not assigned yet'}
            </span>
            {shipment.trackingWaybill ? (
              <CopyWaybillButton value={shipment.trackingWaybill} />
            ) : null}
          </dd>
        </div>
      </dl>

      {(shipment.handedOverAt || shipment.estimatedDeliveryAt || shipment.deliveredAt) && (
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-caption text-on-surface-variant">
          {shipment.handedOverAt ? (
            <span>
              Dispatched:{' '}
              <strong className="font-semibold text-on-surface">
                {formatTrackingDateTime(shipment.handedOverAt)}
              </strong>
            </span>
          ) : null}
          {!shipment.deliveredAt && shipment.estimatedDeliveryAt ? (
            <span>
              Est. arrival:{' '}
              <strong className="font-semibold text-on-surface">
                {formatTrackingDate(shipment.estimatedDeliveryAt)}
              </strong>
            </span>
          ) : null}
          {shipment.deliveredAt ? (
            <span>
              Delivered:{' '}
              <strong className="font-semibold text-success">
                {formatTrackingDateTime(shipment.deliveredAt)}
              </strong>
            </span>
          ) : null}
        </div>
      )}

      {shipment.items.length > 0 ? (
        <ul className="mt-3 space-y-1 border-t border-border-subtle/80 pt-3 text-caption text-on-surface-variant">
          {shipment.items.map((item, idx) => (
            <li className="flex items-center justify-between gap-2" key={`${item.sku}-${idx}`}>
              <span className="min-w-0 truncate text-on-surface">
                {item.productTitle}
                {item.variantTitle ? ` · ${item.variantTitle}` : ''}
              </span>
              <span className="shrink-0 font-mono tabular-nums">
                × {formatTrackingQuantity(item.quantity)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {shipment.attempts.some((a) => a.nextAttemptAt) ? (
        <div className="mt-3 rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-caption text-on-surface">
          {shipment.attempts
            .filter((a) => a.nextAttemptAt)
            .slice(-1)
            .map((a) => (
              <p key={a.attemptNumber}>
                Next delivery attempt scheduled around{' '}
                <strong>{formatTrackingDateTime(a.nextAttemptAt!)}</strong>.
              </p>
            ))}
        </div>
      ) : null}
    </article>
  );
}

export function OrderTrackActiveConsignment({
  consignment,
  isRefreshing = false,
  onRefresh,
  onTrackAnother,
}: OrderTrackActiveConsignmentProps) {
  const isCancelled = consignment.orderStatus === 'CANCELLED';
  const isOnHold = consignment.orderStatus === 'ON_HOLD';

  return (
    <section
      aria-label="Order tracking status"
      className="flex w-full flex-col gap-5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 shadow-xs sm:p-6"
      id="status-card"
      tabIndex={-1}
    >
      {/* Top Status Header */}
      <div className="flex flex-col gap-3 border-b border-border-subtle pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <CopyOrderButton orderNumber={consignment.orderNumber} />
            <span
              className={cx(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-caption font-semibold',
                TONE_BADGE[consignment.statusTone],
              )}
            >
              {consignment.isPulseActive ? (
                <span className="size-1.5 rounded-full bg-current animate-pulse" />
              ) : null}
              <span>{consignment.statusBadgeText}</span>
            </span>
          </div>
          <p className="text-caption text-on-surface-variant">
            Placed {consignment.placedAtFormatted}
            {consignment.deliveryAddress ? (
              <>
                {' '}
                · <MapPinIcon aria-hidden="true" className="inline -mt-0.5" size={12} />{' '}
                {consignment.deliveryAddress}
              </>
            ) : null}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onRefresh ? (
            <Button
              disabled={isRefreshing}
              onClick={onRefresh}
              size="sm"
              variant="outline"
            >
              <RefreshCwIcon
                aria-hidden="true"
                {...(isRefreshing ? { className: 'animate-spin' } : {})}
                size={14}
              />
              <span>{isRefreshing ? 'Refreshing…' : 'Refresh'}</span>
            </Button>
          ) : null}
          {onTrackAnother ? (
            <Button onClick={onTrackAnother} size="sm" variant="ghost">
              Track another
            </Button>
          ) : null}
        </div>
      </div>

      {/* Special State Banner or Progress Stepper */}
      {isCancelled ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-error/25 bg-error-container/60 p-3.5 text-body-sm text-on-error-container">
          <AlertCircleIcon aria-hidden="true" className="mt-0.5 shrink-0 text-error" size={18} />
          <div>
            <p className="font-semibold">Order cancelled</p>
            <p className="mt-0.5 text-caption opacity-90">
              This order has been cancelled and will not be shipped. Contact support if you need
              assistance.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {isOnHold ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-caption text-on-surface">
              <AlertCircleIcon
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-warning"
                size={15}
              />
              <span>
                This order is currently on hold while our team reviews a detail. Contact support if
                you have questions.
              </span>
            </div>
          ) : null}

          <ol
            aria-label="Order progress"
            className="grid grid-cols-4 gap-1.5 sm:gap-2"
          >
            {consignment.progressStages.map((stage, index) => {
              const completed = stage.state === 'completed';
              const current = stage.state === 'current';
              return (
                <li className="flex min-w-0 flex-col gap-1.5" key={stage.key}>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cx(
                        'flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-colors',
                        completed
                          ? 'bg-primary text-white'
                          : current
                            ? 'bg-primary-subtle text-primary ring-2 ring-primary/30'
                            : 'bg-surface-container-high text-on-surface-variant',
                      )}
                    >
                      {completed ? <CheckIcon size={12} strokeWidth="2.5" /> : index + 1}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cx(
                        'h-0.5 flex-1 rounded-full',
                        completed ? 'bg-primary' : 'bg-surface-container-high',
                      )}
                    />
                  </div>
                  <span
                    className={cx(
                      'truncate text-[11px] sm:text-caption',
                      current || completed
                        ? 'font-semibold text-on-surface'
                        : 'text-on-surface-variant',
                    )}
                  >
                    {stage.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* Key Highlights */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
        <div className="rounded-xl border border-border-subtle/80 bg-surface-container-low p-3.5">
          <span className="flex items-center gap-1.5 text-caption font-medium text-on-surface-variant">
            <ClockIcon aria-hidden="true" className="text-primary shrink-0" size={14} />
            Delivery status
          </span>
          <p className="mt-1.5 font-serif text-base font-semibold text-on-surface">
            {consignment.estimatedArrivalTitle}
          </p>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            {consignment.estimatedArrivalSubtitle}
          </p>
        </div>

        <div className="rounded-xl border border-border-subtle/80 bg-surface-container-low p-3.5">
          <span className="flex items-center gap-1.5 text-caption font-medium text-on-surface-variant">
            <TruckIcon aria-hidden="true" className="text-primary shrink-0" size={14} />
            Courier &amp; waybill
          </span>
          <p className="mt-1.5 truncate text-body-sm font-semibold text-on-surface">
            {consignment.carrierName}
          </p>
          <div className="mt-0.5 flex items-center gap-1">
            <span className="truncate font-mono text-caption text-on-surface-variant tabular-nums">
              {consignment.trackingWaybill}
            </span>
            {consignment.trackingWaybill !== 'Tracking unavailable' ? (
              <CopyWaybillButton value={consignment.trackingWaybill} />
            ) : null}
          </div>
        </div>
      </div>

      {/* Shipments */}
      <div className="space-y-3 border-t border-border-subtle pt-4">
        <h3 className="text-body-sm font-semibold text-on-surface">
          {consignment.shipments.length > 1 ? 'Shipments' : 'Shipping details'}
        </h3>
        {consignment.shipments.length > 0 ? (
          <div className="flex flex-col gap-3">
            {consignment.shipments.map((shipment, idx) => (
              <ShipmentCard
                index={idx}
                key={shipment.deliveryNumber}
                shipment={shipment}
                total={consignment.shipments.length}
              />
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border-strong bg-surface-container-low/50 p-3.5 text-body-sm text-on-surface-variant">
            {isCancelled
              ? 'This order was cancelled before a parcel was dispatched.'
              : 'Your parcel has not been handed to a courier yet. Tracking updates will appear here once dispatched.'}
          </p>
        )}
      </div>

      {/* Journey Timeline */}
      <div className="space-y-4 border-t border-border-subtle pt-4">
        <h3 className="text-body-sm font-semibold text-on-surface">Order updates</h3>
        <ol className="relative space-y-5 pl-6">
          <div
            aria-hidden="true"
            className="absolute bottom-2 left-[9px] top-2 w-px bg-border-subtle"
          />
          {consignment.timeline.map((step) => {
            const isActive = step.status === 'active';
            const isIssue = step.status === 'issue';
            return (
              <li className="relative flex flex-col gap-0.5" key={step.key}>
                <span
                  aria-hidden="true"
                  className={cx(
                    'absolute -left-6 top-0.5 flex size-5 items-center justify-center rounded-full',
                    isIssue
                      ? 'bg-error text-white'
                      : isActive
                        ? 'bg-primary text-white ring-4 ring-primary-subtle'
                        : 'bg-surface-container-high text-primary',
                  )}
                >
                  {isIssue ? (
                    <AlertCircleIcon size={11} />
                  ) : isActive ? (
                    <span className="size-1.5 rounded-full bg-white" />
                  ) : (
                    <CheckIcon size={11} strokeWidth="2.5" />
                  )}
                </span>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p
                    className={cx(
                      'text-body-sm font-semibold',
                      isIssue
                        ? 'text-error'
                        : isActive
                          ? 'text-primary'
                          : 'text-on-surface',
                    )}
                  >
                    {step.title}
                  </p>
                  <time
                    className="shrink-0 font-mono text-caption text-on-surface-variant tabular-nums"
                    dateTime={step.occurredAt}
                  >
                    {step.timestamp}
                  </time>
                </div>
                {step.description ? (
                  <p className="text-caption leading-relaxed text-on-surface-variant">
                    {step.description}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
