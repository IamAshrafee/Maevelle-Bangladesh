'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { WorkspaceTabs, type WorkspaceTabItem } from '@/components/ui/workspace-tabs';
import { Badge } from '@/components/ui/badge';
import { EmailOverviewTab } from './email-overview-tab';
import { EmailActivityTab } from './email-activity-tab';
import { EmailTemplatesTab } from './email-templates-tab';
import { EmailTestLabTab } from './email-test-lab-tab';
import { EmailPoliciesTab } from './email-policies-tab';
import { EmailSuppressionsTab } from './email-suppressions-tab';
import { EmailDiagnosticsTab } from './email-diagnostics-tab';
import { EmailSettingsTab } from './email-settings-tab';
import { EmailDetailDrawer } from './email-detail-drawer';
import {
  type EmailTabKey,
  type EmailDiagnosticsDto,
  type EmailPolicyDto,
  type EmailNotificationRowDto,
  type EmailNotificationDetailDto,
  type EmailTemplateSummary,
  type EmailSuppressionDto,
  fetchEmailApi,
} from './email-types';

export function EmailOperationsConsole() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  // Active tab state driven by URL or default 'overview'
  const activeTab = (searchParams.get('tab') as EmailTabKey) || 'overview';
  const shopperSourceId = searchParams.get('sourceId');

  // Filters & Pagination for Activity Tab
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [eventFilter, setEventFilter] = useState(searchParams.get('event') || '');
  const [triggerFilter, setTriggerFilter] = useState(searchParams.get('trigger') || '');
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');

  // Domain state
  const [diagnostic, setDiagnostic] = useState<EmailDiagnosticsDto>();
  const [policies, setPolicies] = useState<readonly EmailPolicyDto[]>([]);
  const [emails, setEmails] = useState<readonly EmailNotificationRowDto[]>([]);
  const [totalEmails, setTotalEmails] = useState(0);
  const [templates, setTemplates] = useState<readonly EmailTemplateSummary[]>([]);
  const [suppressions, setSuppressions] = useState<readonly EmailSuppressionDto[]>([]);

  // Drawer & detail inspection state
  const [selectedDetail, setSelectedDetail] = useState<EmailNotificationDetailDto | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Loading & error state
  const [loading, setLoading] = useState(true);
  const [activityLoading, setActivityLoading] = useState(false);
  const [error, setError] = useState('');

  // Track initial load to prevent duplicate fetches
  const hasInitialized = useRef(false);

  // Synchronize Tab with URL
  const handleTabChange = (newTab: string) => {
    startTransition(() => {
      const params = new URLSearchParams(searchParams.toString());
      params.set('tab', newTab);
      router.replace(`/email?${params.toString()}`);
    });
  };

  // Inspect email row
  const inspectEmail = useCallback(async (email: EmailNotificationRowDto) => {
    try {
      const result = await fetchEmailApi<{ data: EmailNotificationDetailDto }>(
        `/admin/email/operations/${email.id}`,
      );
      setSelectedDetail(result.data);
      setDrawerOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load email details.');
    }
  }, []);

  // Track latest request to avoid race conditions
  const activeRequestId = useRef(0);

  // Fetch only activity emails (lightweight and fast)
  const fetchActivity = useCallback(async () => {
    const currentId = ++activeRequestId.current;
    setActivityLoading(true);
    try {
      const activityParams = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (shopperSourceId) activityParams.set('sourceId', shopperSourceId);
      if (statusFilter) activityParams.set('status', statusFilter);
      if (eventFilter) activityParams.set('notificationType', eventFilter);
      if (triggerFilter) activityParams.set('triggerType', triggerFilter);
      if (searchQuery.trim()) activityParams.set('search', searchQuery.trim());

      const emailRes = await fetchEmailApi<{
        data: EmailNotificationRowDto[];
        pagination: { totalItems: number };
      }>(`/admin/email/operations?${activityParams.toString()}`);

      if (currentId === activeRequestId.current) {
        setEmails(emailRes.data);
        setTotalEmails(emailRes.pagination.totalItems);
      }
    } catch (err) {
      if (currentId === activeRequestId.current) {
        setError(err instanceof Error ? err.message : 'Failed to load email activity.');
      }
    } finally {
      if (currentId === activeRequestId.current) {
        setActivityLoading(false);
      }
    }
  }, [page, pageSize, statusFilter, eventFilter, triggerFilter, searchQuery, shopperSourceId]);

  // Comprehensive reload of all metadata and current activity page
  const reloadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const activityParams = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (shopperSourceId) activityParams.set('sourceId', shopperSourceId);
      if (statusFilter) activityParams.set('status', statusFilter);
      if (eventFilter) activityParams.set('notificationType', eventFilter);
      if (triggerFilter) activityParams.set('triggerType', triggerFilter);
      if (searchQuery.trim()) activityParams.set('search', searchQuery.trim());

      const [diagRes, polRes, emailRes, tplRes, supRes] = await Promise.all([
        fetchEmailApi<{ data: EmailDiagnosticsDto }>('/admin/email/diagnostics'),
        fetchEmailApi<{ data: EmailPolicyDto[] }>('/admin/email/policies'),
        fetchEmailApi<{ data: EmailNotificationRowDto[]; pagination: { totalItems: number } }>(
          `/admin/email/operations?${activityParams.toString()}`,
        ),
        fetchEmailApi<{ data: EmailTemplateSummary[] }>('/admin/email/templates'),
        fetchEmailApi<{ data: EmailSuppressionDto[] }>('/admin/email/suppressions'),
      ]);

      setDiagnostic(diagRes.data);
      setPolicies(polRes.data);
      setEmails(emailRes.data);
      setTotalEmails(emailRes.pagination.totalItems);
      setTemplates(tplRes.data);
      setSuppressions(supRes.data);

      // If notificationId is in URL, auto-open
      const urlNotificationId = searchParams.get('notificationId');
      if (urlNotificationId && !selectedDetail) {
        const found = emailRes.data.find((e) => e.id === urlNotificationId);
        if (found) {
          void inspectEmail(found);
        } else {
          try {
            const detailRes = await fetchEmailApi<{ data: EmailNotificationDetailDto }>(
              `/admin/email/operations/${urlNotificationId}`,
            );
            setSelectedDetail(detailRes.data);
            setDrawerOpen(true);
          } catch {
            // ignore
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load email operations.');
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    statusFilter,
    eventFilter,
    triggerFilter,
    searchQuery,
    shopperSourceId,
    searchParams,
    selectedDetail,
    inspectEmail,
  ]);

  // Initial load
  useEffect(() => {
    if (!hasInitialized.current) {
      hasInitialized.current = true;
      void reloadAll();
    } else {
      void fetchActivity();
    }
  }, [reloadAll, fetchActivity]);

  // Polling for active operations: if any email is in QUEUED or PROCESSING, refresh activity every 6s
  useEffect(() => {
    const hasPending = emails.some((e) => e.status === 'QUEUED' || e.status === 'PROCESSING');
    if (!hasPending) return;

    const timer = setInterval(() => {
      void fetchActivity();
    }, 6000);

    return () => clearInterval(timer);
  }, [emails, fetchActivity]);

  const activeSuppressionCount = suppressions.filter((s) => s.active).length;
  const emailTabs: WorkspaceTabItem<EmailTabKey>[] = [
    { value: 'overview', label: 'Overview', icon: 'layout-dashboard' },
    {
      value: 'activity',
      label: 'Activity',
      icon: 'activity',
      ...(totalEmails > 0 ? { count: totalEmails } : {}),
    },
    { value: 'templates', label: 'Templates', icon: 'boxes' },
    { value: 'test-lab', label: 'Test Lab', icon: 'sparkles' },
    { value: 'policies', label: 'Policies', icon: 'settings' },
    {
      value: 'suppressions',
      label: 'Suppressions',
      icon: 'shield-check',
      ...(activeSuppressionCount > 0 ? { count: activeSuppressionCount } : {}),
    },
    { value: 'diagnostics', label: 'Diagnostics', icon: 'gauge' },
    { value: 'settings', label: 'Settings', icon: 'settings' },
  ];

  return (
    <AdminPage variant="wide">
      <PageHeader
        eyebrow="Communications & Dispatch"
        title="Email Operations"
        badge={
          <div className="flex flex-wrap items-center gap-2">
            {diagnostic ? (
              <Badge
                variant={diagnostic.enabled ? 'outline' : 'secondary'}
                className={
                  diagnostic.enabled
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs'
                    : 'text-xs'
                }
              >
                {diagnostic.enabled ? 'Sending Active' : 'Sending Disabled'}
              </Badge>
            ) : null}
            {diagnostic?.environment && diagnostic.environment !== 'production' ? (
              <Badge variant="outline" className="text-xs uppercase font-mono">
                {diagnostic.environment}
              </Badge>
            ) : null}
          </div>
        }
        description="Manage email delivery, templates, sending settings, tests, and delivery issues."
        actions={
          <RefreshButton
            loading={loading || activityLoading || isPending}
            onRefresh={reloadAll}
            tooltip="Refresh all email operations"
          />
        }
      />

      {/* Global Error Alert */}
      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Primary Navigation Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <WorkspaceTabs
          items={emailTabs}
          value={activeTab}
          onValueChange={handleTabChange}
          maxVisible={6}
          variant="pill"
          ariaLabel="Email operations tabs"
        />

        {/* Tab 1: Overview Dashboard */}
        <TabsContent value="overview" className="mt-6">
          <EmailOverviewTab
            diagnostic={diagnostic}
            recentEmails={emails}
            onSelectTab={handleTabChange}
            onInspectEmail={inspectEmail}
            onRefresh={reloadAll}
          />
        </TabsContent>

        {/* Tab 2: Activity List & Search */}
        <TabsContent value="activity" className="mt-6">
          <EmailActivityTab
            emails={emails}
            totalItems={totalEmails}
            page={page}
            pageSize={pageSize}
            statusFilter={statusFilter}
            eventFilter={eventFilter}
            triggerFilter={triggerFilter}
            searchQuery={searchQuery}
            loading={activityLoading || loading}
            onSearchChange={(q) => {
              setSearchQuery(q);
              setPage(1);
            }}
            onStatusFilterChange={(s) => {
              setStatusFilter(s);
              setPage(1);
            }}
            onEventFilterChange={(ev) => {
              setEventFilter(ev);
              setPage(1);
            }}
            onTriggerFilterChange={(trig) => {
              setTriggerFilter(trig);
              setPage(1);
            }}
            onPageChange={setPage}
            onInspectEmail={inspectEmail}
            onRefresh={fetchActivity}
          />
        </TabsContent>

        {/* Tab 3: Templates Gallery & Preview */}
        <TabsContent value="templates" className="mt-6">
          <EmailTemplatesTab templates={templates} policies={policies} diagnostic={diagnostic} onTemplatesChanged={() => {
            void fetchEmailApi<{ data: EmailTemplateSummary[] }>('/admin/email/templates')
              .then((result) => setTemplates(result.data))
              .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not refresh templates.'));
          }} />
        </TabsContent>

        {/* Tab 4: Safe Test Lab */}
        <TabsContent value="test-lab" className="mt-6">
          <EmailTestLabTab
            diagnostic={diagnostic}
            templates={templates}
            recentEmails={emails}
            onInspectEmail={inspectEmail}
            onRefresh={reloadAll}
          />
        </TabsContent>

        {/* Tab 5: Policy Controls */}
        <TabsContent value="policies" className="mt-6">
          <EmailPoliciesTab policies={policies} diagnostic={diagnostic} onRefresh={reloadAll} />
        </TabsContent>

        {/* Tab 6: Suppression Registry */}
        <TabsContent value="suppressions" className="mt-6">
          <EmailSuppressionsTab suppressions={suppressions} onRefresh={reloadAll} />
        </TabsContent>

        {/* Tab 7: Diagnostics & Setup Checklist */}
        <TabsContent value="diagnostics" className="mt-6">
          <EmailDiagnosticsTab diagnostic={diagnostic} onRefresh={reloadAll} />
        </TabsContent>

        {/* Tab 8: Runtime Email Settings */}
        <TabsContent value="settings" className="mt-6">
          <EmailSettingsTab onSettingsSaved={reloadAll} hideTitle />
        </TabsContent>
      </Tabs>

      {/* Slide-out Email Detail Drawer */}
      <EmailDetailDrawer
        notification={selectedDetail}
        open={drawerOpen}
        onOpenChange={(open) => {
          setDrawerOpen(open);
          if (!open) {
            // Remove notificationId query param if present
            const params = new URLSearchParams(searchParams.toString());
            if (params.has('notificationId')) {
              params.delete('notificationId');
              router.replace(`/email?${params.toString()}`);
            }
          }
        }}
        onActionCompleted={reloadAll}
      />
    </AdminPage>
  );
}
