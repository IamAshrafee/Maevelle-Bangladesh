'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Loader2,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { fetchApiData } from '@/lib/api';

import { formatOrderDateTime, formatOrderMoney } from './order-formatters';
import { InfoHint } from './info-hint';

interface OrderRiskCardProps {
  readonly order: OrderWorkspaceDto;
  readonly onUpdated: () => void;
  readonly onOpenVerify: () => void;
}

export function OrderRiskCard({ order, onUpdated, onOpenVerify }: OrderRiskCardProps) {
  const [refreshing, setRefreshing] = useState(false);
  const { risk, verifications, permissions, capabilities } = order;
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';

  async function handleRefreshRisk() {
    setRefreshing(true);
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/risk-assessment/refresh`, {
        method: 'POST',
      });
      toast.add({ title: 'Risk assessment refreshed', type: 'success' });
      onUpdated();
    } catch (caught) {
      toast.add({
        title: 'Could not refresh risk assessment',
        description: caught instanceof Error ? caught.message : 'Please try again.',
        type: 'error',
      });
    } finally {
      setRefreshing(false);
    }
  }

  const level = risk?.overallRiskLevel ?? 'INSUFFICIENT_HISTORY';
  const toneClass =
    level === 'ELEVATED' || level === 'HIGH'
      ? 'border-destructive/35 bg-destructive/10 text-destructive'
      : level === 'MODERATE'
        ? 'border-warning/35 bg-warning/10 text-warning'
        : level === 'LOW'
          ? 'border-success/35 bg-success/10 text-success'
          : 'border-border bg-muted text-muted-foreground';

  const RiskIcon =
    level === 'ELEVATED' || level === 'HIGH' || level === 'MODERATE' ? ShieldAlert : ShieldCheck;

  return (
    <section
      id="section-risk"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="risk-heading"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
        <div className="flex items-center gap-2">
          <RiskIcon className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="risk-heading" className="text-sm font-semibold text-foreground">
            Risk & Verification
          </h2>
        </div>
        {permissions.canManageOrders ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh risk evaluation"
            disabled={refreshing}
            onClick={() => void handleRefreshRisk()}
          >
            {refreshing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
          </Button>
        ) : null}
      </div>

      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Badge variant="outline" className={`font-semibold ${toneClass}`}>
              {level.replaceAll('_', ' ')}
            </Badge>
            <InfoHint
              label="Risk evaluation meaning"
              text="Combines internal delivery/RTO history, duplicate open orders, and connected courier history. INSUFFICIENT_HISTORY means this customer has too few past deliveries to score."
            />
          </span>
          {risk?.recommendation ? (
            <span className="text-[11px] font-medium text-muted-foreground">
              {isPickup && risk.recommendation === 'VERIFY_BEFORE_DISPATCH'
                ? 'Verify before pickup handover'
                : risk.recommendation.replaceAll('_', ' ')}
            </span>
          ) : null}
        </div>

        {risk?.signals && risk.signals.length > 0 ? (
          <ul className="space-y-1.5 text-xs">
            {risk.signals.slice(0, 4).map((sig, idx) => (
              <li
                key={`${sig.code}-${idx}`}
                className="rounded-lg bg-muted/35 px-3 py-2 text-foreground"
              >
                <p className="font-medium">{sig.label}</p>
                {sig.detail ? (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{sig.detail}</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : risk ? (
          <p className="text-xs text-muted-foreground">
            {isPickup
              ? 'No unusual signals detected for this pickup order.'
              : 'No unusual courier or fraud signals detected.'}
          </p>
        ) : (
          <div className="space-y-2.5 rounded-xl border border-dashed border-border bg-muted/20 p-3 text-xs">
            <p className="text-muted-foreground">
              No risk check cached for this order yet. Run a quick check against internal RTO
              history, duplicate orders, and courier records.
            </p>
            {permissions.canManageOrders ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={refreshing}
                onClick={() => void handleRefreshRisk()}
              >
                {refreshing ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Run Risk Check
              </Button>
            ) : null}
          </div>
        )}

        {risk?.duplicateOrders && risk.duplicateOrders.length > 0 ? (
          <div className="space-y-1.5 rounded-xl border border-warning/35 bg-warning/10 p-3 text-xs">
            <p className="font-semibold text-foreground">
              Potential duplicate order{risk.duplicateOrders.length === 1 ? '' : 's'}
            </p>
            <ul className="space-y-1">
              {risk.duplicateOrders.slice(0, 3).map((dup) => (
                <li key={dup.orderId} className="flex items-center justify-between gap-2">
                  <Link
                    href={`/orders/${dup.orderId}`}
                    className="font-mono text-primary hover:underline"
                  >
                    {dup.displayReference ?? dup.orderNumber}
                  </Link>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {formatOrderMoney(dup.totalAmount, order.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Verification history */}
        <div className="space-y-2.5 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Verifications ({verifications.length})
            </p>
            {permissions.canManageOrders && capabilities.canRecordVerification ? (
              <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={onOpenVerify}>
                <PhoneCall className="mr-1 size-3" aria-hidden="true" />
                Log Attempt
              </Button>
            ) : null}
          </div>

          {verifications.length > 0 ? (
            <ul className="space-y-2 text-xs">
              {verifications.slice(0, 4).map((v) => (
                <li
                  key={v.id}
                  className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 space-y-0.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                      {v.outcome === 'CONFIRMED' ? (
                        <CheckCircle2 className="size-3 text-success" aria-hidden="true" />
                      ) : null}
                      {v.verificationType.replaceAll('_', ' ')} ·{' '}
                      {v.outcome.replaceAll('_', ' ')}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                      {formatOrderDateTime(v.createdAt)}
                    </span>
                  </div>
                  {v.actorName ? (
                    <p className="text-[11px] text-muted-foreground">By {v.actorName}</p>
                  ) : null}
                  {v.notes ? <p className="text-muted-foreground">{v.notes}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs italic text-muted-foreground">
              No verification attempts logged yet.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
