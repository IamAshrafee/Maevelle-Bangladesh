'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  ChangeCheckoutOrderPauseDto,
  CheckoutAreaDiagnosticDto,
  CheckoutMethodDiagnosticDto,
  CheckoutOrderControlDto,
  CheckoutPlacementMethod,
  CheckoutReadinessDiagnosticsDto,
} from '@maevelle/contracts';
import { useAdminContext } from '@/components/admin-capabilities';
import { SettingsCard } from '@/components/settings/settings-card';
import { StatusBadge } from '@/components/status-badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest, ApiRequestError, fetchApiData } from '@/lib/api';

const path = '/admin/settings/checkout';

const paymentMethodLabels: Record<CheckoutPlacementMethod, string> = {
  COD: 'Cash on Delivery (COD)',
  BKASH_MANUAL: 'bKash (Manual)',
  NAGAD_MANUAL: 'Nagad (Manual)',
};

const policyStatusCopy: Record<
  CheckoutReadinessDiagnosticsDto['policy']['status'],
  { readonly label: string; readonly tone: 'success' | 'danger' | 'warning'; readonly detail: string }
> = {
  ACTIVE: {
    label: 'Active',
    tone: 'success',
    detail: 'Checkout purchase policy is valid and within its effective window.',
  },
  MISSING: {
    label: 'Missing',
    tone: 'danger',
    detail: 'Set CHECKOUT_PURCHASE_POLICY in the API environment and restart the API.',
  },
  INVALID_JSON: {
    label: 'Invalid JSON',
    tone: 'danger',
    detail: 'CHECKOUT_PURCHASE_POLICY could not be parsed as valid JSON.',
  },
  INVALID_SCHEMA: {
    label: 'Invalid schema',
    tone: 'danger',
    detail: 'CHECKOUT_PURCHASE_POLICY is missing valid effectiveFrom or expiresAt timestamps.',
  },
  CODE_MISMATCH: {
    label: 'Code mismatch',
    tone: 'danger',
    detail: 'Policy storefrontOrganizationCode does not match the running API storefront code.',
  },
  ORG_MISMATCH: {
    label: 'Org mismatch',
    tone: 'danger',
    detail: 'Policy organizationId does not match this organization.',
  },
  EXPIRED: {
    label: 'Expired',
    tone: 'danger',
    detail: 'The policy expiry date has passed. Update expiresAt and restart the API.',
  },
  NOT_YET_EFFECTIVE: {
    label: 'Not yet active',
    tone: 'warning',
    detail: 'The policy effectiveFrom date is in the future.',
  },
  NO_METHODS: {
    label: 'No methods',
    tone: 'danger',
    detail: 'No payment method in the policy matches any delivery rule.',
  },
};

const homeDeliveryStatusCopy: Record<
  CheckoutReadinessDiagnosticsDto['homeDelivery']['status'],
  { readonly label: string; readonly tone: 'success' | 'danger' | 'warning'; readonly detail: string }
> = {
  ACTIVE: {
    label: 'Active',
    tone: 'success',
    detail: 'HOME_DELIVERY is active and visible to storefront customers.',
  },
  MISSING: {
    label: 'Missing',
    tone: 'danger',
    detail: 'This organization has no HOME_DELIVERY method record yet.',
  },
  DISABLED: {
    label: 'Disabled',
    tone: 'danger',
    detail: 'HOME_DELIVERY exists but is currently disabled.',
  },
  HIDDEN: {
    label: 'Hidden',
    tone: 'warning',
    detail: 'HOME_DELIVERY is active but hidden from storefront customers.',
  },
};

function formatBdtAmount(amount: string): string {
  const num = Number(amount);
  if (!Number.isFinite(num)) return amount;
  return `৳${num.toLocaleString('en-BD', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatExpiry(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function areaDiagnosticMeta(
  area: CheckoutAreaDiagnosticDto,
  policyActive: boolean,
): { readonly label: string; readonly tone: 'success' | 'danger' | 'warning'; readonly detail: string } {
  switch (area.status) {
    case 'READY':
      return policyActive
        ? {
            label: 'Ready',
            tone: 'success',
            detail: 'Winning active rule is verified and matched by policy.',
          }
        : {
            label: 'Waiting',
            tone: 'warning',
            detail: 'Rule is verified; waiting for an active Checkout policy.',
          };
    case 'MISSING_RULE':
      return {
        label: 'Missing',
        tone: 'danger',
        detail: 'No active BDT delivery pricing rule covers this area.',
      };
    case 'UNVERIFIED_RULE':
      return {
        label: 'Blocked',
        tone: 'danger',
        detail: area.shadowedByUnverifiedRule
          ? `Highest-priority active rule "${area.shadowedByUnverifiedRule}" is unverified and shadows other rates. Deactivate it or lower its priority.`
          : 'The winning active rule is unverified for storefront checkout.',
      };
    case 'DELIVERY_METHOD_MISSING':
      return {
        label: 'Blocked',
        tone: 'warning',
        detail: 'Enable Home Delivery above to activate this rate at checkout.',
      };
    case 'POLICY_MISMATCH':
      return {
        label: 'Mismatch',
        tone: 'danger',
        detail: 'Rule ID or revision does not match deliveryRules in CHECKOUT_PURCHASE_POLICY.',
      };
  }
}

function paymentDiagnosticMeta(method: CheckoutMethodDiagnosticDto): {
  readonly label: string;
  readonly tone: 'success' | 'danger' | 'warning' | 'neutral';
  readonly detail: string;
} {
  switch (method.reason) {
    case 'READY':
      return { label: 'Ready', tone: 'success', detail: 'Available at storefront checkout.' };
    case 'NOT_IN_POLICY':
      return {
        label: 'Not in policy',
        tone: 'neutral',
        detail: 'Not included in the current Checkout policy.',
      };
    case 'DISABLED':
      return {
        label: 'Disabled',
        tone: 'warning',
        detail: 'In policy, but turned off in Payment setup.',
      };
    case 'NO_MATCHING_AREA':
      return {
        label: 'No area',
        tone: 'warning',
        detail: 'In policy, but no ready delivery area allows this payment method.',
      };
    case 'SETUP_REQUIRED':
      return {
        label: 'Setup needed',
        tone: 'danger',
        detail: 'Configuration or approval details are incomplete or out of sync.',
      };
  }
}

function GateIcon({ tone }: { readonly tone: 'success' | 'warning' | 'danger' }) {
  if (tone === 'success') return <CheckCircle2 className="size-4 shrink-0 text-success mt-0.5" />;
  if (tone === 'warning') return <AlertTriangle className="size-4 shrink-0 text-warning mt-0.5" />;
  return <XCircle className="size-4 shrink-0 text-destructive mt-0.5" />;
}

function ReadinessRow({
  tone,
  title,
  badge,
  action,
  children,
}: {
  readonly tone: 'success' | 'warning' | 'danger';
  readonly title: string;
  readonly badge: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <GateIcon tone={tone} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium text-foreground">{title}</h3>
            {badge}
          </div>
          {children}
        </div>
      </div>
      {action && <div className="pl-7 sm:pl-0 shrink-0">{action}</div>}
    </div>
  );
}

export function CheckoutControlPanel() {
  const { actorId, organizationId, isOwner } = useAdminContext();
  if (!organizationId) return null;

  if (!isOwner) {
    return (
      <SettingsCard
        title="Storefront Order Controls"
        description="Operational release controls for storefront orders."
      >
        <div className="space-y-4 py-2">
          <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-xs text-warning-foreground">
            <ShieldAlert className="size-4 shrink-0 text-warning mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">Organization Owner Access Required</p>
              <p className="text-muted-foreground">
                Emergency pause and resume controls for storefront customer checkout are restricted
                to Organization Owners. Administrative operators can review serviceability, delivery
                pricing, and payment accounts below.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/orders/delivery-pricing"
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'gap-1.5' })}
            >
              <ExternalLink className="size-3.5" />
              Delivery Pricing Rules
            </Link>
            <Link
              href="/payments?tab=settings&subtab=wallets"
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'gap-1.5' })}
            >
              <ExternalLink className="size-3.5" />
              Receiving Wallets
            </Link>
          </div>
        </div>
      </SettingsCard>
    );
  }

  return <CheckoutControl key={`${actorId}:${organizationId}`} organizationId={organizationId} />;
}

function CheckoutControl({ organizationId }: { organizationId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [control, setControl] = useState<CheckoutOrderControlDto>();
  const [diagnostics, setDiagnostics] = useState<CheckoutReadinessDiagnosticsDto>();
  const [loadError, setLoadError] = useState('');
  const [diagnosticsError, setDiagnosticsError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [enablingHomeDelivery, setEnablingHomeDelivery] = useState(false);
  const [homeDeliveryMessage, setHomeDeliveryMessage] = useState('');
  const [homeDeliveryError, setHomeDeliveryError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const reload = useCallback(() => {
    setLoadError('');
    setDiagnosticsError('');
    setRefreshing(true);
    setAttempt((previous) => previous + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const headers = { 'x-organization-id': organizationId };

    const controlPromise = fetchApiData<CheckoutOrderControlDto>(path, {
      headers,
      signal: controller.signal,
    })
      .then((status) => {
        if (!status) throw new Error('Checkout status was unavailable.');
        if (!controller.signal.aborted) {
          setControl(status);
          setLoadError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError('Could not check Checkout status.');
      });

    const diagnosticsPromise = fetchApiData<CheckoutReadinessDiagnosticsDto>(
      `${path}/diagnostics`,
      { headers, signal: controller.signal },
    )
      .then((data) => {
        if (!data) throw new Error('Checkout diagnostics were unavailable.');
        if (!controller.signal.aborted) {
          setDiagnostics(data);
          setDiagnosticsError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setDiagnosticsError('Could not load launch readiness diagnostics.');
      });

    void Promise.allSettled([controlPromise, diagnosticsPromise]).finally(() => {
      if (!controller.signal.aborted) setRefreshing(false);
    });

    return () => controller.abort();
  }, [organizationId, attempt]);

  async function handleEnableHomeDelivery() {
    if (enablingHomeDelivery) return;
    setEnablingHomeDelivery(true);
    setHomeDeliveryError('');
    setHomeDeliveryMessage('');
    try {
      await apiRequest<void>(`${path}/home-delivery/enable`, {
        method: 'POST',
        headers: { 'x-organization-id': organizationId },
      });
      setHomeDeliveryMessage('Home Delivery enabled and set visible for storefront checkout.');
      reload();
    } catch (error) {
      setHomeDeliveryError(
        error instanceof ApiRequestError
          ? error.message
          : 'Could not enable Home Delivery. Check server logs and try again.',
      );
    } finally {
      setEnablingHomeDelivery(false);
    }
  }

  const canChange = control && (!control.paused || control.releaseStatus === 'READY');
  const action = control?.paused ? 'resume' : 'pause';

  async function changeOrders(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canChange || saving || !reason.trim()) return;

    setSaving(true);
    setSaveError('');
    try {
      const body: ChangeCheckoutOrderPauseDto = { reason: reason.trim() };
      const status = await fetchApiData<CheckoutOrderControlDto>(`${path}/${action}`, {
        method: 'POST',
        headers: { 'x-organization-id': organizationId },
        body: JSON.stringify(body),
      });
      if (!status || status.paused !== (action === 'pause'))
        throw new Error('Change was not confirmed.');
      setControl(status);
      setReason('');
      reload();
    } catch {
      setSaveError('The change could not be confirmed. Check the current status before retrying.');
      setControl(undefined);
      setAttempt((previous) => previous + 1);
    } finally {
      setSaving(false);
    }
  }

  const policyActive = diagnostics?.policy.status === 'ACTIVE';
  const policyMeta = diagnostics ? policyStatusCopy[diagnostics.policy.status] : undefined;
  const homeDeliveryMeta = diagnostics
    ? homeDeliveryStatusCopy[diagnostics.homeDelivery.status]
    : undefined;
  const areaMetas = diagnostics
    ? diagnostics.areas.map((area) => ({ area, meta: areaDiagnosticMeta(area, policyActive) }))
    : [];
  const areasTone: 'success' | 'warning' | 'danger' = areaMetas.some(
    (entry) => entry.meta.tone === 'danger',
  )
    ? 'danger'
    : areaMetas.some((entry) => entry.area.status === 'READY') &&
        areaMetas.every((entry) => entry.meta.tone === 'success')
      ? 'success'
      : 'warning';
  const readyPaymentCount = diagnostics
    ? diagnostics.paymentMethods.filter((method) => method.ready).length
    : 0;
  const paymentsTone: 'success' | 'warning' | 'danger' =
    readyPaymentCount > 0
      ? 'success'
      : diagnostics?.paymentMethods.some((method) => method.reason === 'SETUP_REQUIRED')
        ? 'danger'
        : 'warning';
  const passingCount =
    (policyActive ? 1 : 0) +
    (diagnostics?.homeDelivery.status === 'ACTIVE' ? 1 : 0) +
    (areaMetas.some((entry) => entry.area.status === 'READY' && policyActive) ? 1 : 0) +
    (readyPaymentCount > 0 ? 1 : 0);

  return (
    <div className="space-y-6">
      <SettingsCard
        title="Launch readiness"
        description="Every check below must pass before customers can place orders in storefront Checkout."
        badge={
          diagnostics && (
            <StatusBadge
              status={diagnostics.releaseStatus === 'READY' ? 'READY' : `${passingCount}/4 ready`}
              tone={diagnostics.releaseStatus === 'READY' ? 'success' : 'danger'}
            />
          )
        }
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={reload}
            className="gap-1.5"
          >
            <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} />
            Refresh
          </Button>
        }
      >
        {diagnosticsError ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">
              {diagnosticsError}
            </p>
            <p className="text-xs text-muted-foreground">
              If you just pulled or updated the API code, restart the API server so the diagnostics
              endpoint is loaded.
            </p>
          </div>
        ) : !diagnostics ? (
          <p role="status" className="text-sm text-muted-foreground">
            Checking Checkout launch readiness…
          </p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {diagnostics.releaseStatus === 'READY'
                ? diagnostics.paused
                  ? 'All launch requirements are passing. Resume new orders below to open Checkout.'
                  : 'All required checks are passing. Storefront Checkout is live.'
                : 'Fix the blocked item(s) below to make storefront Checkout available.'}
            </p>

            <div className="divide-y divide-border rounded-lg border border-border bg-card">
              <ReadinessRow
                tone={policyMeta!.tone}
                title="1. Checkout policy approval"
                badge={<StatusBadge status={policyMeta!.label} tone={policyMeta!.tone} />}
              >
                <p className="text-xs text-muted-foreground leading-relaxed">{policyMeta!.detail}</p>
                {(diagnostics.policy.version || diagnostics.policy.expiresAt) && (
                  <p className="text-xs text-muted-foreground">
                    {diagnostics.policy.version && (
                      <>
                        Version{' '}
                        <span className="font-mono tabular-nums text-foreground">
                          {diagnostics.policy.version}
                        </span>
                      </>
                    )}
                    {diagnostics.policy.version && diagnostics.policy.expiresAt && ' · '}
                    {diagnostics.policy.expiresAt && (
                      <>
                        Expires{' '}
                        <span className="font-mono tabular-nums text-foreground">
                          {formatExpiry(diagnostics.policy.expiresAt)}
                        </span>
                      </>
                    )}
                  </p>
                )}
                {(diagnostics.policy.status === 'ORG_MISMATCH' ||
                  diagnostics.policy.status === 'CODE_MISMATCH' ||
                  diagnostics.policy.status === 'MISSING') && (
                  <div className="rounded-md border border-border bg-muted/40 p-2.5 text-xs text-muted-foreground space-y-1">
                    <p>
                      Expected org ID:{' '}
                      <span className="font-mono tabular-nums text-foreground break-all">
                        {diagnostics.policy.expectedOrganizationId}
                      </span>
                    </p>
                    <p>
                      Expected storefront code:{' '}
                      <span className="font-mono text-foreground">
                        {diagnostics.policy.expectedStorefrontCode}
                      </span>
                    </p>
                  </div>
                )}
              </ReadinessRow>

              <ReadinessRow
                tone={homeDeliveryMeta!.tone}
                title="2. Home Delivery method"
                badge={
                  <StatusBadge status={homeDeliveryMeta!.label} tone={homeDeliveryMeta!.tone} />
                }
                action={
                  diagnostics.homeDelivery.status !== 'ACTIVE' && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={enablingHomeDelivery}
                      onClick={() => void handleEnableHomeDelivery()}
                    >
                      {enablingHomeDelivery ? 'Enabling…' : 'Enable Home Delivery'}
                    </Button>
                  )
                }
              >
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {homeDeliveryMeta!.detail}
                </p>
                {homeDeliveryMessage && (
                  <p role="status" className="text-xs text-success font-medium">
                    {homeDeliveryMessage}
                  </p>
                )}
                {homeDeliveryError && (
                  <p role="alert" className="text-xs text-destructive">
                    {homeDeliveryError}
                  </p>
                )}
              </ReadinessRow>

              <ReadinessRow
                tone={areasTone}
                title="3. Delivery pricing rules"
                badge={
                  <StatusBadge
                    status={
                      areasTone === 'success'
                        ? 'Ready'
                        : areasTone === 'danger'
                          ? 'Needs fix'
                          : 'Waiting'
                    }
                    tone={areasTone}
                  />
                }
                action={
                  <Link
                    href="/orders/delivery-pricing"
                    className={buttonVariants({
                      variant: 'outline',
                      size: 'sm',
                      className: 'gap-1.5',
                    })}
                  >
                    Manage rates
                    <ExternalLink className="size-3.5" />
                  </Link>
                }
              >
                <div className="space-y-2 pt-0.5">
                  {areaMetas.map(({ area, meta }) => (
                    <div
                      key={area.area}
                      className="rounded-md border border-border bg-muted/30 p-2.5 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium text-foreground">{area.label}</span>
                          <StatusBadge status={meta.label} tone={meta.tone} />
                        </div>
                        {area.amount && (
                          <span className="text-xs font-mono tabular-nums text-foreground">
                            {formatBdtAmount(area.amount)}
                            {area.revision ? ` · v${area.revision}` : ''}
                          </span>
                        )}
                      </div>
                      {area.ruleName && (
                        <p className="text-xs text-muted-foreground">
                          Winning rule:{' '}
                          <span className="text-foreground font-medium">{area.ruleName}</span>
                          {area.ruleId && (
                            <>
                              {' '}
                              <span className="font-mono tabular-nums text-[0.6875rem] text-muted-foreground break-all">
                                ({area.ruleId})
                              </span>
                            </>
                          )}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground leading-relaxed">{meta.detail}</p>
                    </div>
                  ))}
                </div>
              </ReadinessRow>

              <ReadinessRow
                tone={paymentsTone}
                title="4. Payment methods"
                badge={
                  <StatusBadge
                    status={readyPaymentCount > 0 ? `${readyPaymentCount} ready` : 'None ready'}
                    tone={paymentsTone}
                  />
                }
                action={
                  <Link
                    href="/payments?tab=settings&subtab=methods"
                    className={buttonVariants({
                      variant: 'outline',
                      size: 'sm',
                      className: 'gap-1.5',
                    })}
                  >
                    Payment setup
                    <ExternalLink className="size-3.5" />
                  </Link>
                }
              >
                <div className="space-y-2 pt-0.5">
                  {diagnostics.paymentMethods.map((method) => {
                    const meta = paymentDiagnosticMeta(method);
                    return (
                      <div
                        key={method.method}
                        className="flex flex-col gap-1 rounded-md border border-border bg-muted/30 p-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-medium text-foreground">
                              {paymentMethodLabels[method.method]}
                            </span>
                            <StatusBadge status={meta.label} tone={meta.tone} />
                          </div>
                          <p className="text-xs text-muted-foreground">{meta.detail}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ReadinessRow>
            </div>
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        title="New storefront orders"
        badge={control && <StatusBadge status={control.paused ? 'ON_HOLD' : control.releaseStatus} />}
      >
        <div className="space-y-4">
          {loadError ? (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-destructive">
                {loadError}
              </p>
              <Button type="button" size="default" variant="outline" onClick={reload}>
                Check again
              </Button>
            </div>
          ) : !control ? (
            <p role="status" className="text-sm text-muted-foreground">
              Checking Checkout status…
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {control.paused
                  ? 'New orders are paused.'
                  : control.releaseStatus === 'READY'
                    ? 'The storefront is accepting new orders.'
                    : 'New orders are unavailable until every check in Launch readiness above passes.'}
              </p>
              {control.paused && control.releaseStatus === 'BLOCKED' && (
                <p className="text-sm text-muted-foreground">
                  Resolve the blocked items in Launch readiness above before resuming new orders.
                </p>
              )}
              {canChange && (
                <form className="space-y-3" onSubmit={changeOrders}>
                  <div className="space-y-2">
                    <Label htmlFor="checkout-pause-reason">Reason for change</Label>
                    <Textarea
                      id="checkout-pause-reason"
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      maxLength={240}
                      required
                      disabled={saving}
                      className="max-w-lg"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="default"
                    variant="outline"
                    disabled={saving || !reason.trim()}
                  >
                    {saving
                      ? 'Saving…'
                      : action === 'pause'
                        ? 'Pause new orders'
                        : 'Resume new orders'}
                  </Button>
                </form>
              )}
            </>
          )}
          {saveError && (
            <p role="alert" className="text-sm text-destructive">
              {saveError}
            </p>
          )}
        </div>
      </SettingsCard>
    </div>
  );
}
