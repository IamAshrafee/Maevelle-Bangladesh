'use client';

import { useState } from 'react';
import { AlertTriangle, ShieldCheck, ArrowRight, Settings, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAdminContext } from '@/components/admin-capabilities';
import {
  type EmailPolicyDto,
  type EmailDiagnosticsDto,
  eventDisplayLabels,
  fetchEmailApi,
  formatDateTime,
} from './email-types';

interface EmailPoliciesTabProps {
  readonly policies: readonly EmailPolicyDto[];
  readonly diagnostic: EmailDiagnosticsDto | undefined;
  readonly onRefresh: () => void;
}

const policyExplanations: Record<string, string> = {
  ORDER_PLACED:
    'Triggered when a customer finishes checkout or places a COD order. Acknowledges receipt.',
  ORDER_CONFIRMED:
    'Triggered when staff verifies customer contact and confirms the order for fulfillment.',
  PAYMENT_VERIFIED:
    'Triggered when customer payment (bKash, Nagad, card) is verified and reconciled.',
  ORDER_DISPATCHED:
    'Triggered when a fulfillment parcel is handed over to Pathao or courier partner.',
  DELIVERY_COMPLETED:
    'Triggered when courier confirms successful customer delivery and parcel handoff.',
  ORDER_CANCELLED: 'Triggered when an order is cancelled prior to final delivery handoff.',
  REFUND_COMPLETED:
    'Triggered when a customer financial refund has been fully processed and settled.',
};

export function EmailPoliciesTab({ policies, diagnostic, onRefresh }: EmailPoliciesTabProps) {
  const adminContext = useAdminContext();
  const canManage = adminContext.isOwner || adminContext.capabilities.includes('notifications.manage');
  // Selected policy for editing dialog
  const [editingPolicy, setEditingPolicy] = useState<EmailPolicyDto | null>(null);
  const [formEnabled, setFormEnabled] = useState(true);
  const [formAuto, setFormAuto] = useState(true);
  const [formManual, setFormManual] = useState(true);
  const [changeReason, setChangeReason] = useState('Standard operational policy update');

  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const openEditModal = (p: EmailPolicyDto) => {
    setEditingPolicy(p);
    setFormEnabled(p.enabled);
    setFormAuto(p.automatic_enabled);
    setFormManual(p.manual_allowed);
    setChangeReason('Standard operational policy update');
    setError('');
  };

  const executePolicySave = async () => {
    if (!editingPolicy) return;
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      await fetchEmailApi(`/admin/email/policies/${editingPolicy.notification_type}`, {
        method: 'PATCH',
        body: JSON.stringify({
          enabled: formEnabled,
          automaticEnabled: formAuto,
          manualAllowed: formManual,
          reason: changeReason.trim(),
        }),
      });
      setMessage(
        `${eventDisplayLabels[editingPolicy.notification_type] || editingPolicy.notification_type} policy updated successfully.`,
      );
      setEditingPolicy(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update policy.');
    } finally {
      setSubmitting(false);
    }
  };

  const isGlobalDisabled = diagnostic && !diagnostic.enabled;

  return (
    <div className="space-y-6">
      {/* Global Inactive Warning */}
      {isGlobalDisabled ? (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
          <AlertTriangle className="size-5 shrink-0 mt-0.5 text-destructive" />
          <div>
            <h3 className="font-semibold text-sm">Global Email Sending is Currently Inactive</h3>
            <p className="mt-0.5 text-xs opacity-90 leading-relaxed">
              Sending is paused by deployment or organization settings. Email policies alone
              cannot enable delivery while this pause is active.
            </p>
          </div>
        </div>
      ) : null}

      {/* Feedback Alerts */}
      {message ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
            <span>{message}</span>
          </div>
          <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setMessage('')}>
            Dismiss
          </Button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          {error}
        </div>
      ) : null}

      {/* Decision Hierarchy Diagram */}
      <Card className="bg-muted/20 border-dashed shadow-2xs">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            Delivery Eligibility & Policy Precedence
          </CardTitle>
          <CardDescription className="text-xs">
            How Maevelle validates whether a customer transactional email can be queued and
            dispatched
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground pt-1">
            <span className="rounded-md bg-background border px-2.5 py-1 text-foreground font-semibold shadow-2xs">
              1. Email sending: {diagnostic ? (diagnostic.enabled ? 'Enabled' : 'Paused') : 'Unavailable'}
            </span>
            <ArrowRight
              className="size-3 text-muted-foreground hidden sm:inline"
              aria-hidden="true"
            />
            <span className="rounded-md bg-background border px-2.5 py-1 text-foreground font-semibold shadow-2xs">
              2. Event policy and supported template
            </span>
            <ArrowRight
              className="size-3 text-muted-foreground hidden sm:inline"
              aria-hidden="true"
            />
            <span className="rounded-md bg-background border px-2.5 py-1 text-foreground font-semibold shadow-2xs">
              3. Customer Has Email
            </span>
            <ArrowRight
              className="size-3 text-muted-foreground hidden sm:inline"
              aria-hidden="true"
            />
            <span className="rounded-md bg-background border px-2.5 py-1 text-foreground font-semibold shadow-2xs">
              4. Recipient Not Suppressed
            </span>
            <ArrowRight
              className="size-3 text-muted-foreground hidden sm:inline"
              aria-hidden="true"
            />
            <span className="rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-emerald-700 dark:text-emerald-400 font-bold shadow-2xs">
              Dispatch Queued ✓
            </span>
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground leading-relaxed">
            Policy toggles govern outbound communications only; disabling an email policy never
            delays or impacts core commerce operations such as order placement, payment, or parcel
            shipping.
          </p>
        </CardContent>
      </Card>

      {/* Policies Table */}
      <Card className="shadow-2xs">
        <CardHeader className="pb-3 border-b bg-muted/20">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">
                Transactional Notification Policies ({policies.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Per-event sending authorization, automatic triggers, and manual operator permissions
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <Table density="comfortable">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Business Event</TableHead>
                <TableHead>Template Key</TableHead>
                <TableHead>Capability</TableHead>
                <TableHead>Automatic Send</TableHead>
                <TableHead>Manual Send</TableHead>
                <TableHead className="hidden md:table-cell">Last Updated</TableHead>
                <TableHead className="pr-4 text-right">Configure</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {policies.map((p) => {
                const friendlyName = eventDisplayLabels[p.notification_type] || p.notification_type;
                const explanation =
                  policyExplanations[p.notification_type] || 'Transactional email policy.';

                return (
                  <TableRow
                    key={p.notification_type}
                    className="hover:bg-muted/30 transition-colors group"
                  >
                    {/* Business Event */}
                    <TableCell className="pl-4">
                      <div className="font-semibold text-xs text-foreground group-hover:text-primary transition-colors">
                        {friendlyName}
                      </div>
                      <p className="text-[11px] text-muted-foreground max-w-sm truncate mt-0.5">
                        {explanation}
                      </p>
                    </TableCell>

                    {/* Template Key */}
                    <TableCell className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                      {p.template_key ?? 'code-backed'}
                      {p.template_supported === false && <span className="block font-sans text-destructive">Template not available</span>}
                    </TableCell>

                    {/* Capability Status */}
                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant={p.enabled ? 'outline' : 'secondary'}
                        className={
                          p.enabled
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px]'
                            : 'text-[10px]'
                        }
                      >
                        {p.enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    </TableCell>

                    {/* Automatic Send Status */}
                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant={p.automatic_enabled && p.enabled ? 'outline' : 'secondary'}
                        className={
                          p.automatic_enabled && p.enabled
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px]'
                            : 'text-[10px]'
                        }
                      >
                        {p.automatic_enabled && p.enabled ? 'Automatic ON' : 'Automatic OFF'}
                      </Badge>
                    </TableCell>

                    {/* Manual Allowed Status */}
                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant={p.manual_allowed && p.enabled ? 'outline' : 'secondary'}
                        className={
                          p.manual_allowed && p.enabled
                            ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400 text-[10px]'
                            : 'text-[10px]'
                        }
                      >
                        {p.notification_type === 'REVIEW_REQUEST' || p.notification_type === 'REVIEW_RESPONSE' || p.template_supported === false
                          ? 'Unavailable' : p.manual_allowed && p.enabled ? 'Allowed' : 'Blocked'}
                      </Badge>
                    </TableCell>

                    {/* Last Updated */}
                    <TableCell className="hidden md:table-cell font-mono text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                      {p.updated_at ? formatDateTime(p.updated_at) : 'Baseline'}
                    </TableCell>

                    {/* Actions */}
                    <TableCell className="pr-4 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!canManage}
                        className="h-8 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(p);
                        }}
                      >
                        <Settings className="size-3 mr-1" aria-hidden="true" /> Edit
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Policy Configuration Modal Dialog */}
      <Dialog
        open={Boolean(editingPolicy)}
        onOpenChange={(open) => !open && setEditingPolicy(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Configure Email Policy</DialogTitle>
            <DialogDescription className="text-xs">
              Adjust sending rules for{' '}
              <strong>
                {editingPolicy
                  ? eventDisplayLabels[editingPolicy.notification_type] ||
                    editingPolicy.notification_type
                  : ''}
              </strong>
              . Changes take effect immediately.
            </DialogDescription>
          </DialogHeader>

          {editingPolicy ? (
            <div className="space-y-4 py-2 text-xs">
              {error && <p role="alert" className="text-destructive">{error}</p>}
              {editingPolicy.template_supported === false && <p className="text-destructive">This template is not available. Changing the policy will not enable delivery for this event.</p>}
              {/* Event Context Card */}
              <div className="rounded-lg bg-muted/40 border p-3 space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Notification Type:</span>
                  <span className="font-mono font-medium text-foreground">
                    {editingPolicy.notification_type}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Template Key:</span>
                  <span className="font-mono text-foreground">
                    {editingPolicy.template_key ?? 'code-backed'}
                  </span>
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-3 divide-y divide-border/60">
                {/* 1. Capability Enabled */}
                <div className="flex items-center justify-between pt-1">
                  <div>
                    <span className="font-semibold text-foreground text-xs">Email Capability</span>
                    <p className="text-[11px] text-muted-foreground">
                      Enable or disable this email type across the platform
                    </p>
                  </div>
                  <Switch
                    checked={formEnabled}
                    onCheckedChange={setFormEnabled}
                    aria-label="Toggle email capability"
                  />
                </div>

                {/* 2. Automatic Triggering */}
                <div className="flex items-center justify-between pt-3">
                  <div>
                    <span className="font-semibold text-foreground text-xs">
                      Automatic Triggering
                    </span>
                    <p className="text-[11px] text-muted-foreground">
                      Queue delivery automatically when order status transitions
                    </p>
                  </div>
                  <Switch
                    checked={formAuto}
                    disabled={!formEnabled}
                    onCheckedChange={setFormAuto}
                    aria-label="Toggle automatic sending"
                  />
                </div>

                {/* 3. Manual Send Permitted */}
                <div className="flex items-center justify-between pt-3">
                  <div>
                    <span className="font-semibold text-foreground text-xs">Manual Staff Send</span>
                    <p className="text-[11px] text-muted-foreground">
                      Allow administrators to manually dispatch from order details
                    </p>
                  </div>
                  <Switch
                    checked={formManual}
                    disabled={!formEnabled}
                    onCheckedChange={setFormManual}
                    aria-label="Toggle manual sending"
                  />
                </div>
              </div>

              {/* Audited Reason Input */}
              <div className="space-y-1.5 pt-2 border-t">
                <Label htmlFor="policy-audit-reason">Audited Reason for Change</Label>
                <Input
                  id="policy-audit-reason"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  placeholder="Why is this policy being updated?"
                  className="h-9 text-xs"
                />
              </div>
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setEditingPolicy(null)}
              disabled={submitting}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={executePolicySave}
              disabled={submitting || !changeReason.trim()}
              className="h-9 text-xs font-semibold"
            >
              {submitting ? 'Saving…' : 'Save Policy Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
