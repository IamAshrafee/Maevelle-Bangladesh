import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BusinessHoursEditor } from '../components/messaging/business-hours-settings';
import { MessagingActivityChart } from '../components/messaging/reports-activity-chart';
import { ReportsControls } from '../components/messaging/reports-controls';
import { ReportsChannelBreakdown } from '../components/messaging/reports-channel-breakdown';
import {
  formatLocalDateTime,
  formatMoney,
  getFollowUpPresets,
  isSameDay,
} from '../components/messaging/format';

it('renders an editable first-time business-hours schedule when no schedule exists', () => {
  const html = renderToStaticMarkup(<BusinessHoursEditor initialValue={null} onReload={() => {}} />);
  expect(html).toContain('No schedule has been saved');
  expect(html).toContain('Weekly Operating Schedule');
  expect(html).toContain('Asia/Dhaka');
  expect(html).toContain('Monday support hours');
  expect(html).toContain('Save all hours');
});

it('keeps the report filters available with no message activity', () => {
  const markup = renderToStaticMarkup(
    <>
      <ReportsControls
        draft={{ from: '2026-01-01', to: '2026-01-07', channelKind: '', assigneeMembershipId: '' }}
        applied={{ from: '2026-01-01', to: '2026-01-07', channelKind: '', assigneeMembershipId: '' }}
        assignees={[{ membershipId: 'agent-a', displayName: 'Support Agent' }]}
        loading={false}
        canExport={false}
        onChange={() => {}}
        onApply={() => {}}
        onRefresh={() => {}}
        onExport={() => {}}
      />
      <MessagingActivityChart days={[]} />
    </>,
  );
  expect(markup).toContain('Bangladesh time');
  expect(markup).toContain('All channels');
  expect(markup).toContain('Support Agent');
  expect(markup).toContain('Apply filters');
  expect(markup).toContain('No messages match the selected filters');
});

it('shows all three messaging channels and identifies imported Meta replies', () => {
  const markup = renderToStaticMarkup(<ReportsChannelBreakdown channels={[{
    channelKind: 'FACEBOOK', count: 2, inboundMessages: 3, outboundMessages: 2,
    providerReplies: 1, firstResponseCount: 1, averageFirstResponseSeconds: 180,
  }]} />);
  expect(markup).toContain('Storefront and Checkout');
  expect(markup).toContain('Website Live Chat');
  expect(markup).toContain('Facebook Messenger');
  expect(markup).toContain('Instagram Direct');
  expect(markup).toContain('from Meta history');
  expect(markup).toContain('3m');
});

describe('Messaging Format Helpers & Presets', () => {
  it('formats local date-time strings properly for datetime-local input', () => {
    const date = new Date(2026, 9, 25, 14, 30, 0); // Oct 25, 2026 14:30
    const formatted = formatLocalDateTime(date);
    expect(formatted).toBe('2026-10-25T14:30');
  });

  it('generates 4 quick follow-up presets with valid local timestamps', () => {
    const presets = getFollowUpPresets();
    expect(presets).toHaveLength(4);
    expect(presets.map((p) => p.label)).toEqual([
      'In 1 hour',
      'Tomorrow 10 AM',
      'In 2 days',
      'Next Monday',
    ]);
    presets.forEach((preset) => {
      expect(preset.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
      expect(new Date(preset.value).getTime()).toBeGreaterThan(Date.now());
    });
  });

  it('formats BDT currency with tabular decimal precision', () => {
    const result = formatMoney('1450.50', 'BDT');
    expect(result).toContain('1,450.50');
  });

  it('identifies same calendar days regardless of hours', () => {
    const date1 = new Date(2026, 10, 18, 9, 0, 0);
    const date2 = new Date(2026, 10, 18, 21, 30, 0);
    const date3 = new Date(2026, 10, 19, 9, 0, 0);
    expect(isSameDay(date1, date2)).toBe(true);
    expect(isSameDay(date1, date3)).toBe(false);
  });
});
