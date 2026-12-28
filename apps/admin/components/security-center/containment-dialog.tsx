'use client';

import { useState, type FormEvent } from 'react';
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
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';

export type ContainmentAction =
  | { action: 'block'; value: string }
  | { action: 'revoke'; value: string }
  | { action: 'lockdown'; enabled: boolean; value: '' }
  | { action: 'probe_policy'; value: string; seconds: number };

export function ContainmentDialog({
  action,
  organizationId,
  currentIp,
  onClose,
  onSaved,
}: {
  action: ContainmentAction;
  organizationId: string;
  currentIp: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(action.value);
  const [duration, setDuration] = useState(
    action.action === 'probe_policy' ? String(action.seconds) : '3600',
  );
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const title =
    action.action === 'block'
      ? 'Block a source'
      : action.action === 'revoke'
        ? 'Revoke this block'
        : action.action === 'probe_policy'
          ? 'Save probe policy'
          : action.enabled
            ? 'Enable emergency lockdown'
            : 'End emergency lockdown';
  const current = action.action === 'block' && currentIp && value.trim() === currentIp;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || current) return;
    setError('');
    setSaving(true);
    try {
      const seconds =
        action.action === 'block' || action.action === 'probe_policy'
          ? duration === 'permanent'
            ? null
            : Number(duration)
          : action.action === 'lockdown' && action.enabled
            ? 3600
            : null;
      await fetchApiData(
        '/admin/security-center/actions',
        {
          method: 'POST',
          headers: { 'x-organization-id': organizationId },
          body: JSON.stringify({ action: action.action, value, seconds, reason }),
        },
        { requireData: true },
      );
      onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Security action could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {action.action === 'block' &&
              'The restriction applies to Maevelle API traffic and Storefront pages from this source.'}
            {action.action === 'revoke' &&
              'Requests from this source can resume, subject to the standard protections.'}
            {action.action === 'lockdown' &&
              (action.enabled
                ? 'Sensitive flows use tighter limits for one hour. Configured bot verification is required on supported public forms.'
                : 'Sensitive flows will return to their usual protections.')}
            {action.action === 'probe_policy' &&
              'Set how many distinct missing paths in one minute trigger temporary containment.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          {action.action === 'block' && (
            <>
              <label className="grid gap-1.5">
                IP address or CIDR
                <Input
                  className="font-mono"
                  required
                  maxLength={80}
                  spellCheck={false}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
              <label className="grid gap-1.5">
                Duration
                <NativeSelect
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                >
                  <option value="3600">1 hour</option>
                  <option value="86400">24 hours</option>
                  <option value="604800">7 days</option>
                  <option value="permanent">Permanent</option>
                </NativeSelect>
              </label>
            </>
          )}
          {action.action === 'probe_policy' && (
            <>
              <label className="grid gap-1.5">
                Distinct missing paths
                <Input
                  className="font-mono tabular-nums"
                  type="number"
                  min={10}
                  max={30}
                  required
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
              <label className="grid gap-1.5">
                Automatic block duration
                <NativeSelect
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                >
                  <option value="900">15 minutes</option>
                  <option value="1800">30 minutes</option>
                  <option value="3600">1 hour</option>
                </NativeSelect>
              </label>
            </>
          )}
          <label className="grid gap-1.5">
            Reason
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              minLength={3}
              maxLength={300}
            />
          </label>
          {(error || current) && (
            <p className="text-destructive" role="alert">
              {error || 'Your current IP address is protected.'}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || Boolean(current) || reason.trim().length < 3}
              variant={
                action.action === 'revoke' || action.action === 'probe_policy'
                  ? 'default'
                  : 'destructive'
              }
            >
              {saving ? 'Saving…' : title}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
