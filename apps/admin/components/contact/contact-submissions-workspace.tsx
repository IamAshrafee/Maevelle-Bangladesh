'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  contactSubmissionStatuses,
  type ContactSubmissionDetailDto,
  type ContactSubmissionsPageDto,
  type ContactSubmissionStatus,
} from '@maevelle/contracts';
import {
  Check,
  Copy,
  ExternalLink,
  Mail,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import { useAdminCapability } from '@/components/admin-capabilities';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  LoadingState,
  PageActions,
  PageDescription,
  PageHeader,
  PagePanel,
  PageTitle,
} from '@/components/ui/page-shell';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';

type FilterTab = 'ALL' | 'EMAIL_FAILED' | ContactSubmissionStatus;

const FILTER_TABS: readonly { readonly id: FilterTab; readonly label: string }[] = [
  { id: 'ALL', label: 'Active' },
  { id: 'NEW', label: 'New' },
  { id: 'IN_PROGRESS', label: 'In Progress' },
  { id: 'REPLIED', label: 'Replied' },
  { id: 'RESOLVED', label: 'Resolved' },
  { id: 'EMAIL_FAILED', label: 'Email Failed' },
  { id: 'SPAM', label: 'Spam' },
  { id: 'ARCHIVED', label: 'Archived' },
];

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Dhaka',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ContactSubmissionsWorkspace() {
  const canManage = useAdminCapability('contact.submissions.manage');
  const canSettings = useAdminCapability('contact.settings.manage');
  const router = useRouter();
  const searchParams = useSearchParams();
  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);

  const [statusFilter, setStatusFilter] = useState<FilterTab>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<ContactSubmissionsPageDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(() =>
    searchParams.get('submission'),
  );

  // Sync deep-link ?submission=<id> when navigating from a notification link.
  useEffect(() => {
    const paramId = searchParams.get('submission');
    if (paramId && paramId !== selectedId) {
      setSelectedId(paramId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const closeDetailDrawer = useCallback(() => {
    setSelectedId(null);
    if (searchParams.has('submission')) {
      const next = new URLSearchParams(searchParams.toString());
      next.delete('submission');
      const qs = next.toString();
      router.replace(qs ? `/contact?${qs}` : '/contact', { scroll: false });
    }
  }, [router, searchParams]);
  const [detail, setDetail] = useState<ContactSubmissionDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [draftStatus, setDraftStatus] = useState<ContactSubmissionStatus>('NEW');
  const [draftNote, setDraftNote] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [replyStatus, setReplyStatus] = useState<'REPLIED' | 'RESOLVED'>('REPLIED');
  const [sendingReply, setSendingReply] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadList = useCallback(
    async (background = false) => {
      const reqId = ++listRequestRef.current;
      if (background) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          status: statusFilter,
          page: String(page),
          pageSize: '20',
        });
        if (searchQuery) params.set('search', searchQuery);
        const result = await fetchApiData<ContactSubmissionsPageDto>(
          `/admin/contact/submissions?${params.toString()}`,
        );
        if (reqId !== listRequestRef.current) return;
        // Clamp page if the last row on page 2+ was moved to Spam/Archived.
        if (result.items.length === 0 && page > result.totalPages && result.totalPages >= 1) {
          setPage(result.totalPages);
          return;
        }
        setData(result);
      } catch (err) {
        if (reqId !== listRequestRef.current) return;
        setError(err instanceof Error ? err.message : 'Could not load contact submissions.');
      } finally {
        if (reqId === listRequestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [page, searchQuery, statusFilter],
  );

  useEffect(() => {
    void loadList(data !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadList]);

  const loadDetail = useCallback(async (id: string) => {
    const reqId = ++detailRequestRef.current;
    setDetailLoading(true);
    setDetailError(null);
    setActionMessage(null);
    try {
      const item = await fetchApiData<ContactSubmissionDetailDto>(
        `/admin/contact/submissions/${encodeURIComponent(id)}`,
      );
      if (reqId !== detailRequestRef.current) return;
      setDetail(item);
      setDraftStatus(item.status);
      setDraftNote(item.internalNote);
      setReplySubject(`Re: Your Maevelle inquiry (${item.reference})`);
      setReplyBody('');
      setReplyStatus('REPLIED');
      // Optimistically clear unread dot in the list once detail marks it read server-side.
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((row) =>
                row.id === id && row.unread ? { ...row, unread: false } : row,
              ),
            }
          : prev,
      );
    } catch (err) {
      if (reqId !== detailRequestRef.current) return;
      setDetailError(err instanceof Error ? err.message : 'Could not load inquiry details.');
    } finally {
      if (reqId === detailRequestRef.current) {
        setDetailLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  async function handleSaveMeta() {
    if (!detail || !canManage || savingMeta) return;
    setSavingMeta(true);
    setDetailError(null);
    setActionMessage(null);
    try {
      const updated = await fetchApiData<ContactSubmissionDetailDto>(
        `/admin/contact/submissions/${encodeURIComponent(detail.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            version: detail.version,
            status: draftStatus,
            internalNote: draftNote,
          }),
        },
      );
      setDetail(updated);
      setDraftStatus(updated.status);
      setDraftNote(updated.internalNote);
      setActionMessage('Saved changes.');
      void loadList(true);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleQuickSpam() {
    if (!detail || !canManage || savingMeta) return;
    setSavingMeta(true);
    setDetailError(null);
    setActionMessage(null);
    try {
      const updated = await fetchApiData<ContactSubmissionDetailDto>(
        `/admin/contact/submissions/${encodeURIComponent(detail.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            version: detail.version,
            status: 'SPAM',
          }),
        },
      );
      setDetail(updated);
      setDraftStatus(updated.status);
      setActionMessage('Marked as spam.');
      void loadList(true);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Could not mark inquiry as spam.');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleSendReply() {
    if (!detail || !canManage || sendingReply) return;
    if (!replySubject.trim() || replyBody.trim().length < 5) {
      setDetailError('Please enter both a subject and a reply message (at least 5 characters).');
      return;
    }
    setSendingReply(true);
    setDetailError(null);
    setActionMessage(null);
    try {
      const updated = await fetchApiData<ContactSubmissionDetailDto>(
        `/admin/contact/submissions/${encodeURIComponent(detail.id)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({
            version: detail.version,
            subject: replySubject.trim(),
            body: replyBody.trim(),
            markStatus: replyStatus,
          }),
        },
      );
      setDetail(updated);
      setDraftStatus(updated.status);
      setReplyBody('');
      setActionMessage('Reply email queued for delivery.');
      void loadList(true);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Could not queue email reply.');
    } finally {
      setSendingReply(false);
    }
  }

  async function handleRetryDelivery(deliveryId: string) {
    if (!detail || !canManage || retryingId) return;
    setRetryingId(deliveryId);
    setDetailError(null);
    setActionMessage(null);
    try {
      const updated = await fetchApiData<ContactSubmissionDetailDto>(
        `/admin/contact/submissions/${encodeURIComponent(detail.id)}/deliveries/${encodeURIComponent(deliveryId)}/retry`,
        { method: 'POST' },
      );
      setDetail(updated);
      setActionMessage('Email re-queued for delivery.');
      void loadList(true);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Could not retry email delivery.');
    } finally {
      setRetryingId(null);
    }
  }

  const summary = data?.summary;

  return (
    <AdminPage>
      <PageHeader>
        <div className="min-w-0">
          <PageTitle>Contact Us</PageTitle>
          <PageDescription>
            Monitor storefront inquiries, review email delivery health, and reply directly to
            customers.
          </PageDescription>
        </div>
        <PageActions>
          <a
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            href="/contact"
            rel="noopener noreferrer"
            target="_blank"
          >
            <ExternalLink className="size-3.5" />
            <span>View live page</span>
          </a>
          <Button
            disabled={refreshing}
            onClick={() => void loadList(true)}
            size="sm"
            variant="outline"
          >
            <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          {canSettings && (
            <Button nativeButton={false} render={<Link href="/contact/settings" />} size="sm">
              <Settings className="size-4" />
              <span>Page Settings</span>
            </Button>
          )}
        </PageActions>
      </PageHeader>

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: 'New', value: summary.newCount, accent: 'text-info' },
            { label: 'In Progress', value: summary.inProgressCount, accent: 'text-warning' },
            { label: 'Replied', value: summary.repliedCount, accent: 'text-success' },
            {
              label: 'Email Failures',
              value: summary.emailFailedCount,
              accent: summary.emailFailedCount > 0 ? 'text-destructive' : 'text-foreground',
            },
            { label: 'Last 7 Days', value: summary.last7DaysCount, accent: 'text-foreground' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-border bg-card p-4 shadow-2xs"
            >
              <p className="text-xs font-medium text-muted-foreground">{kpi.label}</p>
              <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${kpi.accent}`}>
                {kpi.value}
              </p>
            </div>
          ))}
        </div>
      )}

      <PagePanel className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_TABS.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.id);
                    setPage(1);
                  }}
                  className={`inline-flex min-h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors duration-150 ${
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <Input
            aria-label="Search contact submissions"
            className="w-full lg:w-72"
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search reference, name, email..."
            value={searchInput}
          />
        </div>

        {loading && !data ? (
          <LoadingState message="Loading Contact Us submissions..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadList(false)} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            description={
              searchQuery
                ? 'No inquiries matched your search. Try clearing the search filter.'
                : 'Submissions from the storefront Contact Us form will appear here.'
            }
            title="No inquiries found"
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reference</TableHead>
                    <TableHead>Sender</TableHead>
                    <TableHead>Message</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Alert Email</TableHead>
                    <TableHead className="text-right">Received</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((item) => (
                    <TableRow
                      key={item.id}
                      className={`cursor-pointer transition-colors hover:bg-muted/50 ${
                        item.unread ? 'bg-primary-subtle/30' : ''
                      }`}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <TableCell className="font-mono text-xs font-semibold whitespace-nowrap tabular-nums">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(item.id);
                          }}
                          className="cursor-pointer rounded text-left hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {item.reference}
                          {item.unread && (
                            <span
                              aria-label="Unread"
                              className="ml-2 inline-block size-2 rounded-full bg-primary align-middle"
                            />
                          )}
                        </button>
                      </TableCell>
                      <TableCell className="max-w-[210px]">
                        <p className="truncate font-medium text-foreground">{item.fullName}</p>
                        <p className="truncate text-xs text-muted-foreground">{item.email}</p>
                      </TableCell>
                      <TableCell className="max-w-[340px]">
                        {item.topic && (
                          <span className="mr-1.5 inline-block rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {item.topic}
                          </span>
                        )}
                        <span className="line-clamp-2 text-xs text-muted-foreground">
                          {item.messagePreview}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.status} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.staffEmailStatus} />
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatDateTime(item.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Mobile card list */}
            <div className="space-y-2.5 md:hidden">
              {data.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                    item.unread
                      ? 'border-primary/40 bg-primary-subtle/25'
                      : 'border-border bg-card'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        {item.reference}
                      </p>
                      <p className="truncate text-sm font-medium text-foreground">{item.fullName}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.email}</p>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                    {item.messagePreview}
                  </p>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <StatusBadge status={item.staffEmailStatus} />
                    <span className="font-mono tabular-nums">{formatDateTime(item.createdAt)}</span>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">
                Page {data.page} of {data.totalPages} ({data.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  size="sm"
                  variant="outline"
                >
                  Previous
                </Button>
                <Button
                  disabled={data.page >= data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  size="sm"
                  variant="outline"
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </PagePanel>

      {/* Submission detail sheet */}
      <Sheet
        open={Boolean(selectedId)}
        onOpenChange={(open) => {
          if (!open) closeDetailDrawer();
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl" side="right">
          <SheetHeader>
            <SheetTitle className="font-mono tabular-nums">
              {detail?.reference ?? 'Inquiry details'}
            </SheetTitle>
            <SheetDescription>
              {detail
                ? `${detail.fullName} · ${formatDateTime(detail.createdAt)}`
                : 'Loading submission...'}
            </SheetDescription>
          </SheetHeader>

          <div className="mt-4 space-y-5 px-4 pb-8">
            {detailLoading && !detail ? (
              <LoadingState message="Loading inquiry..." />
            ) : detailError && !detail ? (
              <ErrorState
                message={detailError}
                onRetry={() => {
                  if (selectedId) void loadDetail(selectedId);
                }}
              />
            ) : detail ? (
              <>
                {detailError && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {detailError}
                  </div>
                )}
                {actionMessage && (
                  <div className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-xs text-success">
                    {actionMessage}
                  </div>
                )}

                <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={detail.status} />
                      {detail.topic && (
                        <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium">
                          {detail.topic}
                        </span>
                      )}
                      {detail.orderRef && (
                        <span className="rounded-full border border-border bg-card px-2.5 py-0.5 font-mono text-xs tabular-nums">
                          {detail.orderRef}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Mail className="size-4 text-muted-foreground" />
                    <a
                      className="break-all font-medium text-primary hover:underline"
                      href={`mailto:${detail.email}?subject=${encodeURIComponent(`Re: Maevelle Inquiry (${detail.reference})`)}`}
                    >
                      {detail.email}
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(detail.email);
                        setCopiedEmail(true);
                        window.setTimeout(() => setCopiedEmail(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      {copiedEmail ? <Check className="size-3" /> : <Copy className="size-3" />}
                      {copiedEmail ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="border-t border-border pt-3">
                    <p className="mb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                      Message
                    </p>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                      {detail.message}
                    </p>
                  </div>
                </div>

                {/* Status & internal note */}
                <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                  <h3 className="text-sm font-semibold">Triage &amp; Internal Note</h3>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground" htmlFor="inq-status">
                      Status
                    </label>
                    <NativeSelect
                      disabled={!canManage || savingMeta}
                      id="inq-status"
                      onChange={(e) => setDraftStatus(e.target.value as ContactSubmissionStatus)}
                      value={draftStatus}
                    >
                      {contactSubmissionStatuses.map((st) => (
                        <option key={st} value={st}>
                          {st.replace('_', ' ')}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground" htmlFor="inq-note">
                      Internal note (private to staff)
                    </label>
                    <Textarea
                      disabled={!canManage || savingMeta}
                      id="inq-note"
                      onChange={(e) => setDraftNote(e.target.value)}
                      placeholder="Add follow-up context or pickup scheduling details..."
                      rows={3}
                      value={draftNote}
                    />
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <Button disabled={savingMeta} onClick={() => void handleSaveMeta()} size="sm">
                        {savingMeta ? 'Saving...' : 'Save changes'}
                      </Button>
                      {detail.status !== 'SPAM' && (
                        <Button
                          disabled={savingMeta}
                          onClick={() => void handleQuickSpam()}
                          size="sm"
                          variant="outline"
                        >
                          <ShieldAlert className="size-4 text-destructive" />
                          <span>Mark as Spam</span>
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {/* Built-in Email Reply composer */}
                {canManage && (
                  <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Reply via Email</h3>
                      <a
                        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                        href={`mailto:${detail.email}?subject=${encodeURIComponent(replySubject)}`}
                      >
                        <ExternalLink className="size-3" />
                        Open mail app
                      </a>
                    </div>
                    <Input
                      disabled={sendingReply}
                      onChange={(e) => setReplySubject(e.target.value)}
                      placeholder="Subject"
                      value={replySubject}
                    />
                    <Textarea
                      disabled={sendingReply}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder={`Write your reply to ${detail.fullName}...`}
                      rows={4}
                      value={replyBody}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <NativeSelect
                        className="w-44"
                        disabled={sendingReply}
                        onChange={(e) => setReplyStatus(e.target.value as 'REPLIED' | 'RESOLVED')}
                        value={replyStatus}
                      >
                        <option value="REPLIED">Mark as Replied</option>
                        <option value="RESOLVED">Mark as Resolved</option>
                      </NativeSelect>
                      <Button
                        disabled={sendingReply || replyBody.trim().length < 5}
                        onClick={() => void handleSendReply()}
                        size="sm"
                      >
                        <Send className="size-4" />
                        <span>{sendingReply ? 'Queueing...' : 'Send reply'}</span>
                      </Button>
                    </div>
                  </div>
                )}

                {/* Email Delivery Monitoring */}
                <div className="space-y-2.5 rounded-xl border border-border bg-card p-4">
                  <h3 className="text-sm font-semibold">Email Delivery Status</h3>
                  {detail.deliveries.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No emails queued for this inquiry.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {detail.deliveries.map((d) => (
                        <div
                          key={d.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 p-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-foreground">
                              {d.kind.replace('_', ' ')} →{' '}
                              <span className="font-mono">{d.recipient}</span>
                            </p>
                            {d.lastErrorCode && (
                              <p className="mt-0.5 font-mono text-[11px] text-destructive">
                                Error: {d.lastErrorCode}
                              </p>
                            )}
                            {d.sentAt && (
                              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                                Sent {formatDateTime(d.sentAt)}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={d.status} />
                            {canManage && (d.status === 'FAILED' || d.status === 'SKIPPED') && (
                              <Button
                                disabled={retryingId === d.id}
                                onClick={() => void handleRetryDelivery(d.id)}
                                size="sm"
                                variant="outline"
                              >
                                <RotateCcw className="size-3.5" />
                                <span>Retry</span>
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Activity Timeline */}
                <div className="space-y-2 rounded-xl border border-border bg-card p-4">
                  <h3 className="text-sm font-semibold">Timeline</h3>
                  <ul className="space-y-2.5 text-xs">
                    {detail.events.map((ev) => (
                      <li key={ev.id} className="border-l-2 border-border pl-3">
                        <p className="font-medium text-foreground">{ev.summary}</p>
                        <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {ev.actorName ?? 'System'} · {formatDateTime(ev.createdAt)}
                        </p>
                        {ev.body && (
                          <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{ev.body}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </AdminPage>
  );
}
