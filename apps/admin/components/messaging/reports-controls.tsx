'use client';

import { Download, RefreshCw } from 'lucide-react';
import {
  MAX_MESSAGING_REPORT_DAYS,
  MESSAGING_REPORT_TIMEZONE,
  type ChannelKind,
  type MessagingReportSummary,
} from '@maevelle/contracts/messaging';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { getDateRangeFromPreset, type DateRangePreset } from '@/lib/analytics/types';
import { cn } from '@/lib/utils';

export interface ReportFilters {
  from: string;
  to: string;
  channelKind: ChannelKind | '';
  assigneeMembershipId: string;
}

const presets = [
  { label: '7 days', value: 'LAST_7_DAYS' },
  { label: '30 days', value: 'LAST_30_DAYS' },
  { label: '90 days', value: 'LAST_90_DAYS' },
] as const satisfies readonly { label: string; value: DateRangePreset }[];

export const reportChannels = {
  WEBSITE: 'Website Live Chat',
  FACEBOOK: 'Facebook Messenger',
  INSTAGRAM: 'Instagram Direct',
} as const satisfies Record<ChannelKind, string>;

export function isValidReportDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.getUTCFullYear() >= 1 &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function defaultReportFilters(): ReportFilters {
  return {
    ...getDateRangeFromPreset('LAST_30_DAYS', MESSAGING_REPORT_TIMEZONE),
    channelKind: '',
    assigneeMembershipId: '',
  };
}

export function ReportsControls({
  draft,
  applied,
  onChange,
  onApply,
  onRefresh,
  onExport,
  canExport,
  assignees,
  loading,
}: {
  draft: ReportFilters;
  applied: ReportFilters;
  onChange: (filters: ReportFilters) => void;
  onApply: (filters: ReportFilters) => void;
  onRefresh: () => void;
  onExport: () => void;
  canExport: boolean;
  assignees: MessagingReportSummary['assigneeOptions'];
  loading: boolean;
}) {
  const fromValid = isValidReportDate(draft.from);
  const toValid = isValidReportDate(draft.to);
  const days =
    fromValid && toValid
      ? (Date.parse(`${draft.to}T00:00:00Z`) - Date.parse(`${draft.from}T00:00:00Z`)) / 86_400_000 + 1
      : NaN;
  const invalid = !Number.isFinite(days) || days < 1 || days > MAX_MESSAGING_REPORT_DAYS;
  const dirty =
    draft.from !== applied.from ||
    draft.to !== applied.to ||
    draft.channelKind !== applied.channelKind ||
    draft.assigneeMembershipId !== applied.assigneeMembershipId;

  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-2xs sm:p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!invalid) onApply(draft);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold tracking-tight">Messaging Analytics</h2>
            {dirty ? (
              <Badge variant="outline" className="border-warning/40 bg-warning/10 text-[10px] text-warning">
                Unapplied changes
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">Reporting dates use Bangladesh time (BST).</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map(({ label, value }) => {
            const range = getDateRangeFromPreset(value, MESSAGING_REPORT_TIMEZONE);
            const active = applied.from === range.from && applied.to === range.to;
            return (
              <Button
                key={value}
                type="button"
                variant={active ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={active}
                className="min-h-8 text-xs"
                onClick={() => onApply({ ...applied, ...range })}
              >
                {label}
              </Button>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-8 gap-1.5 text-xs"
            onClick={onExport}
            disabled={!canExport}
            aria-label="Export report as CSV"
            title="Export CSV"
          >
            <Download className="size-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="min-h-8 min-w-8"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh report"
            title="Refresh report"
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 items-end gap-2.5 lg:grid-cols-5">
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>From</span>
          <Input
            type="date"
            value={draft.from}
            className="h-9 min-w-0 font-mono text-xs tabular-nums"
            onChange={(event) => onChange({ ...draft, from: event.target.value })}
          />
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>Through</span>
          <Input
            type="date"
            value={draft.to}
            className="h-9 min-w-0 font-mono text-xs tabular-nums"
            onChange={(event) => onChange({ ...draft, to: event.target.value })}
          />
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>Channel</span>
          <NativeSelect
            className="h-9 w-full text-xs"
            value={draft.channelKind}
            onChange={(event) =>
              onChange({ ...draft, channelKind: event.target.value as ReportFilters['channelKind'] })
            }
          >
            <NativeSelectOption value="">All channels</NativeSelectOption>
            {Object.entries(reportChannels).map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>Assigned to</span>
          <NativeSelect
            className="h-9 w-full text-xs"
            value={draft.assigneeMembershipId}
            onChange={(event) =>
              onChange({ ...draft, assigneeMembershipId: event.target.value })
            }
          >
            <NativeSelectOption value="">All assignees</NativeSelectOption>
            {assignees.map((agent) => (
              <NativeSelectOption key={agent.membershipId} value={agent.membershipId}>
                {agent.displayName}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Button
          type="submit"
          variant={dirty ? 'default' : 'outline'}
          disabled={invalid}
          className="col-span-2 h-9 lg:col-span-1"
        >
          Apply filters
        </Button>
      </div>
      {invalid ? (
        <p role="status" className="text-xs text-destructive">
          Choose a valid date range of up to {MAX_MESSAGING_REPORT_DAYS} days.
        </p>
      ) : null}
    </form>
  );
}
