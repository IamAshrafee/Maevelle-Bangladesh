'use client';

import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Mail,
  MoreVertical,
  Phone,
  PhoneCall,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { CustomerEmailDto, CustomerPhoneDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAdminCapability } from '@/components/admin-capabilities';
import { fetchApiData } from '@/lib/api';

const PHONE_VERIFICATION_OPTIONS = [
  { value: 'CALL_VERIFIED', label: 'Operator Phone Call Confirmed' },
  { value: 'MANUAL_STAFF', label: 'Manual Staff Verification' },
  { value: 'ORDER_DELIVERED', label: 'Confirmed via Completed Order Delivery' },
] as const;

const EMAIL_VERIFICATION_OPTIONS = [
  { value: 'MANUAL_STAFF', label: 'Manual Staff Verification' },
] as const;

const VERIFICATION_SOURCE_LABELS: Record<string, string> = {
  CALL_VERIFIED: 'Operator Phone Call Confirmed',
  MANUAL_STAFF: 'Manual Staff Verification',
  ORDER_DELIVERED: 'Completed Order Delivery',
  OTP_SMS: 'SMS OTP',
  OTP_EMAIL: 'Email OTP',
  MAGIC_LINK: 'Magic Link',
  IMPORT: 'Import',
};

function formatVerificationSource(source?: string | null): string {
  if (!source) return 'Verified contact';
  return `Verified via ${VERIFICATION_SOURCE_LABELS[source] ?? source}`;
}

interface CustomerContactSectionProps {
  readonly customerId: string;
  readonly phones: readonly CustomerPhoneDto[];
  readonly emails: readonly CustomerEmailDto[];
  readonly isReadOnly?: boolean;
  readonly onUpdated: () => void;
}

export function CustomerContactSection({
  customerId,
  phones,
  emails,
  isReadOnly = false,
  onUpdated,
}: CustomerContactSectionProps) {
  const canManage = useAdminCapability('customers.manage') && !isReadOnly;

  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add Phone Dialog
  const [addPhoneOpen, setAddPhoneOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneIsPrimary, setPhoneIsPrimary] = useState(phones.length === 0);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneError, setPhoneError] = useState('');

  // Add Email Dialog
  const [addEmailOpen, setAddEmailOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [emailIsPrimary, setEmailIsPrimary] = useState(emails.length === 0);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState('');

  // Verify Dialog (Phone or Email)
  const [verifyTarget, setVerifyTarget] = useState<{
    type: 'phone' | 'email';
    id: string;
    value: string;
  } | null>(null);
  const [verifySource, setVerifySource] = useState('CALL_VERIFIED');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  function openVerifyDialog(target: { type: 'phone' | 'email'; id: string; value: string }) {
    setVerifyTarget(target);
    setVerifySource(target.type === 'phone' ? 'CALL_VERIFIED' : 'MANUAL_STAFF');
    setVerifyError('');
  }

  // Action Error & Delete Contact Confirmation
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'phone' | 'email';
    id: string;
    label: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  function copyText(id: string, text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleAddPhone(e: React.FormEvent) {
    e.preventDefault();
    if (!phoneInput.trim() || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError('');
    try {
      await fetchApiData(`/admin/customers/${customerId}/phones`, {
        method: 'POST',
        body: JSON.stringify({
          phone: phoneInput.trim(),
          isPrimary: phoneIsPrimary,
        }),
      });
      setAddPhoneOpen(false);
      setPhoneInput('');
      onUpdated();
    } catch (err) {
      setPhoneError(err instanceof Error ? err.message : 'Could not add phone number.');
    } finally {
      setPhoneBusy(false);
    }
  }

  async function handleAddEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!emailInput.trim() || emailBusy) return;
    setEmailBusy(true);
    setEmailError('');
    try {
      await fetchApiData(`/admin/customers/${customerId}/emails`, {
        method: 'POST',
        body: JSON.stringify({
          email: emailInput.trim(),
          isPrimary: emailIsPrimary,
        }),
      });
      setAddEmailOpen(false);
      setEmailInput('');
      onUpdated();
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Could not add email address.');
    } finally {
      setEmailBusy(false);
    }
  }

  async function handleSetPrimaryPhone(phoneId: string) {
    try {
      setActionError(null);
      await fetchApiData(`/admin/customers/${customerId}/phones/${phoneId}/primary`, {
        method: 'POST',
      });
      onUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not set primary phone.');
    }
  }

  async function handleSetPrimaryEmail(emailId: string) {
    try {
      setActionError(null);
      await fetchApiData(`/admin/customers/${customerId}/emails/${emailId}/primary`, {
        method: 'POST',
      });
      onUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not set primary email.');
    }
  }

  async function handleConfirmDeleteContact() {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    setActionError(null);
    try {
      const endpoint =
        deleteTarget.type === 'phone'
          ? `/admin/customers/${customerId}/phones/${deleteTarget.id}`
          : `/admin/customers/${customerId}/emails/${deleteTarget.id}`;
      await fetchApiData(endpoint, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : `Could not remove ${deleteTarget.type} contact.`,
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleVerifySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyTarget || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyError('');
    try {
      const endpoint =
        verifyTarget.type === 'phone'
          ? `/admin/customers/${customerId}/phones/${verifyTarget.id}/verify`
          : `/admin/customers/${customerId}/emails/${verifyTarget.id}/verify`;
      await fetchApiData(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          verificationSource: verifySource,
        }),
      });
      setVerifyTarget(null);
      onUpdated();
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Could not verify contact.');
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card shadow-sm" aria-label="Customer Contacts">
      <div className="flex items-center justify-between border-b px-6 py-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Contact Points</h2>
          <p className="text-xs text-muted-foreground">
            Verified phones and emails used for identity matching and communications.
          </p>
        </div>
      </div>

      {actionError && (
        <div className="mx-6 mt-4 flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span>{actionError}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-xs text-destructive hover:bg-destructive/20"
            onClick={() => setActionError(null)}
          >
            Dismiss
          </Button>
        </div>
      )}

      <div className="divide-y p-0">
        {/* Phone Numbers Sub-block */}
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Phone className="size-3.5 text-primary" aria-hidden="true" /> Phone Numbers (
              {phones.length})
            </span>
            {canManage && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs px-2 gap-1 text-primary hover:text-primary"
                onClick={() => {
                  setPhoneIsPrimary(phones.length === 0);
                  setAddPhoneOpen(true);
                }}
              >
                <Plus className="size-3" aria-hidden="true" /> Add Phone
              </Button>
            )}
          </div>

          {phones.length === 0 ? (
            <p className="text-xs italic text-muted-foreground py-2">No phone numbers on file.</p>
          ) : (
            <ul className="space-y-2">
              {phones.map((p) => {
                const isVerified = p.verificationStatus === 'VERIFIED';
                return (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{p.phone}</span>

                      {p.isPrimary && (
                        <Badge
                          variant="outline"
                          className="bg-primary/10 text-primary border-primary/20 text-[10px] py-0 px-1.5 font-medium"
                        >
                          Primary
                        </Badge>
                      )}

                      {isVerified ? (
                        <span
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
                          title={formatVerificationSource(p.verificationSource)}
                        >
                          <CheckCircle2 className="size-3" aria-hidden="true" />
                          Verified
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Unverified</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {/* Copy */}
                      <button
                        type="button"
                        onClick={() => copyText(p.id, p.phone)}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Copy phone"
                      >
                        {copiedId === p.id ? (
                          <Check className="size-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                      </button>

                      {/* Direct Call Link */}
                      <a
                        href={`tel:${p.phone}`}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary"
                        title="Call phone"
                      >
                        <PhoneCall className="size-3.5" />
                      </a>

                      {/* Dropdown Options */}
                      {canManage && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <button
                                type="button"
                                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <MoreVertical className="size-3.5" />
                              </button>
                            }
                          />
                          <DropdownMenuContent align="end" className="text-xs">
                            {!p.isPrimary && (
                              <DropdownMenuItem onClick={() => handleSetPrimaryPhone(p.id)}>
                                Set as Primary Phone
                              </DropdownMenuItem>
                            )}
                            {!isVerified && (
                              <DropdownMenuItem
                                onClick={() =>
                                  openVerifyDialog({
                                    type: 'phone',
                                    id: p.id,
                                    value: p.phone,
                                  })
                                }
                              >
                                <ShieldCheck className="mr-1.5 size-3.5 text-emerald-600" />
                                Verify Phone...
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-rose-600 focus:text-rose-600 cursor-pointer"
                              onClick={() =>
                                setDeleteTarget({
                                  type: 'phone',
                                  id: p.id,
                                  label: p.phone,
                                })
                              }
                            >
                              <Trash2 className="mr-1.5 size-3.5" />
                              Remove Phone
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Email Addresses Sub-block */}
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Mail className="size-3.5 text-primary" aria-hidden="true" /> Email Addresses (
              {emails.length})
            </span>
            {canManage && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs px-2 gap-1 text-primary hover:text-primary"
                onClick={() => {
                  setEmailIsPrimary(emails.length === 0);
                  setAddEmailOpen(true);
                }}
              >
                <Plus className="size-3" aria-hidden="true" /> Add Email
              </Button>
            )}
          </div>

          {emails.length === 0 ? (
            <p className="text-xs italic text-muted-foreground py-2">No email address on file.</p>
          ) : (
            <ul className="space-y-2">
              {emails.map((e) => {
                const isVerified = e.verificationStatus === 'VERIFIED';
                return (
                  <li
                    key={e.id}
                    className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{e.email}</span>

                      {e.isPrimary && (
                        <Badge
                          variant="outline"
                          className="bg-primary/10 text-primary border-primary/20 text-[10px] py-0 px-1.5 font-medium"
                        >
                          Primary
                        </Badge>
                      )}

                      {isVerified ? (
                        <span
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
                          title={formatVerificationSource(e.verificationSource)}
                        >
                          <CheckCircle2 className="size-3" aria-hidden="true" />
                          Verified
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Unverified</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {/* Copy */}
                      <button
                        type="button"
                        onClick={() => copyText(e.id, e.email)}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Copy email"
                      >
                        {copiedId === e.id ? (
                          <Check className="size-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                      </button>

                      {/* Direct Mailto Link */}
                      <a
                        href={`mailto:${e.email}`}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary"
                        title="Send email"
                      >
                        <Mail className="size-3.5" />
                      </a>

                      {/* Dropdown Options */}
                      {canManage && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <button
                                type="button"
                                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <MoreVertical className="size-3.5" />
                              </button>
                            }
                          />
                          <DropdownMenuContent align="end" className="text-xs">
                            {!e.isPrimary && (
                              <DropdownMenuItem onClick={() => handleSetPrimaryEmail(e.id)}>
                                Set as Primary Email
                              </DropdownMenuItem>
                            )}
                            {!isVerified && (
                              <DropdownMenuItem
                                onClick={() =>
                                  openVerifyDialog({
                                    type: 'email',
                                    id: e.id,
                                    value: e.email,
                                  })
                                }
                              >
                                <ShieldCheck className="mr-1.5 size-3.5 text-emerald-600" />
                                Verify Email...
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-rose-600 focus:text-rose-600 cursor-pointer"
                              onClick={() =>
                                setDeleteTarget({
                                  type: 'email',
                                  id: e.id,
                                  label: e.email,
                                })
                              }
                            >
                              <Trash2 className="mr-1.5 size-3.5" />
                              Remove Email
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Add Phone Sheet */}
      <Sheet open={addPhoneOpen} onOpenChange={setAddPhoneOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Add Customer Phone</SheetTitle>
            <SheetDescription>
              Record an additional phone number for this customer. Bangladeshi numbers (01...) will
              be automatically normalized.
            </SheetDescription>
          </SheetHeader>
          {phoneError && (
            <div className="mx-4 rounded-md border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
              {phoneError}
            </div>
          )}
          <form onSubmit={handleAddPhone} className="flex flex-1 flex-col gap-4 px-4 pb-4">
            <div className="space-y-2">
              <Label htmlFor="new-phone">Phone Number</Label>
              <Input
                id="new-phone"
                type="tel"
                placeholder="01712345678"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                required
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="phone-primary-check"
                checked={phoneIsPrimary}
                onChange={(e) => setPhoneIsPrimary(e.target.checked)}
                className="size-4 rounded border-input"
              />
              <Label htmlFor="phone-primary-check" className="text-xs font-normal">
                Set as Primary Phone for this customer
              </Label>
            </div>
            <SheetFooter className="mt-auto px-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddPhoneOpen(false)}
                disabled={phoneBusy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={phoneBusy || !phoneInput.trim()}>
                {phoneBusy ? 'Adding...' : 'Add Phone'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {/* Add Email Sheet */}
      <Sheet open={addEmailOpen} onOpenChange={setAddEmailOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Add Customer Email</SheetTitle>
            <SheetDescription>
              Record an additional email address for order notifications and identity resolution.
            </SheetDescription>
          </SheetHeader>
          {emailError && (
            <div className="mx-4 rounded-md border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
              {emailError}
            </div>
          )}
          <form onSubmit={handleAddEmail} className="flex flex-1 flex-col gap-4 px-4 pb-4">
            <div className="space-y-2">
              <Label htmlFor="new-email">Email Address</Label>
              <Input
                id="new-email"
                type="email"
                placeholder="customer@example.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                required
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="email-primary-check"
                checked={emailIsPrimary}
                onChange={(e) => setEmailIsPrimary(e.target.checked)}
                className="size-4 rounded border-input"
              />
              <Label htmlFor="email-primary-check" className="text-xs font-normal">
                Set as Primary Email for this customer
              </Label>
            </div>
            <SheetFooter className="mt-auto px-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddEmailOpen(false)}
                disabled={emailBusy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={emailBusy || !emailInput.trim()}>
                {emailBusy ? 'Adding...' : 'Add Email'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {/* Verify Dialog */}
      <Dialog
        open={Boolean(verifyTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setVerifyTarget(null);
            setVerifyError('');
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Verify {verifyTarget?.type === 'phone' ? 'Phone Number' : 'Email Address'}
            </DialogTitle>
            <DialogDescription>
              Confirm authoritative verification for{' '}
              <span className="font-semibold text-foreground">{verifyTarget?.value}</span>.
            </DialogDescription>
          </DialogHeader>
          {verifyError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive"
            >
              {verifyError}
            </div>
          )}
          <form onSubmit={handleVerifySubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="verify-source">Verification Source / Method</Label>
              <NativeSelect
                id="verify-source"
                value={verifySource}
                onChange={(e) => setVerifySource(e.target.value)}
              >
                {(verifyTarget?.type === 'email'
                  ? EMAIL_VERIFICATION_OPTIONS
                  : PHONE_VERIFICATION_OPTIONS
                ).map((option) => (
                  <NativeSelectOption key={option.value} value={option.value}>
                    {option.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setVerifyTarget(null);
                  setVerifyError('');
                }}
                disabled={verifyBusy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={verifyBusy}>
                {verifyBusy ? 'Verifying...' : 'Confirm Verification'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Contact Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Remove {deleteTarget?.type === 'phone' ? 'Phone Number' : 'Email Address'}
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to remove{' '}
              <span className="font-semibold text-foreground font-mono">{deleteTarget?.label}</span>
              ? This contact will no longer be linked to this customer for communications or
              identity resolution.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteBusy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDeleteContact()}
              disabled={deleteBusy}
            >
              {deleteBusy ? 'Removing...' : 'Confirm Remove'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
