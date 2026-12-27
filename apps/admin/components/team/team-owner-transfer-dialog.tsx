'use client';

import { useDeferredValue, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRightLeft } from 'lucide-react';

import { TotpCodeInput } from '@/components/security/totp-code-input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError } from '@/lib/api';
import { toBrowserUrl } from '@/lib/navigation/route-registry';

import { useTeam } from './team-context';
import { formatIamErrorMessage, type TeamMemberListItemDto } from './team-types';

export function TeamOwnerTransferDialog() {
  const { activeActor, canTransferOwnership, request } = useTeam();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<readonly TeamMemberListItemDto[] | null>(null);
  const [moreCandidates, setMoreCandidates] = useState(false);
  const [ownerVersion, setOwnerVersion] = useState<number | null>(null);
  const [target, setTarget] = useState<TeamMemberListItemDto>();
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [transferredTo, setTransferredTo] = useState<string>();
  const deferredSearch = useDeferredValue(search.trim());
  const hasAuthenticator = activeActor.twoFactor.isEnabled;

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    isDirty: Boolean(target || reason.trim() || confirmed || code),
    isSubmitting: busy,
    onOpenChange: setOpen,
    onClose: () => {
      setSearch('');
      setTarget(undefined);
      setReason('');
      setCode('');
      setConfirmed(false);
      setError(null);
    },
    confirmTitle: 'Discard ownership transfer?',
    confirmDescription: 'Your selection and reason will be cleared.',
  });

  useEffect(() => {
    if (!open || !canTransferOwnership || !hasAuthenticator || transferredTo) return;
    const controller = new AbortController();
    setOwnerVersion(null);
    request<{ data: { version: string } }>(`/admin/team/${activeActor.membershipId}`, {
      signal: controller.signal,
    })
      .then(({ data }) => setOwnerVersion(Number(data.version)))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(formatIamErrorMessage(err));
      });
    return () => controller.abort();
  }, [
    activeActor.membershipId,
    canTransferOwnership,
    hasAuthenticator,
    open,
    reload,
    request,
    transferredTo,
  ]);

  useEffect(() => {
    if (!open || !canTransferOwnership || !hasAuthenticator || transferredTo) return;
    const controller = new AbortController();
    setCandidates(null);
    setLookupError(null);
    const params = new URLSearchParams({ status: 'ACTIVE', membershipType: 'STANDARD' });
    if (deferredSearch) params.set('search', deferredSearch);
    request<{
      data: { items: readonly TeamMemberListItemDto[]; pagination: { totalPages: number } };
    }>(`/admin/team?${params}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setCandidates(data.items);
        setMoreCandidates(data.pagination.totalPages > 1);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLookupError(formatIamErrorMessage(err));
      });
    return () => controller.abort();
  }, [
    canTransferOwnership,
    deferredSearch,
    hasAuthenticator,
    open,
    reload,
    request,
    transferredTo,
  ]);

  if (!canTransferOwnership) return null;

  const canConfirm =
    ownerVersion !== null &&
    target?.two_factor_enabled &&
    confirmed &&
    reason.trim().length >= 3 &&
    code.length === 6 &&
    !busy;
  const visibleCandidates =
    target && !candidates?.some((member) => member.id === target.id)
      ? [target, ...(candidates ?? [])]
      : (candidates ?? []);

  async function handleTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canConfirm || !target) return;
    setBusy(true);
    setError(null);
    try {
      await request('/admin/team/owner-transfer', {
        method: 'POST',
        body: JSON.stringify({
          targetMembershipId: target.id,
          expectedOwnerVersion: ownerVersion,
          expectedTargetVersion: Number(target.version),
          reason: reason.trim(),
          code,
        }),
      });
      setTransferredTo(target.name);
    } catch (err) {
      setError(formatIamErrorMessage(err));
      if (err instanceof ApiRequestError && err.code === 'VERSION_CONFLICT') {
        setTarget(undefined);
        setConfirmed(false);
        setReload((value) => value + 1);
      }
    } finally {
      setCode('');
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={transferredTo ? undefined : handleOpenChange}>
        <DialogTrigger render={<Button variant="outline" />}>
          <ArrowRightLeft aria-hidden="true" /> Transfer ownership
        </DialogTrigger>
        <DialogContent
          className="max-h-[92dvh] overflow-y-auto sm:max-w-lg"
          showCloseButton={!transferredTo}
        >
          {transferredTo ? (
            <>
              <DialogHeader>
                <DialogTitle>Ownership transferred</DialogTitle>
                <DialogDescription>
                  {transferredTo} is now the sole Owner. Your account is now a Standard Member and
                  can use any permissions assigned to it.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button onClick={() => window.location.assign(toBrowserUrl('/'))}>
                  Continue to Admin
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Transfer ownership</DialogTitle>
                <DialogDescription>
                  The successor becomes the sole Owner with full access. Your account becomes a
                  Standard Member. Both accounts receive a security notice and the change is
                  audited.
                </DialogDescription>
              </DialogHeader>
              {!hasAuthenticator ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Set up an authenticator on your account before you can transfer ownership.
                  </p>
                  <Button render={<Link href="/account/security" />} nativeButton={false}>
                    Open Account Security
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleTransfer} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="successor-search">Find an active member</Label>
                    <Input
                      id="successor-search"
                      value={search}
                      maxLength={160}
                      disabled={busy}
                      placeholder="Search by name or email"
                      onChange={(event) => setSearch(event.target.value)}
                    />
                    <Label htmlFor="transfer-target">Successor</Label>
                    <NativeSelect
                      id="transfer-target"
                      value={target?.id ?? ''}
                      disabled={busy || !candidates}
                      onChange={(event) =>
                        setTarget(candidates?.find((member) => member.id === event.target.value))
                      }
                    >
                      <NativeSelectOption value="" disabled>
                        Choose a member
                      </NativeSelectOption>
                      {visibleCandidates.map((member) => (
                        <NativeSelectOption
                          key={member.id}
                          value={member.id}
                          disabled={!member.two_factor_enabled}
                        >
                          {member.name} ({member.email})
                          {member.two_factor_enabled ? '' : ' · Authenticator required'}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {lookupError || (!candidates && !lookupError) ? (
                      <p
                        role={lookupError ? 'alert' : 'status'}
                        className="text-sm text-muted-foreground"
                      >
                        {lookupError ?? 'Loading members…'}
                      </p>
                    ) : null}
                    {candidates?.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {deferredSearch
                          ? 'No matching active members.'
                          : 'Invite a member and have them activate their account first.'}
                      </p>
                    ) : null}
                    {moreCandidates ? (
                      <p className="text-sm text-muted-foreground">
                        Search for members outside these results.
                      </p>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="transfer-reason">Reason for the audit log</Label>
                    <Textarea
                      id="transfer-reason"
                      rows={2}
                      minLength={3}
                      maxLength={500}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      required
                      disabled={busy}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="transfer-code">Authenticator code</Label>
                    <TotpCodeInput
                      id="transfer-code"
                      value={code}
                      onChange={setCode}
                      disabled={busy}
                    />
                  </div>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-warning/40 bg-warning/5 p-3">
                    <Checkbox
                      checked={confirmed}
                      onCheckedChange={setConfirmed}
                      className="mt-0.5"
                      disabled={busy}
                    />
                    <span className="text-sm">
                      I understand that I will lose Owner access immediately.
                    </span>
                  </label>
                  {error ? (
                    <p role="alert" className="text-sm text-destructive">
                      {error}
                    </p>
                  ) : null}
                  {lookupError || (error && ownerVersion === null) ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setError(null);
                        setReload((value) => value + 1);
                      }}
                    >
                      Reload transfer details
                    </Button>
                  ) : null}
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleOpenChange(false)}
                      disabled={busy}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" variant="destructive" disabled={!canConfirm}>
                      {busy ? 'Transferring…' : 'Confirm ownership transfer'}
                    </Button>
                  </DialogFooter>
                </form>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      {discardConfirmDialog}
    </>
  );
}
