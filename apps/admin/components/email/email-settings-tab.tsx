'use client';
import { ErrorState } from '@/components/ui/page-shell';
import { EmailSenderIdentities } from './email-sender-identities';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  History,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Server,
  Shield,
  X,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SettingsCard, SettingsSection } from '@/components/settings/settings-card';
import { SettingField, SettingToggle } from '@/components/settings/setting-field';
import { SettingsSaveBar } from '@/components/settings/settings-save-bar';
import { SettingsConfirmationDialog } from '@/components/settings/settings-confirmation-dialog';
import { SettingsAuditDrawer } from '@/components/settings/settings-audit-drawer';
import { SettingStatusBadge, RuntimeEffectBadge } from '@/components/settings/setting-status-badge';
import { apiRequest, fetchApiData } from '@/lib/api';
import type {
  EmailSettingsDto,
  IntegrationSummaryDto,
  ModuleSettingsResponseDto,
} from '@maevelle/contracts';

interface EmailSettingsState {
  enabled: boolean;
  provider: 'local' | 'resend';
  fromName: string;
  fromAddress: string;
  replyTo: string;
  testRecipientOverride: string;
  allowedTestRecipients: string[];
}

function normalizeEmailSettings(response: ModuleSettingsResponseDto<EmailSettingsDto>): ModuleSettingsResponseDto<EmailSettingsDto> {
  const effective = response.effective as unknown as Record<string, unknown>;
  return { ...response, settings: {
    enabled: Boolean(effective['email.enabled']),
    provider: effective['email.provider'] === 'resend' ? 'resend' : 'local',
    fromName: String(effective['email.fromName'] ?? 'Maevelle'),
    fromAddress: String(effective['email.fromAddress'] ?? 'orders@example.invalid'),
    replyTo: String(effective['email.replyTo'] ?? ''),
    testRecipientOverride: (effective['email.testRecipientOverride'] as string | null) ?? null,
    allowedTestRecipients: (effective['email.allowedTestRecipients'] as string[]) ?? [],
    senderIdentities: (effective['email.senderIdentities'] as EmailSettingsDto['senderIdentities']) ?? {},
  } };
}

export interface EmailSettingsTabProps {
  readonly onSettingsSaved?: () => void;
  readonly hideTitle?: boolean;
}

export function EmailSettingsTab({
  onSettingsSaved,
  hideTitle = false,
}: EmailSettingsTabProps = {}) {
  const [initialData, setInitialData] = useState<ModuleSettingsResponseDto<EmailSettingsDto>>();
  const [form, setForm] = useState<EmailSettingsState>({
    enabled: false,
    provider: 'local',
    fromName: 'Maevelle',
    fromAddress: 'orders@example.invalid',
    replyTo: '',
    testRecipientOverride: '',
    allowedTestRecipients: [],
  });

  const [resendIntegration, setResendIntegration] = useState<IntegrationSummaryDto>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  // New recipient input state for allow list
  const [newRecipientInput, setNewRecipientInput] = useState('');
  const [recipientError, setRecipientError] = useState('');

  // Confirmation dialogs
  const [disableConfirmOpen, setDisableConfirmOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);

  // Test email modal state
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState('');
  const [testNotificationType, setTestNotificationType] = useState('ORDER_PLACED');
  const [testSenderIdentity, setTestSenderIdentity] = useState('orders');
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, intRes] = await Promise.all([
        fetchApiData<ModuleSettingsResponseDto<EmailSettingsDto>>('/admin/settings/email'),
        fetchApiData<IntegrationSummaryDto>('/admin/settings/integrations/resend').catch(
          () => undefined,
        ),
      ]);

      if (res) {
        const normalized = normalizeEmailSettings(res);
        Object.assign(res, { settings: normalized.settings });
        setInitialData(normalized);
        setForm({
          enabled: Boolean(res.settings.enabled),
          provider: (res.settings.provider as 'local' | 'resend') ?? 'local',
          fromName: res.settings.fromName ?? 'Maevelle',
          fromAddress: res.settings.fromAddress ?? 'orders@example.invalid',
          replyTo: res.settings.replyTo ?? '',
          testRecipientOverride: res.settings.testRecipientOverride ?? '',
          allowedTestRecipients: [...(res.settings.allowedTestRecipients ?? [])],
        });
      }
      if (intRes) {
        setResendIntegration(intRes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load email configuration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // Compute dirty state
  const isDirty = Boolean(
    initialData &&
    (form.enabled !== initialData.settings.enabled ||
      form.provider !== initialData.settings.provider ||
      form.fromName !== initialData.settings.fromName ||
      form.fromAddress !== initialData.settings.fromAddress ||
      form.replyTo !== initialData.settings.replyTo ||
      form.testRecipientOverride !== (initialData.settings.testRecipientOverride ?? '') ||
      JSON.stringify(form.allowedTestRecipients) !==
        JSON.stringify(initialData.settings.allowedTestRecipients ?? [])),
  );

  const handleDiscard = () => {
    if (!initialData) return;
    setForm({
      enabled: Boolean(initialData.settings.enabled),
      provider: initialData.settings.provider,
      fromName: initialData.settings.fromName,
      fromAddress: initialData.settings.fromAddress,
      replyTo: initialData.settings.replyTo,
      testRecipientOverride: initialData.settings.testRecipientOverride ?? '',
      allowedTestRecipients: [...(initialData.settings.allowedTestRecipients ?? [])],
    });
    setFeedback(null);
  };

  const handleSave = async () => {
    if (!initialData) return;
    setSaving(true);
    setFeedback(null);

    // Front-end email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(form.fromAddress)) {
      setFeedback({ type: 'error', message: 'Sender email address is formatted incorrectly.' });
      setSaving(false);
      return;
    }
    if (!emailRegex.test(form.replyTo)) {
      setFeedback({ type: 'error', message: 'Reply-To email address is formatted incorrectly.' });
      setSaving(false);
      return;
    }

    try {
      const payload: Record<string, unknown> = {
        'email.enabled': form.enabled,
        'email.provider': form.provider,
        'email.fromName': form.fromName.trim(),
        'email.fromAddress': form.fromAddress.trim().toLowerCase(),
        'email.replyTo': form.replyTo.trim().toLowerCase(),
        'email.testRecipientOverride': form.testRecipientOverride.trim() || null,
        'email.allowedTestRecipients': form.allowedTestRecipients,
      };

      const updated = await fetchApiData<ModuleSettingsResponseDto<EmailSettingsDto>>(
        '/admin/settings/email',
        {
          method: 'PATCH',
          body: JSON.stringify({
            settings: payload,
            expectedVersion: initialData.version,
            reason: 'Administrative update to email module configuration',
          }),
        },
      );

      if (updated) {
        const normalized = normalizeEmailSettings(updated);
        Object.assign(updated, { settings: normalized.settings });
        setInitialData(normalized);
        setForm({
          enabled: Boolean(updated.settings.enabled),
          provider: updated.settings.provider,
          fromName: updated.settings.fromName,
          fromAddress: updated.settings.fromAddress,
          replyTo: updated.settings.replyTo,
          testRecipientOverride: updated.settings.testRecipientOverride ?? '',
          allowedTestRecipients: [...(updated.settings.allowedTestRecipients ?? [])],
        });
        setFeedback({
          type: 'success',
          message: 'Email settings saved successfully. Outbox workers updated.',
        });
        onSettingsSaved?.();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save email configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  // High impact toggle confirmation for disabling transactional email
  const handleToggleEnabled = (next: boolean) => {
    if (!next && form.enabled) {
      // Opening disable confirmation modal
      setDisableConfirmOpen(true);
    } else {
      setForm((prev) => ({ ...prev, enabled: next }));
    }
  };

  // Reset all module settings to defaults
  const handleConfirmReset = async () => {
    setSaving(true);
    try {
      const resetRes = await fetchApiData<ModuleSettingsResponseDto<EmailSettingsDto>>(
        '/admin/settings/email/reset',
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'Administrator reset email settings to defaults' }),
        },
      );
      if (resetRes) {
        const normalized = normalizeEmailSettings(resetRes);
        Object.assign(resetRes, { settings: normalized.settings });
        setInitialData(normalized);
        setForm({
          enabled: Boolean(resetRes.settings.enabled),
          provider: resetRes.settings.provider,
          fromName: resetRes.settings.fromName,
          fromAddress: resetRes.settings.fromAddress,
          replyTo: resetRes.settings.replyTo,
          testRecipientOverride: resetRes.settings.testRecipientOverride ?? '',
          allowedTestRecipients: [...(resetRes.settings.allowedTestRecipients ?? [])],
        });
        setResetConfirmOpen(false);
        setFeedback({ type: 'success', message: 'Email settings reset to system defaults.' });
        onSettingsSaved?.();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not reset email settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Add recipient to test allow-list
  const handleAddAllowedRecipient = () => {
    setRecipientError('');
    const trimmed = newRecipientInput.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!trimmed) return;
    if (!emailRegex.test(trimmed)) {
      setRecipientError('Please enter a valid email address.');
      return;
    }
    if (form.allowedTestRecipients.includes(trimmed)) {
      setRecipientError('This address is already in the allowed list.');
      return;
    }
    setForm((prev) => ({
      ...prev,
      allowedTestRecipients: [...prev.allowedTestRecipients, trimmed],
    }));
    setNewRecipientInput('');
  };

  // Remove recipient from test allow-list
  const handleRemoveAllowedRecipient = (emailToRemove: string) => {
    setForm((prev) => ({
      ...prev,
      allowedTestRecipients: prev.allowedTestRecipients.filter((e) => e !== emailToRemove),
    }));
  };

  // Send real test email through worker pipeline
  const handleSendTestEmail = async () => {
    const trimmed = testRecipient.trim().toLowerCase();
    if (!trimmed) return;
    setTestSending(true);
    setTestResult(null);
    try {
      const result = await apiRequest<{ data: { id: string } }>(
        '/admin/email/test-send',
        {
          method: 'POST',
          body: JSON.stringify({
            notificationType: testNotificationType,
            senderIdentity: testSenderIdentity,
            testRecipient: trimmed,
            reason: 'Administrative test email send from Email Settings console',
          }),
        },
      );
      setTestResult({
        success: true,
        message: `Test email queued successfully (Notification #${result.data.id.slice(0, 8)}).`,
      });
    } catch (err) {
      setTestResult({
        success: false,
        message: err instanceof Error ? err.message : 'Test email send rejected by server policy.',
      });
    } finally {
      setTestSending(false);
    }
  };

  if (loading && !initialData) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-2 text-muted-foreground text-xs">
        <RefreshCw className="size-5 animate-spin text-primary" />
        <span>Loading Email Settings...</span>
      </div>
    );
  }

  const selectedTestSender = initialData?.settings.senderIdentities?.[testSenderIdentity] ?? {
    fromName: initialData?.settings.fromName ?? '',
    fromAddress: initialData?.settings.fromAddress ?? '',
    replyTo: initialData?.settings.replyTo ?? '',
  };
  const readiness = initialData?.readiness;
  const isResend = form.provider === 'resend';
  const resendApiKeyConfigured = Boolean(
    resendIntegration?.secrets.find((s) => s.keyName === 'api_key')?.configured,
  );
  const resendWebhookConfigured = Boolean(
    resendIntegration?.secrets.find((s) => s.keyName === 'webhook_secret')?.configured,
  );

  return (
    <div className="space-y-6 pb-20 max-w-5xl">
      {error ? <ErrorState message={error} /> : null}
      {/* Header & Quick Status */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            {!hideTitle && (
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                Email Settings
              </h2>
            )}
            <SettingStatusBadge
              status={form.enabled ? (readiness?.status ?? 'ready') : 'disabled'}
              label={
                form.enabled
                  ? readiness?.status === 'ready'
                    ? 'Ready'
                    : 'Needs attention'
                  : 'Disabled'
              }
            />
            <RuntimeEffectBadge runtimeMutable requiresRestart={false} />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Configure how Maevelle sends transactional customer notifications, authenticates
            providers, and safeguards testing.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAuditDrawerOpen(true)}
            className="text-xs h-8 gap-1.5"
          >
            <History className="size-3.5 text-muted-foreground" />
            History
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setTestModalOpen(true)}
            className="text-xs h-8 gap-1.5 bg-primary/5 hover:bg-primary/10 text-primary border-primary/20"
          >
            <Send className="size-3.5" />
            Send test email
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setResetConfirmOpen(true)}
            className="text-xs h-8 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="size-3.5" />
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg text-xs flex items-center justify-between border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-500/20'
              : 'bg-destructive/10 text-destructive border-destructive/20'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="size-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setFeedback(null)}
            className="size-6 p-0 hover:bg-transparent"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

      {/* 1. Email sending switch */}
      <SettingsSection
        title="Email Sending"
        description="Control email sending for this organization."
      >
        <SettingToggle
          id="email-enabled-switch"
          label="Send emails"
          description="Allow order, account, security, and team invitation emails to be sent."
          consequenceHint="When turned off and saved, sending is paused. Existing email history remains available."
          checked={form.enabled}
          onCheckedChange={handleToggleEnabled}
        />
      </SettingsSection>

      {/* 2. Email Provider Configuration */}
      <SettingsSection
        title="Email Delivery Provider"
        description="Review the email provider selected in deployment settings."
      >
        <SettingsCard
          title="Active Dispatch Adapter"
          description="The provider is managed in the deployment settings."
          icon={Server}
          badge={
            <SettingStatusBadge
              status={
                isResend
                  ? resendApiKeyConfigured
                    ? 'CONNECTED'
                    : 'NEEDS_CONFIGURATION'
                  : 'CONNECTED'
              }
              label={
                isResend
                  ? resendApiKeyConfigured
                    ? 'Credentials configured'
                    : 'Missing credentials'
                  : 'Local Mode'
              }
            />
          }
          actions={
            isResend ? (
              <Link
                href="/settings/integrations/resend"
                className={buttonVariants({
                  variant: 'outline',
                  size: 'sm',
                  className: 'text-xs h-7.5 gap-1.5',
                })}
              >
                Manage Resend
                <ArrowUpRight className="size-3.5" />
              </Link>
            ) : undefined
          }
        >
          <div className="space-y-4">
            <SettingField
              id="email-provider-select"
              label="Provider"
              description="The email provider is chosen in deployment settings. Restart the worker after changing it."
            >
              <NativeSelect
                id="email-provider-select"
                disabled
                value={form.provider}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'local' || val === 'resend') {
                    setForm((prev) => ({ ...prev, provider: val }));
                  }
                }}
                className="max-w-xs text-xs h-9"
              >
                <NativeSelectOption value="resend">
                  Resend (Recommended for production delivery)
                </NativeSelectOption>
                <NativeSelectOption value="local">
                  Local Development (Capture in logs & database only)
                </NativeSelectOption>
              </NativeSelect>
            </SettingField>

            {isResend && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-lg border border-border bg-muted/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">API Credential</span>
                    {resendApiKeyConfigured ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-3" />
                        Configured
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="size-3" />
                        Not configured
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Required for authenticated dispatch via Resend API.
                  </p>
                </div>

                <div className="p-3 rounded-lg border border-border bg-muted/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">Webhook Secret</span>
                    {resendWebhookConfigured ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-3" />
                        Configured
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                        Optional in development
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Authenticates delivery callbacks (`email.delivered`, `email.bounced`).
                  </p>
                </div>
              </div>
            )}
          </div>
        </SettingsCard>
      </SettingsSection>

      {/* 3. Sender Identity */}
      <SettingsSection
        title="Default sender"
        description="Used when an identity below has not been configured. Emails already being delivered keep their original sender."
      >
        <SettingsCard title="Mailbox Addresses" icon={Mail}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <SettingField
              id="from-name-input"
              label="Sender Display Name"
              description="Name shown in customer inbox headers (e.g. Maevelle)."
              required
            >
              <Input
                id="from-name-input"
                value={form.fromName}
                onChange={(e) => setForm((prev) => ({ ...prev, fromName: e.target.value }))}
                className="text-xs h-9"
                placeholder="Maevelle"
              />
            </SettingField>

            <SettingField
              id="from-address-input"
              label="Sender Email Address"
              description="Sending mailbox. Must belong to your verified domain in production."
              consequenceHint="In production, this domain must match your verified DNS records (SPF, DKIM, DMARC)."
              required
            >
              <Input
                id="from-address-input"
                type="email"
                value={form.fromAddress}
                onChange={(e) => setForm((prev) => ({ ...prev, fromAddress: e.target.value }))}
                className="text-xs h-9 font-mono"
                placeholder="orders@maevelle.bd"
              />
            </SettingField>

            <div className="sm:col-span-2">
              <SettingField
                id="reply-to-input"
                label="Reply-To Email Address"
                description="Human customer support mailbox where customer email replies are routed."
                consequenceHint="Replies sent by customers to notification emails will arrive here."
                required
              >
                <Input
                  id="reply-to-input"
                  type="email"
                  value={form.replyTo}
                  onChange={(e) => setForm((prev) => ({ ...prev, replyTo: e.target.value }))}
                  className="text-xs h-9 font-mono max-w-md"
                  placeholder="support@maevelle.bd"
                />
              </SettingField>
            </div>
          </div>
        </SettingsCard>
      </SettingsSection>

      {initialData && <EmailSenderIdentities settings={initialData.settings} onSaved={() => { void loadSettings(); onSettingsSaved?.(); }} disabled={isDirty} />}

      {/* 4. Development & Testing Safety */}
      <SettingsSection
        title="Development & Testing Safety"
        description="Safeguards ensuring non-production environments never deliver emails to real customer mailboxes."
      >
        <SettingsCard
          title="Testing Rules"
          icon={Shield}
          badge={
            <Badge variant="outline" className="text-[10px] uppercase font-mono">
              Safe Mode
            </Badge>
          }
        >
          <div className="space-y-4">
            <SettingField
              id="test-override-input"
              label="Test Recipient Override"
              description="When populated in non-production environments, all outbound transactional emails redirect to this specific mailbox."
              consequenceHint="In production environments, this override is strictly forbidden by server policy."
            >
              <Input
                id="test-override-input"
                type="email"
                value={form.testRecipientOverride}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, testRecipientOverride: e.target.value }))
                }
                placeholder="developer@example.com (Leave empty for standard delivery)"
                className="text-xs h-9 font-mono max-w-md"
              />
            </SettingField>

            <div className="space-y-2 pt-2 border-t">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-foreground">
                    Allowed Test Recipients
                  </span>
                  <p className="text-[11px] text-muted-foreground">
                    Only addresses in this list can receive test dispatches in non-production.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {form.allowedTestRecipients.length === 0 ? (
                  <span className="text-xs text-muted-foreground italic">
                    No explicit test recipients configured.
                  </span>
                ) : (
                  form.allowedTestRecipients.map((email) => (
                    <Badge
                      key={email}
                      variant="secondary"
                      className="inline-flex items-center gap-1 text-xs py-1 px-2.5 font-mono"
                    >
                      <span>{email}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveAllowedRecipient(email)}
                        className="hover:text-destructive rounded-full"
                        aria-label={`Remove ${email}`}
                      >
                        <X className="size-3" />
                      </button>
                    </Badge>
                  ))
                )}
              </div>

              <div className="space-y-1.5 pt-2">
                <div className="flex items-center gap-2 max-w-sm">
                  <Input
                    type="email"
                    placeholder="new-tester@example.com"
                    value={newRecipientInput}
                    onChange={(e) => {
                      setNewRecipientInput(e.target.value);
                      if (recipientError) setRecipientError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAllowedRecipient();
                      }
                    }}
                    className="text-xs h-8"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddAllowedRecipient}
                    disabled={!newRecipientInput.trim()}
                    className="text-xs h-8 shrink-0"
                  >
                    <Plus className="size-3.5 mr-1" />
                    Add
                  </Button>
                </div>
                {recipientError ? (
                  <p className="text-[11px] text-destructive font-medium">{recipientError}</p>
                ) : null}
              </div>
            </div>
          </div>
        </SettingsCard>
      </SettingsSection>

      {/* 5. Configuration Health Checklist */}
      <SettingsSection
        title="Configuration Health Status"
        description="Authoritative server verification of operational email readiness."
      >
        <div className="p-4 rounded-xl border border-border bg-card space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <span className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Verification Checklist
            </span>
            <SettingStatusBadge status={readiness?.status ?? 'ready'} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-2">
              {form.provider === 'local' || resendApiKeyConfigured ? (
                <CheckCircle2 className="size-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="size-4 text-amber-500" />
              )}
              <span>Provider configured ({form.provider})</span>
            </div>

            <div className="flex items-center gap-2">
              {!form.fromAddress.endsWith('.invalid') ? (
                <CheckCircle2 className="size-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="size-4 text-amber-500" />
              )}
              <span>Sender address format valid</span>
            </div>

            <div className="flex items-center gap-2">
              {form.provider === 'local' || resendWebhookConfigured ? (
                <CheckCircle2 className="size-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="size-4 text-amber-500" />
              )}
              <span>Webhook signing secret configured</span>
            </div>

            <div className="flex items-center gap-2">
              {form.enabled ? (
                <CheckCircle2 className="size-4 text-emerald-600" />
              ) : (
                <AlertCircle className="size-4 text-muted-foreground" />
              )}
              <span>Email sending enabled</span>
            </div>
          </div>

          {readiness?.reasons && readiness.reasons.length > 0 && (
            <div className="pt-2 border-t space-y-1">
              {readiness.reasons.map((r, i) => (
                <p key={i} className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-muted-foreground/60 shrink-0" />
                  {r}
                </p>
              ))}
            </div>
          )}
        </div>
      </SettingsSection>

      {/* Sticky Save Bar */}
      <SettingsSaveBar
        dirty={isDirty}
        saving={saving}
        onSave={handleSave}
        onDiscard={handleDiscard}
      />

      {/* Disable Transactional Email Confirmation Dialog */}
      <SettingsConfirmationDialog
        open={disableConfirmOpen}
        onOpenChange={setDisableConfirmOpen}
        title="Turn off email sending?"
        description="This change takes effect after you save the settings."
        consequences={[
          'Order, account, security, and invitation emails will be paused.',
          'Some account emails may expire while sending is paused.',
          'Historical email delivery records will remain intact.',
        ]}
        confirmLabel="Turn off sending"
        variant="destructive"
        onConfirm={() => {
          setForm((prev) => ({ ...prev, enabled: false }));
          setDisableConfirmOpen(false);
        }}
      />

      {/* Reset Defaults Confirmation Dialog */}
      <SettingsConfirmationDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="Reset Email Settings to Defaults?"
        description="This will restore email settings, mailbox addresses, and testing overrides to their defaults."
        consequences={[
          'Any custom sender addresses or Reply-To addresses will be reverted.',
          'Test recipient overrides will be cleared.',
        ]}
        confirmLabel="Reset to defaults"
        variant="destructive"
        loading={saving}
        onConfirm={handleConfirmReset}
      />

      {/* Send Test Email Modal */}
      <Dialog open={testModalOpen} onOpenChange={setTestModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              Send Test Transactional Email
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              Queues a sample through the email worker. Check Email Activity for delivery status, then reply from the test inbox to verify your mailbox.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="test-sender-identity" className="font-medium text-foreground">Sender identity</label>
              <NativeSelect id="test-sender-identity" value={testSenderIdentity} onChange={(event) => setTestSenderIdentity(event.target.value)} className="w-full">
                <NativeSelectOption value="accounts">Accounts</NativeSelectOption>
                <NativeSelectOption value="orders">Orders</NativeSelectOption>
                <NativeSelectOption value="team">Team</NativeSelectOption>
                <NativeSelectOption value="support">Support</NativeSelectOption>
              </NativeSelect>
              <div className="rounded-md border border-border bg-muted p-3 text-foreground space-y-1 break-words">
                <p><span className="text-muted-foreground">From:</span> {selectedTestSender.fromName} &lt;{selectedTestSender.fromAddress}&gt;</p>
                <p><span className="text-muted-foreground">Reply-To:</span> {selectedTestSender.replyTo}</p>
              </div>
              <p className="text-muted-foreground">Uses saved settings and sends an order sample to check the headers. This does not test account or invitation workflows.</p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="test-template-select" className="font-medium text-foreground">
                Notification Template
              </label>
              <NativeSelect
                id="test-template-select"
                value={testNotificationType}
                onChange={(e) => {
                  if (e.target.value) setTestNotificationType(e.target.value);
                }}
                className="w-full text-xs h-9"
              >
                <NativeSelectOption value="ORDER_PLACED">
                  Order received
                </NativeSelectOption>
                <NativeSelectOption value="PAYMENT_VERIFIED">
                  Payment confirmed
                </NativeSelectOption>
                <NativeSelectOption value="ORDER_DISPATCHED">
                  Order shipped
                </NativeSelectOption>
                <NativeSelectOption value="REFUND_COMPLETED">
                  Refund completed
                </NativeSelectOption>
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="test-recipient-input" className="font-medium text-foreground">
                Recipient Email
              </label>
              <Input
                id="test-recipient-input"
                type="email"
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="tester@example.com"
                className="text-xs h-9 font-mono"
              />
              <p className="text-[11px] text-muted-foreground">
                The recipient must be allowed by the current deployment's test-send settings.
              </p>
            </div>

            {testResult && (
              <div
                className={`p-3 rounded-lg text-xs flex items-center gap-2 border ${
                  testResult.success
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-500/20'
                    : 'bg-destructive/10 text-destructive border-destructive/20'
                }`}
              >
                {testResult.success ? (
                  <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="size-4 shrink-0" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}
          </div>

          <DialogFooter className="flex flex-row justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setTestModalOpen(false);
                setTestResult(null);
              }}
              disabled={testSending}
              className="text-xs h-9"
            >
              Close
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSendTestEmail}
              disabled={testSending || !testRecipient.trim()}
              className="text-xs h-9 font-medium"
            >
              {testSending ? (
                <>
                  <RefreshCw className="size-3.5 animate-spin mr-1.5" />
                  Queuing...
                </>
              ) : (
                <>
                  <Send className="size-3.5 mr-1.5" />
                  Send test email
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Audit Drawer */}
      <SettingsAuditDrawer
        open={auditDrawerOpen}
        onOpenChange={setAuditDrawerOpen}
        module="email"
        title="Email Settings History"
      />
    </div>
  );
}
