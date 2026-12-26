'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  FileText,
  Info,
  Monitor,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { EmailPreviewQa } from './email-types';
import {
  computeClientPreviewWarnings,
  extractPreheaderText,
  getGmailClipStatus,
  getUtf8ByteLength,
  parseSenderParts,
  simulateDarkModeEmailHtml,
} from './email-preview-utils';

export interface EmailPreviewFrameProps {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly from?: string | undefined;
  readonly replyTo?: string | undefined;
  readonly recipient?: string | null | undefined;
  readonly intendedRecipient?: string | null | undefined;
  readonly supportEmail?: string | undefined;
  readonly templateKey?: string | undefined;
  readonly templateVersion?: number | undefined;
  readonly isSampleFixture?: boolean | undefined;
  readonly fixtureName?: string | undefined;
  readonly showBanner?: boolean | undefined;
  readonly qa?: EmailPreviewQa | undefined;
  readonly className?: string | undefined;
}

type PreviewView = 'visual' | 'text' | 'details';

export function EmailPreviewFrame({
  subject,
  html,
  text,
  from = 'Not available',
  replyTo = 'Not available',
  recipient,
  intendedRecipient,
  supportEmail,
  templateKey,
  templateVersion,
  isSampleFixture,
  fixtureName,
  showBanner = true,
  qa,
  className,
}: EmailPreviewFrameProps) {
  const effectiveRecipient = recipient ?? intendedRecipient ?? 'Not available';
  const effectiveReplyTo = supportEmail ?? replyTo;
  const [view, setView] = useState<PreviewView>('visual');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [colorScheme, setColorScheme] = useState<'light' | 'dark'>('light');
  const [copyState, setCopyState] = useState<{
    readonly target: 'html' | 'text' | null;
    readonly status: 'idle' | 'copied' | 'error';
  }>({ target: null, status: 'idle' });

  const preheader = useMemo(
    () => qa?.preheader ?? extractPreheaderText(html),
    [qa?.preheader, html],
  );
  const htmlBytes = useMemo(
    () => qa?.htmlByteLength ?? getUtf8ByteLength(html),
    [qa?.htmlByteLength, html],
  );
  const clipStatus = useMemo(() => getGmailClipStatus(htmlBytes), [htmlBytes]);
  const warnings = useMemo(
    () =>
      qa?.warnings ??
      computeClientPreviewWarnings({ subject, preheader, htmlByteLength: htmlBytes, text }),
    [qa?.warnings, subject, preheader, htmlBytes, text],
  );
  const sender = useMemo(() => parseSenderParts(from), [from]);
  const iframeSrcDoc = useMemo(
    () => (colorScheme === 'dark' ? simulateDarkModeEmailHtml(html) : html),
    [colorScheme, html],
  );

  const copyContent = async (target: 'html' | 'text', content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopyState({ target, status: 'copied' });
      setTimeout(() => setCopyState({ target: null, status: 'idle' }), 2000);
    } catch {
      setCopyState({ target, status: 'error' });
      setTimeout(() => setCopyState({ target: null, status: 'idle' }), 2500);
    }
  };

  const sizeBadgeTone =
    clipStatus.level === 'danger'
      ? 'border-destructive/40 bg-destructive/10 text-destructive'
      : clipStatus.level === 'warning'
        ? 'border-warning/40 bg-warning/10 text-warning'
        : 'border-border bg-background text-muted-foreground';

  return (
    <div
      className={cn(
        'flex flex-col rounded-xl border border-border bg-card text-card-foreground shadow-2xs overflow-hidden',
        className,
      )}
    >
      {/* QA Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-muted/30 p-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          {/* View Tabs: Visual | Plain Text | Details */}
          <div
            role="tablist"
            aria-label="Preview view"
            className="flex rounded-lg border border-border bg-background p-0.5 text-xs shadow-2xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === 'visual'}
              onClick={() => setView('visual')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150',
                view === 'visual'
                  ? 'bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Monitor className="size-3.5" aria-hidden="true" />
              <span>Visual</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'text'}
              onClick={() => setView('text')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150',
                view === 'text'
                  ? 'bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <FileText className="size-3.5" aria-hidden="true" />
              <span>Plain Text</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'details'}
              onClick={() => setView('details')}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150',
                view === 'details'
                  ? 'bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Info className="size-3.5" aria-hidden="true" />
              <span>Details</span>
              {warnings.length > 0 ? (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning/20 px-1 text-[10px] font-bold text-warning tabular-nums">
                  {warnings.length}
                </span>
              ) : null}
            </button>
          </div>

          {/* Viewport & Theme Controls (Visual Mode) */}
          {view === 'visual' ? (
            <>
              <div
                aria-label="Preview viewport"
                className="flex rounded-lg border border-border bg-background p-0.5 text-xs shadow-2xs"
              >
                <button
                  type="button"
                  aria-pressed={viewport === 'desktop'}
                  onClick={() => setViewport('desktop')}
                  className={cn(
                    'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150',
                    viewport === 'desktop'
                      ? 'bg-secondary text-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  title="Desktop width (640px)"
                >
                  <Monitor className="size-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Desktop</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewport === 'mobile'}
                  onClick={() => setViewport('mobile')}
                  className={cn(
                    'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150',
                    viewport === 'mobile'
                      ? 'bg-secondary text-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  title="Mobile width (375px)"
                >
                  <Smartphone className="size-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Mobile</span>
                </button>
              </div>

              <div
                aria-label="Email color scheme preview"
                className="flex rounded-lg border border-border bg-background p-0.5 text-xs shadow-2xs"
              >
                <button
                  type="button"
                  aria-pressed={colorScheme === 'light'}
                  onClick={() => setColorScheme('light')}
                  className={cn(
                    'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150',
                    colorScheme === 'light'
                      ? 'bg-secondary text-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  title="Simulate light mode"
                >
                  <Sun className="size-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Light</span>
                </button>
                <button
                  type="button"
                  aria-pressed={colorScheme === 'dark'}
                  onClick={() => setColorScheme('dark')}
                  className={cn(
                    'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150',
                    colorScheme === 'dark'
                      ? 'bg-secondary text-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  title="Simulate dark mode (preview only)"
                >
                  <Moon className="size-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Dark</span>
                </button>
              </div>
            </>
          ) : null}
        </div>

        {/* Right Side: Size Pill, Fixture Badge & Copy Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant="outline"
            title={clipStatus.summary}
            className={cn('font-mono text-[10px] tabular-nums', sizeBadgeTone)}
          >
            {clipStatus.kbLabel} / {clipStatus.limitKbLabel}
          </Badge>

          {isSampleFixture === true ? (
            <Badge
              variant="outline"
              className="border-warning/30 bg-warning/10 text-warning text-[10px]"
            >
              Sample{fixtureName ? ` · ${fixtureName}` : ''}
            </Badge>
          ) : isSampleFixture === false ? (
            <Badge variant="secondary" className="text-[10px]">
              Real Order
            </Badge>
          ) : null}

          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => void copyContent('html', html)}
            title="Copy original production HTML"
          >
            {copyState.target === 'html' && copyState.status === 'copied' ? (
              <Check className="mr-1 size-3 text-success" aria-hidden="true" />
            ) : (
              <Code2 className="mr-1 size-3" aria-hidden="true" />
            )}
            {copyState.target === 'html' && copyState.status === 'copied'
              ? 'Copied'
              : copyState.target === 'html' && copyState.status === 'error'
                ? 'Failed'
                : 'HTML'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => void copyContent('text', text)}
            title="Copy plain-text fallback"
          >
            {copyState.target === 'text' && copyState.status === 'copied' ? (
              <Check className="mr-1 size-3 text-success" aria-hidden="true" />
            ) : (
              <Copy className="mr-1 size-3" aria-hidden="true" />
            )}
            {copyState.target === 'text' && copyState.status === 'copied'
              ? 'Copied'
              : copyState.target === 'text' && copyState.status === 'error'
                ? 'Failed'
                : 'Text'}
          </Button>
        </div>
      </div>

      {/* Compact Inbox Row Simulator (Gmail / Apple Mail snippet preview) */}
      <div className="border-b border-border bg-background px-4 py-2.5 sm:px-5">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Inbox Snippet Preview ({viewport === 'mobile' ? 'Mobile' : 'Desktop'})
        </p>
        <div
          className={cn(
            'rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-2xs',
            viewport === 'mobile' ? 'max-w-[375px]' : 'w-full',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-foreground">{sender.displayName}</span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              Just now
            </span>
          </div>
          <div className={cn('mt-0.5 text-xs', viewport === 'mobile' ? 'space-y-0.5' : 'flex items-baseline gap-1.5 min-w-0')}>
            <span className={cn('font-semibold text-foreground', viewport === 'mobile' ? 'block truncate' : 'shrink-0 max-w-[55%] truncate')}>
              {subject}
            </span>
            {preheader ? (
              <span className={cn('text-muted-foreground truncate', viewport === 'mobile' ? 'block' : 'min-w-0')}>
                {viewport === 'desktop' ? '— ' : ''}
                {preheader}
              </span>
            ) : (
              <span className="italic text-muted-foreground/70">No preheader set</span>
            )}
          </div>
        </div>
      </div>

      {/* Preview Warning Banner */}
      {showBanner ? (
        <div className="flex items-center gap-2 border-b border-warning/25 bg-warning/10 px-4 py-2 text-xs font-medium text-warning">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span>
            PREVIEW ONLY — Zero side effects.{' '}
            {colorScheme === 'dark'
              ? 'Dark mode is simulated for QA; exported/sent HTML stays untouched.'
              : 'No email or external request was sent.'}
          </span>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div
        className={cn(
          'flex min-h-[460px] max-h-[680px] w-full justify-center overflow-auto p-4 sm:p-6',
          view === 'visual' && colorScheme === 'dark' ? 'bg-neutral-950' : 'bg-muted/20',
        )}
      >
        {view === 'text' ? (
          <div className="h-fit w-full max-w-[78ch] rounded-lg border border-border bg-background p-5 shadow-2xs">
            <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground selection:bg-primary/20">
              {text || 'No plain-text fallback provided.'}
            </pre>
          </div>
        ) : view === 'details' ? (
          <div className="h-fit w-full max-w-2xl space-y-4">
            {/* Deliverability Envelope */}
            <div className="rounded-lg border border-border bg-card p-4 shadow-2xs">
              <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Envelope & Deliverability
              </h4>
              <dl className="grid gap-2.5 text-xs sm:grid-cols-[150px_1fr]">
                <dt className="font-medium text-muted-foreground">Subject</dt>
                <dd className="text-foreground break-words">{subject}</dd>
                <dt className="font-medium text-muted-foreground">Preheader</dt>
                <dd className="text-foreground break-words">
                  {preheader ?? <span className="italic text-muted-foreground">None detected</span>}
                </dd>
                <dt className="font-medium text-muted-foreground">From</dt>
                <dd className="font-mono text-foreground break-all">{from}</dd>
                <dt className="font-medium text-muted-foreground">Reply-To</dt>
                <dd className="font-mono text-primary break-all">{effectiveReplyTo}</dd>
                <dt className="font-medium text-muted-foreground">To</dt>
                <dd className="font-mono text-foreground break-all">{effectiveRecipient}</dd>
                {templateKey ? (
                  <>
                    <dt className="font-medium text-muted-foreground">Template</dt>
                    <dd className="font-mono text-foreground">
                      {templateKey}
                      {templateVersion != null ? ` (v${templateVersion})` : ''}
                    </dd>
                  </>
                ) : null}
                {qa ? (
                  <>
                    <dt className="font-medium text-muted-foreground">Resend category</dt>
                    <dd>
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {qa.category}
                      </Badge>
                    </dd>
                    <dt className="font-medium text-muted-foreground">RFC 8058 Unsubscribe</dt>
                    <dd className="flex items-center gap-1.5">
                      {qa.unsubscribeEligible ? (
                        <Badge
                          variant="outline"
                          className="border-success/30 bg-success/10 text-success text-[10px]"
                        >
                          <ShieldCheck className="mr-1 size-3" aria-hidden="true" />
                          One-Click Enabled
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          Exempt (Mandatory / Security)
                        </Badge>
                      )}
                    </dd>
                  </>
                ) : null}
              </dl>
            </div>

            {/* Headers Preview */}
            {qa && Object.keys(qa.headersPreview).length > 0 ? (
              <div className="rounded-lg border border-border bg-card p-4 shadow-2xs">
                <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Compliance Headers Preview
                </h4>
                <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px] text-foreground">
                  {Object.entries(qa.headersPreview).map(([key, value]) => (
                    <div key={key} className="break-all">
                      <span className="font-semibold text-primary">{key}:</span> {value}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Gmail Clipping Budget Bar */}
            <div className="rounded-lg border border-border bg-card p-4 shadow-2xs">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-wider text-muted-foreground">
                  Gmail 102 KB Clipping Budget
                </span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {clipStatus.kbLabel} / {clipStatus.limitKbLabel} ({clipStatus.percent}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-150',
                    clipStatus.level === 'danger'
                      ? 'bg-destructive'
                      : clipStatus.level === 'warning'
                        ? 'bg-warning'
                        : 'bg-success',
                  )}
                  style={{ width: `${clipStatus.percent}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{clipStatus.summary}</p>
            </div>

            {/* QA Warnings */}
            <div className="rounded-lg border border-border bg-card p-4 shadow-2xs">
              <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                QA Checks
              </h4>
              {warnings.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-success">
                  <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
                  <span>All automated QA checks passed (subject, preheader, plain text, size).</span>
                </div>
              ) : (
                <ul className="space-y-2">
                  {warnings.map((warning) => (
                    <li
                      key={warning.code}
                      className={cn(
                        'flex items-start gap-2 rounded-md border px-3 py-2 text-xs',
                        warning.severity === 'danger'
                          ? 'border-destructive/30 bg-destructive/10 text-destructive'
                          : 'border-warning/30 bg-warning/10 text-warning',
                      )}
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>{warning.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <div
            className={cn(
              'overflow-hidden rounded-xl border shadow-md transition-[max-width,width] duration-150 ease-out',
              colorScheme === 'dark'
                ? 'border-neutral-800 bg-neutral-950'
                : 'border-border bg-white',
              viewport === 'desktop'
                ? 'w-full max-w-[640px]'
                : 'w-[375px] max-w-full ring-8 ring-neutral-800/10',
            )}
          >
            {/* Strictly sandboxed iframe (no scripts, no same-origin privilege) */}
            <iframe
              title={`Email preview: ${subject}`}
              srcDoc={iframeSrcDoc}
              sandbox=""
              className={cn(
                'w-full border-none',
                viewport === 'desktop' ? 'min-h-[520px] h-[580px]' : 'min-h-[580px] h-[640px]',
              )}
            />
          </div>
        )}
      </div>
    </div>
  );
}
