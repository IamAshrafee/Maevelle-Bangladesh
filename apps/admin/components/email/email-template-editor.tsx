'use client';

import { useState } from 'react';
import { useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmailPreviewFrame } from './email-preview-frame';
import { fetchEmailApi, type EmailPreviewResponse } from './email-types';

type TemplateCopy = { subject: string; heading: string; message: string; cta: string };
type Version = TemplateCopy & {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'SUPERSEDED';
  created_at: string;
};
type VersionList = {
  defaultCopy: TemplateCopy;
  versions: Version[];
  active: Version | null;
  pagination: { page: number; pageSize: number; totalItems: number };
};

export function EmailTemplateEditor({
  templateKey,
  eventType,
  onPublished,
}: {
  readonly templateKey: string;
  readonly eventType: string;
  readonly onPublished?: (() => void) | undefined;
}) {
  const context = useAdminContext();
  const security =
    templateKey.startsWith('shopper-') ||
    templateKey.startsWith('staff-') ||
    templateKey === 'review-invitation' || templateKey === 'review-response';
  const canManage = security
    ? context.isOwner
    : context.isOwner || context.capabilities.includes('notifications.manage');
  const usesButton =
    !templateKey.startsWith('staff-') && templateKey !== 'shopper-email-changed-notice';
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<VersionList>();
  const [copy, setCopy] = useState<TemplateCopy>();
  const [selectedId, setSelectedId] = useState<string>();
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<EmailPreviewResponse>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const selected =
    list?.versions.find((item) => item.id === selectedId) ??
    (list?.active?.id === selectedId ? list?.active : undefined);
  const endpoint = `/admin/email/templates/${encodeURIComponent(templateKey)}/versions`;

  async function load(preferredId?: string, page = 1) {
    const result = await fetchEmailApi<{ data: VersionList }>(`${endpoint}?page=${page}`);
    setList(result.data);
    const next = result.data.versions.find((item) => item.id === preferredId) ?? result.data.active;
    setSelectedId(next?.id);
    setCopy(
      next
        ? { subject: next.subject, heading: next.heading, message: next.message, cta: next.cta }
        : result.data.defaultCopy,
    );
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The action could not be completed.');
    } finally {
      setBusy(false);
    }
  }
  function selectVersion(version?: Version) {
    setSelectedId(version?.id);
    setPreview(undefined);
    setNotice('');
    setCopy(
      version
        ? {
            subject: version.subject,
            heading: version.heading,
            message: version.message,
            cta: version.cta,
          }
        : list?.defaultCopy,
    );
  }
  function change(field: keyof TemplateCopy, value: string) {
    setCopy((previous) => (previous ? { ...previous, [field]: value } : previous));
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next)
          void run(async () => {
            setPreview(undefined);
            await load();
          });
      }}
    >
      <DialogTrigger render={<Button size="sm" variant="secondary" />}>
        Versions &amp; edit
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{security ? 'Protected email versions' : 'Order email versions'}</DialogTitle>
          <DialogDescription>
            Edit the text, save a draft, preview it, then publish when ready. Already-created emails
            keep their original content.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-success">
            {notice}
          </p>
        )}
        {list && copy && (
          <div className="space-y-5">
            <div className="space-y-2">
              <h3 className="font-semibold">Choose a starting version</h3>
              <p className="text-sm text-muted-foreground">
                Currently sending:{' '}
                {list.active ? `version ${list.active.version}` : 'built-in version 1'}.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={!selectedId ? 'default' : 'outline'}
                  onClick={() => selectVersion()}
                  disabled={busy}
                >
                  Built-in version 1
                </Button>
                {list.versions.map((version) => (
                  <Button
                    type="button"
                    size="sm"
                    key={version.id}
                    variant={selectedId === version.id ? 'default' : 'outline'}
                    onClick={() => selectVersion(version)}
                    disabled={busy}
                  >
                    v{version.version} · {version.status.toLowerCase()}
                  </Button>
                ))}
              </div>
              {list.pagination.totalItems > list.pagination.pageSize && (
                <div className="flex items-center gap-2 text-sm">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || list.pagination.page <= 1}
                    onClick={() => void run(() => load(undefined, list.pagination.page - 1))}
                  >
                    Previous
                  </Button>
                  <span>
                    Page {list.pagination.page} of{' '}
                    {Math.ceil(list.pagination.totalItems / list.pagination.pageSize)}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={
                      busy ||
                      list.pagination.page * list.pagination.pageSize >= list.pagination.totalItems
                    }
                    onClick={() => void run(() => load(undefined, list.pagination.page + 1))}
                  >
                    Next
                  </Button>
                </div>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Changes do not affect sending until you save a draft and publish it.{' '}
              {security ? (
                'The event details, required link or code, and safety warning remain included. Only owners can edit this template.'
              ) : (
                <>In the subject, use {'{{orderNumber}}'} to show the order number.</>
              )}
            </p>
            {(['subject', 'heading', 'message', 'cta'] as const)
              .filter((field) => (field !== 'cta' || usesButton) && (field !== 'subject' || templateKey !== 'staff-security-notice'))
              .map((field) => (
                <div key={field} className="space-y-1.5">
                  <Label htmlFor={`template-${field}`}>
                    {field === 'cta' ? 'Button text' : field[0]!.toUpperCase() + field.slice(1)}
                  </Label>
                  {field === 'message' ? (
                    <Textarea
                      id={`template-${field}`}
                      value={copy[field]}
                      onChange={(e) => change(field, e.target.value)}
                      maxLength={2000}
                      disabled={!canManage || busy}
                    />
                  ) : (
                    <Input
                      id={`template-${field}`}
                      value={copy[field]}
                      onChange={(e) => change(field, e.target.value)}
                      maxLength={field === 'subject' ? 180 : field === 'heading' ? 160 : 80}
                      disabled={!canManage || busy}
                    />
                  )}
                </div>
              ))}
            {canManage && (
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const result = await fetchEmailApi<{ data: { id: string; version: number } }>(
                      endpoint,
                      { method: 'POST', body: JSON.stringify(copy) },
                    );
                    await load(result.data.id);
                    setPreview(undefined);
                    setNotice(
                      `Draft version ${result.data.version} saved. Preview it before publishing.`,
                    );
                  })
                }
              >
                Save as new draft
              </Button>
            )}
            {selected && (
              <div className="space-y-3 border-t pt-4">
                <p className="text-sm">Preview uses the saved version, not unsaved edits above.</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = await fetchEmailApi<{ data: EmailPreviewResponse }>(
                        `/admin/email/templates/${encodeURIComponent(eventType)}/preview`,
                        {
                          method: 'POST',
                          body: JSON.stringify({
                            fixtureKey: 'multi-item',
                            previewVersionId: selected.id,
                          }),
                        },
                      );
                      setPreview(result.data);
                    })
                  }
                >
                  Preview saved version
                </Button>
                {preview && (
                  <EmailPreviewFrame
                    subject={preview.subject}
                    html={preview.html}
                    text={preview.text}
                    templateKey={preview.templateKey}
                    templateVersion={preview.templateVersion}
                    qa={preview.qa}
                    isSampleFixture
                  />
                )}
                {canManage && selected.status !== 'PUBLISHED' && (
                  <div className="space-y-2 border-t pt-4">
                    <Label htmlFor="template-publish-reason">Reason for publishing</Label>
                    <Input
                      id="template-publish-reason"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={500}
                      placeholder="For example: Update order wording"
                    />
                    <p className="text-sm text-muted-foreground">
                      Publishing changes future emails for this event. Messages already queued keep
                      their original version.
                    </p>
                    <Button
                      type="button"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() =>
                        void run(async () => {
                          await fetchEmailApi(`${endpoint}/${selected.id}/publish`, {
                            method: 'POST',
                            body: JSON.stringify({ reason: reason.trim() }),
                          });
                          await load(selected.id);
                          setReason('');
                          setNotice(`Version ${selected.version} is now published.`);
                          onPublished?.();
                        })
                      }
                    >
                      {selected.status === 'SUPERSEDED'
                        ? 'Restore this version'
                        : 'Publish this version'}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
