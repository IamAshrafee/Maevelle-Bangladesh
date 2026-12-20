'use client';
import { ErrorState } from '@/components/ui/page-shell';

import * as React from 'react';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Send,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Badge } from '@/components/ui/badge';
import { apiRequest } from '@/lib/api';



interface EmailDiagnostics {
  readonly provider: string;
  readonly environment: string;
  readonly enabled: boolean;
  readonly from: string;
  readonly replyTo: string;
  readonly providerConfigured: boolean;
  readonly webhookConfigured: boolean;
  readonly allowedTestRecipients: readonly string[];
}

interface SmsDiagnostics {
  readonly provider: string;
  readonly environment: string;
  readonly enabled: boolean;
  readonly providerConfigured: boolean;
  readonly senderType?: string;
  readonly senderId?: string;
  readonly allowedTestRecipients: readonly string[];
  readonly callbackSupported: boolean;
  readonly pollingSupported: boolean;
}

export function NotificationChannelsTab() {
  const [emailDiag, setEmailDiag] = useState<EmailDiagnostics | null>(null);
  const [smsDiag, setSmsDiag] = useState<SmsDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);


  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [emailRes, smsRes] = await Promise.all([
        apiRequest<{ data: EmailDiagnostics }>('/admin/email/diagnostics').catch(() => null),
        apiRequest<{ data: SmsDiagnostics }>('/admin/sms/diagnostics').catch(() => null),
      ]);

      setEmailDiag(emailRes?.data ?? null);
      setSmsDiag(smsRes?.data ?? null);
      const unavailable = [!emailRes ? 'Email' : null, !smsRes ? 'SMS' : null].filter(Boolean);
      if (unavailable.length) setError(`${unavailable.join(' and ')} status could not be loaded. Check your access and try again.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load channel diagnostics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  return (
    <div className="space-y-6">
      {error ? <ErrorState message={error} /> : null}
      {/* Overview Banner */}
      <div className="flex items-center justify-between p-4 rounded-lg border border-border bg-card shadow-2xs">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Channel Adapters & Provider Health</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Real-time status of connected messaging providers, credentials, and dispatch readiness.
          </p>
        </div>

        <RefreshButton
          size="icon-sm"
          loading={loading}
          onRefresh={() => void loadDiagnostics()}
          tooltip="Refresh channel status"
        />
      </div>

      {/* Channel Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Email Channel Card */}
        <div className="rounded-lg border border-border bg-card p-5 space-y-4 shadow-2xs flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                  <Mail className="size-4" />
                </div>
                <div>
                  <h4 className="font-semibold text-sm text-foreground">Email</h4>
                  <span className="text-[11px] text-muted-foreground">Provider: {emailDiag?.provider || 'Unknown'}</span>
                </div>
              </div>

              {!emailDiag ? (
                <Badge variant="outline" className="text-xs">Status unavailable</Badge>
              ) : emailDiag.providerConfigured ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 text-[11px] gap-1"
                >
                  <CheckCircle2 className="size-3" /> Credentials configured
                </Badge>
              ) : (
                <Badge variant="outline" className="border-amber-500/30 text-amber-700 text-[11px] gap-1">
                  <AlertCircle className="size-3" /> Not Configured
                </Badge>
              )}
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Delivers transactional order receipts, dispatch updates, and return confirmations via Resend.
            </p>

            <div className="space-y-2 pt-2 border-t border-border/60 text-xs">
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Sender Identity:</span>
                <span className="font-medium text-foreground font-mono text-[11px]">
                  {emailDiag?.from || 'Configured via Environment'}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Reply-To Address:</span>
                <span className="font-medium text-foreground font-mono text-[11px]">
                  {emailDiag?.replyTo || 'Not available'}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Environment:</span>
                <Badge variant="outline" className="text-[10px] uppercase font-mono">
                  {emailDiag?.environment || 'Unknown'}
                </Badge>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Webhook Verification:</span>
                <span className="text-foreground">
                  {emailDiag?.webhookConfigured ? 'Signing secret configured' : 'Not configured'}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Credentials Security:</span>
                <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                  <Lock className="size-3 text-muted-foreground" /> Configured in deployment environment
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-border/60">
            <Button render={<Link href="/email?tab=test-lab" />} variant="outline" size="sm">
              <Send className="size-3.5 mr-1" /> Email Test Lab
            </Button>

            <Link href="/email">
              <Button variant="ghost" size="sm" className="h-8 text-xs text-primary hover:text-primary-hover gap-1">
                Email Console <ArrowRight className="size-3.5" />
              </Button>
            </Link>
          </div>
        </div>

        {/* SMS Channel Card */}
        <div className="rounded-lg border border-border bg-card p-5 space-y-4 shadow-2xs flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <MessageSquare className="size-4" />
                </div>
                <div>
                  <h4 className="font-semibold text-sm text-foreground">Transactional SMS</h4>
                  <span className="text-[11px] text-muted-foreground">
                    Provider: {smsDiag?.provider || 'Mock / Bangladesh Gateway'}
                  </span>
                </div>
              </div>

              {!smsDiag ? (
                <Badge variant="outline" className="text-xs">Status unavailable</Badge>
              ) : smsDiag.provider === 'mock' ? (
                <Badge
                  variant="outline"
                  className="border-amber-500/30 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 text-[11px] gap-1"
                >
                  Mock Gateway (Dev)
                </Badge>
              ) : smsDiag?.providerConfigured ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 text-[11px] gap-1"
                >
                  <CheckCircle2 className="size-3" /> Provider configured
                </Badge>
              ) : (
                <Badge variant="outline" className="border-border text-muted-foreground text-[11px]">
                  Provider Pending
                </Badge>
              )}
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              SMS delivery depends on an enabled channel and a configured provider.
            </p>

            <div className="space-y-2 pt-2 border-t border-border/60 text-xs">
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Sender Mask / ID:</span>
                <span className="font-medium text-foreground font-mono text-[11px]">
                  {smsDiag?.senderId || 'Maevelle'}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Mobile Normalization:</span>
                <span className="text-foreground">E.164 Bangladesh (+880)</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Delivery Receipts:</span>
                <span className="text-foreground">
                  {!smsDiag ? 'Unknown' : smsDiag.callbackSupported ? 'Callbacks supported' : smsDiag.pollingSupported ? 'Status polling supported' : 'Not available'}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Production Adapter:</span>
                <span className="text-muted-foreground">Pending provider onboarding gate</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-border/60">
            <Link href="/sms?tab=test-lab" className="text-sm text-primary hover:text-primary-hover">
              Open SMS Test Lab
            </Link>

            <Link href="/sms">
              <Button variant="ghost" size="sm" className="h-8 text-xs text-primary hover:text-primary-hover gap-1">
                SMS Console <ArrowRight className="size-3.5" />
              </Button>
            </Link>
          </div>
        </div>

        {/* In-App Channel Card */}
        <div className="rounded-lg border border-border bg-card p-5 space-y-4 shadow-2xs flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20">
                  <Bell className="size-4" />
                </div>
                <div>
                  <h4 className="font-semibold text-sm text-foreground">In-App Operations Bell</h4>
                  <span className="text-[11px] text-muted-foreground">Native Core Engine</span>
                </div>
              </div>

              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 text-[11px] gap-1"
              >
                <CheckCircle2 className="size-3" /> Always Active
              </Badge>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Dispatches real-time alerts to authorized staff members based on IAM capabilities and tenant membership.
            </p>

            <div className="space-y-2 pt-2 border-t border-border/60 text-xs">
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Audience Resolution:</span>
                <span className="text-foreground">IAM Capabilities & Role Scopes</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Read/Unread Tracking:</span>
                <span className="text-foreground">Per-member independent tracking</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Retention Policy:</span>
                <span className="text-foreground">Configurable policy per event type</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-border/60">
            <Link href="/notifications?tab=inbox">
              <Button variant="outline" size="sm" className="h-8 text-xs border-border">
                Open In-App Inbox
              </Button>
            </Link>
          </div>
        </div>

        {/* Telegram / Social Channels (Truthfully Marked) */}
        <div className="rounded-lg border border-border/60 bg-muted/20 p-5 space-y-4 shadow-2xs flex flex-col justify-between opacity-80">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-muted text-muted-foreground border border-border">
                  <Send className="size-4" />
                </div>
                <div>
                  <h4 className="font-semibold text-sm text-foreground">Telegram / Social</h4>
                  <span className="text-[11px] text-muted-foreground">External Bot Integration</span>
                </div>
              </div>

              <Badge variant="outline" className="border-border text-muted-foreground text-[11px]">
                Not Configured
              </Badge>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Social messaging channels require customer consent mechanisms, verified bot tokens, and
              provider selection before operational dispatch is enabled.
            </p>

            <div className="space-y-2 pt-2 border-t border-border/60 text-xs text-muted-foreground">
              <div className="flex justify-between items-center py-1">
                <span>Bot Status:</span>
                <span>Unconfigured</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span>WhatsApp Business API:</span>
                <span>Planned Roadmap</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span>Push Notifications:</span>
                <span>Requires Web Push VAPID</span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-border/60 text-xs text-muted-foreground italic">
            No active external social bot registered in current deployment.
          </div>
        </div>
      </div>

    </div>
  );
}
