'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Clock, Send, ShieldCheck, UserPlus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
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
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

import { useTeam } from './team-context';
import { TeamPermissionsEditor, type PermissionsEditorValue } from './team-permissions-editor';
import { formatIamErrorMessage } from './team-types';

export function TeamInviteDialog({
  onInvited,
  trigger,
}: {
  readonly onInvited: (message: string) => Promise<void> | void;
  readonly trigger?: React.ComponentProps<typeof SheetTrigger>['render'];
}) {
  const { request, canInvite, loadingMetadata, metadataError, reloadMetadata } = useTeam();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [permissions, setPermissions] = useState<PermissionsEditorValue>({
    capabilityCodes: [],
    scopes: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lastRequest = useRef<{ body: string; key: string } | null>(null);

  const isDirty = Boolean(
    email.trim() ||
    displayName.trim() ||
    expiresInHours !== 72 ||
    permissions.capabilityCodes.length,
  );

  function resetForm() {
    setEmail('');
    setDisplayName('');
    setExpiresInHours(72);
    setPermissions({ capabilityCodes: [], scopes: [] });
    setError(null);
    lastRequest.current = null;
  }

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    isDirty,
    isSubmitting: submitting,
    onOpenChange: setOpen,
    onClose: resetForm,
    confirmTitle: 'Discard team invitation?',
    confirmDescription: 'You have entered invitation details. Closing now will discard them.',
  });

  if (!canInvite) return null;

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = displayName.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please provide a valid work email address.');
      return;
    }
    if (!cleanName) {
      setError('Please provide a display name.');
      return;
    }
    if (loadingMetadata || metadataError || permissions.capabilityCodes.length === 0) {
      setError('Select a role preset or at least one permission to give this member access.');
      return;
    }

    setSubmitting(true);
    try {
      const body = JSON.stringify({
        email: cleanEmail,
        displayName: cleanName,
        capabilityCodes: permissions.capabilityCodes,
        scopes: permissions.scopes,
        expiresInHours,
      });
      // An uncertain request can be retried without creating another invitation.
      if (lastRequest.current?.body !== body) {
        const randomBytes = crypto.getRandomValues(new Uint8Array(16));
        lastRequest.current = {
          body,
          key: Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, '0')).join(''),
        };
      }
      const { data } = await request<{ data: { emailDeliveryEnabled: boolean } }>(
        '/admin/team/invitations',
        {
          method: 'POST',
          headers: { 'idempotency-key': lastRequest.current.key },
          body,
        },
      );

      setOpen(false);
      resetForm();
      await onInvited(
        data.emailDeliveryEnabled
          ? `Invitation queued for ${cleanEmail}. Track email delivery in Invitations.`
          : `Invitation queued for ${cleanEmail}. Email delivery is disabled in this environment.`,
      );
    } catch (err) {
      setError(formatIamErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetTrigger render={trigger ?? <Button />}>
          {!trigger ? (
            <>
              <UserPlus aria-hidden="true" /> Invite team member
            </>
          ) : null}
        </SheetTrigger>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
          <SheetHeader className="shrink-0 border-b border-border px-6 py-4 text-left">
            <SheetTitle>Invite team member</SheetTitle>
            <SheetDescription>
              Send a single-use link to your colleague and choose what they can access in Admin.
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={handleInvite} className="flex min-h-0 flex-1 flex-col">
            <SheetBody className="space-y-5 px-6 py-5">
              {/* Personal Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-name">Full name or display name</Label>
                  <Input
                    id="invite-name"
                    required
                    maxLength={160}
                    placeholder="e.g. Asif Rahman"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-email">Work email address</Label>
                  <Input
                    id="invite-email"
                    type="email"
                    required
                    maxLength={320}
                    placeholder="colleague@maevelle.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              {/* Invitation Expiration Period */}
              <div className="space-y-1.5">
                <Label htmlFor="invite-expiry" className="flex items-center gap-1.5">
                  <Clock className="size-4 text-muted-foreground" />
                  Invitation validity period
                </Label>
                <NativeSelect
                  id="invite-expiry"
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value))}
                >
                  <option value={24}>24 hours (Urgent onboarding)</option>
                  <option value={72}>72 hours (Recommended standard)</option>
                  <option value={168}>7 days (Extended onboarding window)</option>
                </NativeSelect>
              </div>

              {/* Permission Presets & Capabilities */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-sm font-semibold">
                      Access capabilities &amp; location scopes
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Select a role preset or customize the exact capabilities and warehouse
                      restrictions.
                    </p>
                  </div>
                </div>

                {loadingMetadata ? (
                  <p role="status">Loading permissions…</p>
                ) : metadataError ? (
                  <div className="space-y-2">
                    <p role="alert" className="text-sm text-destructive">
                      {metadataError}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void reloadMetadata()}
                    >
                      Retry loading permissions
                    </Button>
                  </div>
                ) : (
                  <TeamPermissionsEditor
                    value={permissions}
                    onChange={setPermissions}
                    showPresetSelector={true}
                  />
                )}
              </div>

              {/* Security Notice */}
              <div className="rounded-md border border-border/70 bg-muted/30 p-3 flex items-start gap-2.5 text-xs text-muted-foreground">
                <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
                <span>
                  The recipient can accept the invitation, set a password if they need an account,
                  and sign in with their own email. Their access is limited to the permissions
                  above.
                </span>
              </div>

              {error ? (
                <div
                  className="rounded-md bg-destructive/15 border border-destructive/30 p-3 text-sm text-destructive"
                  role="alert"
                >
                  {error}
                </div>
              ) : null}
            </SheetBody>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-6 py-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:pb-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  submitting ||
                  loadingMetadata ||
                  Boolean(metadataError) ||
                  !email ||
                  !displayName ||
                  !permissions.capabilityCodes.length
                }
              >
                <Send className="size-4" />
                {submitting ? 'Generating invitation…' : 'Send invitation'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {discardConfirmDialog}
    </>
  );
}
