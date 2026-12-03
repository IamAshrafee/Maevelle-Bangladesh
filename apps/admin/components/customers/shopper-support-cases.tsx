'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  shopperSupportCategories,
  shopperSupportStatuses,
  type AdminShopperDetail,
  type ShopperSupportCase,
  type ShopperSupportCategory,
  type ShopperSupportStatus,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { PagePanel } from '@/components/ui/page-shell';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { StatusBadge } from '@/components/status-badge';
import { fetchApiData } from '@/lib/api';
import { useAdminCapability } from '@/components/admin-capabilities';
import { CustomerFollowUpDialog } from './customer-follow-up-dialog';
import { shopperDate } from './shopper-account-display';

const names: Record<ShopperSupportCategory, string> = {
  VERIFICATION: 'Verification email',
  RESET: 'Password reset',
  EMAIL_CHANGE: 'Sign-in email change',
  COMPROMISE: 'Suspected compromise',
  SUSPENSION: 'Suspension review',
  LOST_INBOX: 'Lost inbox access',
  ASSOCIATION: 'Account association',
  GUEST_ORDER: 'Missing guest order',
  ACCOUNT_SUPPORT: 'Storefront account help',
  ORDER_SUPPORT: 'Storefront order help',
};
const safeClose = new Set([
  'VERIFICATION',
  'RESET',
  'EMAIL_CHANGE',
  'GUEST_ORDER',
  'ACCOUNT_SUPPORT',
  'ORDER_SUPPORT',
]);
const completed = new Set(['RESOLVED', 'DECLINED']);
type Option = { id: string; name: string };
function dueValue(value: string | null | undefined) {
  return value
    ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60_000)
        .toISOString()
        .slice(0, 16)
    : '';
}

export function ShopperSupportCases({
  shopperId,
  customerId,
  isReadOnly,
  associationStatus,
  onUpdated,
}: {
  shopperId: string;
  customerId?: string | undefined;
  isReadOnly: boolean;
  associationStatus: AdminShopperDetail['associationStatus'];
  onUpdated: () => void;
}) {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ items: ShopperSupportCase[]; hasMore: boolean }>();
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<{ record?: ShopperSupportCase; requestId: string }>();
  const root = '/admin/shopper-accounts/' + shopperId + '/support-cases';
  useEffect(() => {
    const abort = new AbortController();
    void fetchApiData<{ items: ShopperSupportCase[]; hasMore: boolean }>(root + '?page=' + page, {
      signal: abort.signal,
    })
      .then((data) => {
        if (!abort.signal.aborted) {
          setResult(data);
          setError('');
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setError('Support cases could not be loaded.');
      });
    return () => abort.abort();
  }, [root, page, reload]);
  return (
    <PagePanel id="shopper-support" className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Shopper support</h2>
        {!isReadOnly && (
          <Button size="sm" onClick={() => setEditor({ requestId: crypto.randomUUID() })}>
            Open case
          </Button>
        )}
      </div>
      {error && (
        <div role="alert">
          <p>{error}</p>
          <Button variant="outline" onClick={() => setReload((value) => value + 1)}>
            Retry
          </Button>
        </div>
      )}
      {!result && !error && <p role="status">Loading support cases…</p>}
      {result?.items.length === 0 && (
        <p className="text-sm text-muted-foreground">No support cases on this page.</p>
      )}
      <ul className="divide-y">
        {result?.items.map((record) => (
          <li key={record.id} className="space-y-1 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{names[record.category]}</strong>
              <StatusBadge status={record.status} />
            </div>
            <p className="break-words">{record.reason}</p>
            <p className="text-muted-foreground">
              {record.assigneeName ?? 'Unassigned'} ·{' '}
              <span className="font-mono tabular-nums">Due {shopperDate(record.dueAt)}</span>
            </p>
            {record.resolution && <p className="break-words">{record.resolution}</p>}
            {record.orderId && (
              <div>
                <Link className="underline" href={'/orders/' + record.orderId}>
                  Open order
                </Link>
              </div>
            )}
            {record.conversationId && (
              <Link className="underline" href={'/messaging?conversation=' + record.conversationId}>
                Open conversation
              </Link>
            )}
            {!isReadOnly && !completed.has(record.status) && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditor({ record, requestId: record.id })}
                >
                  Update case
                </Button>
                {customerId && (
                  <CustomerFollowUpDialog
                    customerId={customerId}
                    onUpdated={onUpdated}
                    suggested={{
                      title: 'Shopper support · ' + names[record.category],
                      details: 'Case ' + record.id,
                      dueAt: dueValue(record.dueAt),
                      ...(record.assignedMembershipId
                        ? { assigneeId: record.assignedMembershipId }
                        : {}),
                    }}
                  />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        {page > 1 && (
          <Button size="sm" variant="outline" onClick={() => setPage((value) => value - 1)}>
            Previous
          </Button>
        )}
        {result?.hasMore && (
          <Button size="sm" variant="outline" onClick={() => setPage((value) => value + 1)}>
            Next
          </Button>
        )}
      </div>
      {editor && (
        <CaseEditor
          root={root}
          shopperId={shopperId}
          record={editor.record}
          associationStatus={associationStatus}
          requestId={editor.requestId}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined);
            setPage(1);
            setReload((value) => value + 1);
            onUpdated();
          }}
        />
      )}
    </PagePanel>
  );
}

function CaseEditor({
  root,
  shopperId,
  record,
  associationStatus,
  requestId,
  onClose,
  onSaved,
}: {
  root: string;
  shopperId: string;
  record?: ShopperSupportCase | undefined;
  associationStatus: AdminShopperDetail['associationStatus'];
  requestId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const canManageAccess = useAdminCapability('customers.shopper.access.manage');
  const reviewer = useAdminCapability('customers.shopper.recovery.review');
  const canLink = useAdminCapability('messaging.inbox.view_all');
  const [assignees, setAssignees] = useState<Option[]>();
  const [conversations, setConversations] = useState<Option[]>();
  const [status, setStatus] = useState<ShopperSupportStatus>(record?.status ?? 'OPEN');
  const [decision, setDecision] = useState<'UNLINK' | 'RESTORE_PREVIOUS_LINK' | ''>('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    void fetchApiData<Option[]>('/admin/shopper-support/assignees', { signal: abort.signal })
      .then(setAssignees)
      .catch(() => {});
    if (canLink)
      void fetchApiData<Option[]>('/admin/shopper-accounts/' + shopperId + '/conversations', {
        signal: abort.signal,
      })
        .then(setConversations)
        .catch(() => {});
    return () => abort.abort();
  }, [canLink, shopperId]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const due = form.get('dueAt')?.toString();
    const values = {
      dueAt: due ? new Date(due).toISOString() : null,
      ...(assignees ? { assignedMembershipId: form.get('assignee') || null } : {}),
      ...(conversations &&
      (!record?.conversationId || conversations.some((entry) => entry.id === record.conversationId))
        ? { conversationId: form.get('conversation') || null }
        : {}),
    };
    setBusy(true);
    setFeedback('');
    try {
      if (decision && record) {
        await fetchApiData(root + '/' + record.id + '/association-decision', {
          method: 'POST',
          body: JSON.stringify({
            decision,
            version: record.version,
            reason: form.get('resolution'),
          }),
        });
        onSaved();
        return;
      }
      await fetchApiData(record ? root + '/' + record.id : root, {
        method: record ? 'PATCH' : 'POST',
        body: JSON.stringify(
          record
            ? {
                ...values,
                version: record.version,
                status,
                ...(completed.has(status) ? { resolution: form.get('resolution') } : {}),
              }
            : { ...values, category: form.get('category'), reason: form.get('reason'), requestId },
        ),
      });
      onSaved();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Case could not be saved.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{record ? 'Update support case' : 'Open support case'}</DialogTitle>
          <DialogDescription>
            Record the issue and next action. Keep passwords, verification links and private
            documents out of case notes.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(event) => void save(event)}>
          {record ? (
            <div>
              <Label htmlFor="case-status">Status</Label>
              <NativeSelect
                id="case-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as ShopperSupportStatus)}
              >
                {shopperSupportStatuses
                  .filter(
                    (value) => !completed.has(value) || reviewer || safeClose.has(record.category),
                  )
                  .map((value) => (
                    <NativeSelectOption key={value} value={value}>
                      {value.toLowerCase().replaceAll('_', ' ')}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </div>
          ) : (
            <>
              <div>
                <Label htmlFor="case-category">Issue</Label>
                <NativeSelect id="case-category" name="category">
                  {shopperSupportCategories
                    .filter((value) => value !== 'ACCOUNT_SUPPORT' && value !== 'ORDER_SUPPORT')
                    .map((value) => (
                      <NativeSelectOption key={value} value={value}>
                        {names[value]}
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </div>
              <div>
                <Label htmlFor="case-reason">Reason</Label>
                <Textarea id="case-reason" name="reason" required minLength={3} maxLength={500} />
              </div>
            </>
          )}
          <div>
            <Label htmlFor="case-assignee">Assignee</Label>
            <NativeSelect
              id="case-assignee"
              name="assignee"
              disabled={!assignees}
              defaultValue={record?.assignedMembershipId ?? ''}
            >
              <NativeSelectOption value="">Unassigned</NativeSelectOption>
              {assignees?.map((entry) => (
                <NativeSelectOption key={entry.id} value={entry.id}>
                  {entry.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {conversations && (
            <div>
              <Label htmlFor="case-conversation">Customer conversation</Label>
              <NativeSelect
                id="case-conversation"
                name="conversation"
                defaultValue={record?.conversationId ?? ''}
              >
                <NativeSelectOption value="">None</NativeSelectOption>
                {conversations.map((entry) => (
                  <NativeSelectOption key={entry.id} value={entry.id}>
                    {entry.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          )}
          <div>
            <Label htmlFor="case-due">Follow up by</Label>
            <Input
              id="case-due"
              name="dueAt"
              type="datetime-local"
              defaultValue={dueValue(record?.dueAt)}
            />
          </div>
          {reviewer &&
            canManageAccess &&
            record?.category === 'ASSOCIATION' &&
            record.status === 'IN_REVIEW' &&
            associationStatus &&
            associationStatus !== 'SUSPENDED' && (
              <div>
                <Label htmlFor="association-decision">Association decision</Label>
                <NativeSelect
                  id="association-decision"
                  value={decision}
                  onChange={(event) => setDecision(event.target.value as typeof decision)}
                >
                  <NativeSelectOption value="">Record case status only</NativeSelectOption>
                  <NativeSelectOption
                    value={associationStatus === 'ACTIVE' ? 'UNLINK' : 'RESTORE_PREVIOUS_LINK'}
                  >
                    {associationStatus === 'ACTIVE'
                      ? 'Remove access to this customer'
                      : 'Restore the original shopper association'}
                  </NativeSelectOption>
                </NativeSelect>
                <p className="mt-1 text-xs text-muted-foreground">
                  This signs the shopper out. Existing orders, carts, and Wishlist ownership stay
                  with their original records.
                </p>
              </div>
            )}
          {(completed.has(status) || decision) && (
            <div>
              <Label htmlFor="case-resolution">Resolution</Label>
              <Textarea
                name="resolution"
                id="case-resolution"
                required
                minLength={3}
                maxLength={500}
              />
            </div>
          )}
          {record?.category === 'LOST_INBOX' && (
            <p className="text-sm text-muted-foreground">
              Record the review or escalation here. Closing a case does not replace sign-in
              credentials.
            </p>
          )}
          {feedback && (
            <p role="alert" className="text-sm text-destructive">
              {feedback}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Save case
            </Button>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
