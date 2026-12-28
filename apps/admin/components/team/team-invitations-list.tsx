'use client';

import { useState } from 'react';
import { Eye, Mail, RefreshCw, Search, ShieldAlert, Trash2 } from 'lucide-react';
import {
  teamInvitationStatuses,
  type TeamInvitationListDto,
  type TeamInvitationStatus,
} from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

import { StatusBadge } from '../status-badge';
import { useTeam } from './team-context';
import { formatIamErrorMessage, getRoleSummary, type MembershipInvitationDto } from './team-types';

export function TeamInvitationsList({
  invitations,
  loading,
  search,
  status,
  onSearchChange,
  onStatusChange,
  onPageChange,
  onRefresh,
}: {
  readonly invitations: TeamInvitationListDto | undefined;
  readonly loading: boolean;
  readonly search: string;
  readonly status: TeamInvitationStatus | 'ALL';
  readonly onSearchChange: (search: string) => void;
  readonly onStatusChange: (status: TeamInvitationStatus | 'ALL') => void;
  readonly onPageChange: (page: number) => void;
  readonly onRefresh: () => Promise<void>;
}) {
  const { request, canInvite, presets } = useTeam();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Resend Dialog State
  const [resendTarget, setResendTarget] = useState<MembershipInvitationDto | null>(null);
  const [resendHours, setResendHours] = useState(72);

  // Revoke Dialog State
  const [revokeTarget, setRevokeTarget] = useState<MembershipInvitationDto | null>(null);
  const [revokeReason, setRevokeReason] = useState('Revoked by administrator');

  // Detail View Dialog State
  const [detailTarget, setDetailTarget] = useState<MembershipInvitationDto | null>(null);

  const pagination = invitations?.pagination;

  async function handleResend() {
    if (!resendTarget) return;
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await request(`/admin/team/invitations/${resendTarget.id}/resend`, {
        method: 'POST',
        body: JSON.stringify({
          expectedVersion: Number(resendTarget.version),
          expiresInHours: resendHours,
        }),
      });
      setActionMessage(`A new invitation was queued for ${resendTarget.email}.`);
      setResendTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError(formatIamErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await request(`/admin/team/invitations/${revokeTarget.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({
          expectedVersion: Number(revokeTarget.version),
          reason: revokeReason.trim() || 'Revoked by administrator',
        }),
      });
      setActionMessage(`The invitation for ${revokeTarget.email} was revoked.`);
      setRevokeTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError(formatIamErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {actionMessage ? (
        <p
          className="rounded-md border border-success/30 bg-success/10 p-3 text-sm text-success"
          role="status"
        >
          {actionMessage}
        </p>
      ) : null}

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="absolute left-3 top-2.5 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            placeholder="Search email or name…"
            aria-label="Search invitations"
            maxLength={160}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Status:</span>
          {(['ALL', ...teamInvitationStatuses] as const).map((st) => (
            <Button
              key={st}
              type="button"
              variant={status === st ? 'default' : 'outline'}
              aria-pressed={status === st}
              size="sm"
              className="h-8 text-xs px-2.5"
              onClick={() => onStatusChange(st)}
            >
              {st === 'ALL' ? 'All Invitations' : st.charAt(0) + st.slice(1).toLowerCase()}
              <span className="ml-1.5 min-w-[2ch] font-mono tabular-nums opacity-70 text-[10px]">
                {st === 'ALL'
                  ? Object.values(invitations?.counts ?? {}).reduce((sum, count) => sum + count, 0)
                  : (invitations?.counts[st] ?? 0)}
              </span>
            </Button>
          ))}
        </div>
      </div>

      {/* Invitations Table */}
      <div
        className="panel data-table-shell overflow-hidden rounded-lg border border-border"
        aria-busy={loading}
      >
        {loading && !invitations ? (
          <p role="status" className="p-8 text-center text-sm text-muted-foreground">
            Loading invitations…
          </p>
        ) : !invitations ? (
          <div className="p-8 text-center">
            <Button variant="outline" onClick={() => void onRefresh()}>
              Retry loading invitations
            </Button>
          </div>
        ) : invitations.items.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Mail className="size-8 text-muted-foreground mx-auto opacity-50" />
            <p className="text-sm font-medium text-foreground">No matching invitations found</p>
            <p className="text-xs text-muted-foreground">
              {search || status !== 'ALL'
                ? 'Try clearing the search query or status filter.'
                : 'Send an invitation to grant administrator or staff access to a colleague.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold text-muted-foreground">
                  <th className="py-3 px-4">Recipient</th>
                  <th className="py-3 px-4">Role Profile</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Delivery</th>
                  <th className="py-3 px-4">Expiration</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {invitations.items.map((inv) => {
                  const isExpired =
                    inv.status === 'EXPIRED' ||
                    (inv.status === 'PENDING' && new Date(inv.expires_at).getTime() <= Date.now());
                  const effectiveStatus =
                    isExpired && inv.status === 'PENDING' ? 'EXPIRED' : inv.status;
                  const roleName = getRoleSummary(inv.capability_codes, presets, 'STANDARD');

                  return (
                    <tr key={inv.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-foreground">{inv.display_name}</div>
                        <div className="text-xs text-muted-foreground">{inv.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-xs font-medium text-foreground">{roleName}</span>
                        <div className="text-[11px] text-muted-foreground">
                          {inv.capability_codes.length} capabilities
                          {inv.scopes && inv.scopes.length > 0
                            ? ` · ${inv.scopes.length} scopes`
                            : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={effectiveStatus} />
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {inv.delivery_state === 'NEEDS_ATTENTION' ? (
                          <span className="text-destructive">
                            Delivery needs attention. Review and resend.
                          </span>
                        ) : inv.delivery_state === 'RETRY_SCHEDULED' ? (
                          <span className="text-warning">
                            Delivery failed. A retry is scheduled.
                          </span>
                        ) : inv.last_sent_at ? (
                          <span className="text-foreground">
                            Accepted by provider {new Date(inv.last_sent_at).toLocaleDateString()}
                          </span>
                        ) : inv.status !== 'PENDING' ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className="text-muted-foreground">
                            Queued · {inv.delivery_attempt_count} attempt
                            {inv.delivery_attempt_count === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span
                          className={
                            isExpired ? 'text-destructive font-medium' : 'text-muted-foreground'
                          }
                        >
                          {new Date(inv.expires_at).toLocaleString()}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs"
                            onClick={() => setDetailTarget(inv)}
                            title="View invitation details"
                          >
                            <Eye className="size-3.5 mr-1" /> View
                          </Button>
                          {canInvite && effectiveStatus === 'PENDING' ? (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2 text-xs"
                                onClick={() => {
                                  setActionError(null);
                                  setResendHours(72);
                                  setResendTarget(inv);
                                }}
                                disabled={busy}
                                title="Resend invitation email"
                              >
                                <RefreshCw className="size-3.5 mr-1" /> Resend
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                                onClick={() => {
                                  setActionError(null);
                                  setRevokeTarget(inv);
                                  setRevokeReason('Revoked by administrator');
                                }}
                                disabled={busy}
                                title="Revoke this invitation"
                              >
                                <Trash2 className="size-3.5 mr-1" /> Revoke
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pagination && pagination.totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-3">
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              Page {pagination.page} of {pagination.totalPages} · {pagination.totalItems}{' '}
              invitations
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={loading || pagination.page <= 1}
                onClick={() => onPageChange(pagination.page - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || pagination.page >= pagination.totalPages}
                onClick={() => onPageChange(pagination.page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Resend Dialog */}
      {resendTarget ? (
        <Dialog open={true} onOpenChange={(open) => !open && !busy && setResendTarget(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <RefreshCw className="size-5 text-primary" />
                Resend invitation
              </DialogTitle>
              <DialogDescription>
                A new single-use link will be queued for delivery to{' '}
                <strong>{resendTarget.email}</strong>.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="resend-expiry">New expiration window</Label>
                <NativeSelect
                  id="resend-expiry"
                  value={resendHours}
                  onChange={(e) => setResendHours(Number(e.target.value))}
                >
                  <NativeSelectOption value={24}>24 hours</NativeSelectOption>
                  <NativeSelectOption value={72}>72 hours (Recommended)</NativeSelectOption>
                  <NativeSelectOption value={168}>7 days</NativeSelectOption>
                </NativeSelect>
              </div>

              <p className="text-xs text-muted-foreground">
                Resending invalidates any prior link that may have been delivered to the recipient.
              </p>
              {resendTarget.delivery_state === 'NEEDS_ATTENTION' ? (
                <p className="text-xs text-warning">
                  Check the provider activity and recipient inbox first. The earlier send may have
                  succeeded.
                </p>
              ) : null}
              {actionError ? (
                <p role="alert" className="text-sm text-destructive">
                  {actionError}
                </p>
              ) : null}
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setResendTarget(null)}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleResend} disabled={busy}>
                {busy ? 'Resending…' : 'Confirm & resend'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {/* Revoke Dialog */}
      {revokeTarget ? (
        <Dialog open={true} onOpenChange={(open) => !open && !busy && setRevokeTarget(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <ShieldAlert className="size-5" />
                Revoke invitation
              </DialogTitle>
              <DialogDescription>
                Revoking this invitation will immediately disable the link for{' '}
                <strong>{revokeTarget.email}</strong>. They will not be able to activate access.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="revoke-reason">Reason for revocation (recorded in audit log)</Label>
                <Textarea
                  id="revoke-reason"
                  rows={2}
                  maxLength={500}
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="e.g. Onboarding cancelled, role reassigned"
                />
              </div>
              {actionError ? (
                <p role="alert" className="text-sm text-destructive">
                  {actionError}
                </p>
              ) : null}
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setRevokeTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleRevoke}
                disabled={busy || revokeReason.trim().length < 3}
              >
                {busy ? 'Revoking…' : 'Revoke invitation'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {/* View Detail Dialog */}
      {detailTarget ? (
        <Dialog open={true} onOpenChange={(open) => !open && setDetailTarget(null)}>
          <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Mail className="size-5 text-primary" />
                Invitation Details
              </DialogTitle>
              <DialogDescription>
                Details and granted capabilities for <strong>{detailTarget.display_name}</strong>.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 text-xs">
                <div>
                  <span className="text-muted-foreground block">Email</span>
                  <strong className="text-foreground">{detailTarget.email}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Status</span>
                  <StatusBadge status={detailTarget.status} />
                </div>
                <div>
                  <span className="text-muted-foreground block">Expires at</span>
                  <strong className="text-foreground">
                    {new Date(detailTarget.expires_at).toLocaleString()}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Delivery attempts</span>
                  <strong className="text-foreground">{detailTarget.delivery_attempt_count}</strong>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Capabilities ({detailTarget.capability_codes.length})
                </Label>
                <div className="max-h-60 overflow-y-auto rounded-md border border-border p-2 space-y-1 bg-background">
                  {detailTarget.capability_codes.length === 0 ? (
                    <p className="text-xs text-muted-foreground p-2">No capabilities attached.</p>
                  ) : (
                    detailTarget.capability_codes.map((code) => (
                      <div
                        key={code}
                        className="flex items-center justify-between text-xs py-1 px-2 rounded hover:bg-muted/50 font-mono"
                      >
                        <span>{code}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {detailTarget.scopes && detailTarget.scopes.length > 0 ? (
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Location Restrictions ({detailTarget.scopes.length})
                  </Label>
                  <div className="rounded-md border border-border p-2 space-y-1 text-xs">
                    {detailTarget.scopes.map((scope, idx) => (
                      <div key={idx} className="flex items-center justify-between py-0.5">
                        <span className="font-mono text-muted-foreground">
                          {scope.capabilityCode}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          Location: {scope.scopeId}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <DialogFooter>
              <Button type="button" onClick={() => setDetailTarget(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
