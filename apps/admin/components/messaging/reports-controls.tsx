'use client';

import { RefreshCw } from 'lucide-react';
import {
  MAX_MESSAGING_REPORT_DAYS,
  MESSAGING_REPORT_TIMEZONE,
  type ChannelKind,
  type MessagingReportSummary,
} from '@maevelle/contracts/messaging';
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

export function defaultReportFilters(): ReportFilters {
  return {
    ...getDateRangeFromPreset('LAST_30_DAYS', MESSAGING_REPORT_TIMEZONE),
    channelKind: '',
    assigneeMembershipId: '',
  };
}

export function ReportsControls({
  draft,
  onChange,
  onApply,
  onRefresh,
  assignees,
  loading,
}: {
  draft: ReportFilters;
  onChange: (filters: ReportFilters) => void;
  onApply: (filters: ReportFilters) => void;
  onRefresh: () => void;
  assignees: MessagingReportSummary['assigneeOptions'];
  loading: boolean;
}) {
  const days = (Date.parse(draft.to) - Date.parse(draft.from)) / 86_400_000 + 1;
  const invalid = !Number.isFinite(days) || days < 1 || days > MAX_MESSAGING_REPORT_DAYS;

  return (
    <form className="space-y-4 rounded-xl border border-border bg-card p-4" onSubmit={(event) => {
      event.preventDefault();
      if (!invalid) onApply(draft);
    }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Messaging Analytics</h2>
          <p className="text-xs text-muted-foreground">Reporting dates use Bangladesh time.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map(({ label, value }) => {
            const range = getDateRangeFromPreset(value, MESSAGING_REPORT_TIMEZONE);
            const active = draft.from === range.from && draft.to === range.to;
            return (
              <Button
                key={value}
                type="button"
                variant={active ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={active}
                className="min-h-8 text-xs"
                onClick={() => onApply({ ...draft, ...range })}
              >
                {label}
              </Button>
            );
          })}
          <Button type="button" variant="ghost" size="icon-sm" className="min-h-8 min-w-8"
            onClick={onRefresh} disabled={loading} aria-label="Refresh report">
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-5">
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>From</span>
          <Input type="date" value={draft.from} className="min-w-0 font-mono tabular-nums"
            onChange={(event) => onChange({ ...draft, from: event.target.value })} />
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>Through</span>
          <Input type="date" value={draft.to} className="min-w-0 font-mono tabular-nums"
            onChange={(event) => onChange({ ...draft, to: event.target.value })} />
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>Channel</span>
          <NativeSelect className="w-full" value={draft.channelKind}
            onChange={(event) => onChange({ ...draft, channelKind: event.target.value as ReportFilters['channelKind'] })}>
            <NativeSelectOption value="">All channels</NativeSelectOption>
            {Object.entries(reportChannels).map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium">
          <span>Assigned to</span>
          <NativeSelect className="w-full" value={draft.assigneeMembershipId}
            onChange={(event) => onChange({ ...draft, assigneeMembershipId: event.target.value })}>
            <NativeSelectOption value="">All assignees</NativeSelectOption>
            {assignees.map((agent) => (
              <NativeSelectOption key={agent.membershipId} value={agent.membershipId}>{agent.displayName}</NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit" disabled={invalid} className="col-span-2 lg:col-span-1">Apply filters</Button>
      </div>
      {invalid ? <p role="status" className="text-sm text-destructive">Choose a valid date range of up to {MAX_MESSAGING_REPORT_DAYS} days.</p> : null}
    </form>
  );
}
