import type { MessagingReportSummary } from '@maevelle/contracts/messaging';
import type { ReportFilters } from './reports-controls';

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection when opened in Excel / Google Sheets.
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportMessagingReportCsv(report: MessagingReportSummary, filters: ReportFilters) {
  const lines: string[] = [];
  const push = (...cells: (string | number | null | undefined)[]) =>
    lines.push(cells.map(escapeCsvCell).join(','));

  push('Section', 'Metric / Key', 'Value 1', 'Value 2', 'Value 3', 'Value 4');
  push('Filters', 'Range', filters.from, filters.to, filters.channelKind || 'ALL', filters.assigneeMembershipId || 'ALL');
  push('Summary', 'Total Conversations', report.totals.total);
  push('Summary', 'New', report.totals.new);
  push('Summary', 'Open', report.totals.open);
  push('Summary', 'Pending', report.totals.pending);
  push('Summary', 'Resolved', report.totals.resolved);
  push('Summary', 'Closed', report.totals.closed);
  push('Summary', 'Unanswered', report.totals.unanswered);
  push('Summary', 'Reopened', report.totals.reopened);
  push('Summary', 'Inbound Messages', report.totals.inboundMessages);
  push('Summary', 'Outbound Replies (Total)', report.totals.outboundMessages);
  push('Summary', 'Outbound Replies (Meta History)', report.totals.providerReplies);
  push('Summary', 'Pending Follow-ups', report.totals.pendingFollowUps);
  push('Summary', 'Overdue Follow-ups', report.totals.overdueFollowUps);
  push(
    'Response',
    'First Response (sec: avg / median / p90 / count)',
    report.response.averageFirstResponseSeconds,
    report.response.medianFirstResponseSeconds ?? '',
    report.response.p90FirstResponseSeconds ?? '',
    report.response.firstResponseCount,
  );
  push(
    'Response',
    'Resolution (sec: avg / median / p90 / count)',
    report.response.averageResolutionSeconds,
    report.response.medianResolutionSeconds ?? '',
    report.response.p90ResolutionSeconds ?? '',
    report.response.resolutionCount,
  );

  if (report.feedback) {
    push(
      'CSAT',
      'Website Feedback (total / helpful / needs_follow_up / unhelpful)',
      report.feedback.totalResponses,
      report.feedback.helpfulCount,
      report.feedback.needsFollowUpCount,
      report.feedback.unhelpfulCount,
    );
  }

  for (const channel of report.byChannel) {
    push(
      'Channel',
      channel.channelKind,
      channel.count,
      channel.inboundMessages,
      channel.outboundMessages,
      channel.averageFirstResponseSeconds ?? '',
    );
  }

  for (const agent of report.byAgent) {
    push(
      'Agent',
      agent.displayName,
      agent.assigned,
      agent.outboundMessages,
      agent.averageFirstResponseSeconds ?? '',
      agent.resolvedCount ?? '',
    );
  }

  for (const day of report.dailyActivity) {
    push('Daily', day.date, day.inboundMessages, day.outboundMessages);
  }

  if (report.hourlyActivity) {
    for (const hour of report.hourlyActivity) {
      push('Hourly', `${String(hour.hour).padStart(2, '0')}:00`, hour.inboundMessages, hour.outboundMessages);
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `maevelle-messaging-report-${filters.from}-to-${filters.to}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
