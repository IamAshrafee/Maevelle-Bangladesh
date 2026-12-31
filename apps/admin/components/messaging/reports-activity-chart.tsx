'use client';

import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import type { MessagingReportDay } from '@maevelle/contracts/messaging';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';

const series = {
  inboundMessages: { label: 'Customer messages', color: 'var(--chart-1)' },
  outboundMessages: { label: 'Recorded sent replies', color: 'var(--chart-2)' },
} satisfies ChartConfig;
const dateLabel = new Intl.DateTimeFormat('en-BD', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const fullDateLabel = new Intl.DateTimeFormat('en-BD', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

export function MessagingActivityChart({ days }: { days: readonly MessagingReportDay[] }) {
  let totalInbound = 0;
  let totalOutbound = 0;
  let peakDay: MessagingReportDay | null = null;
  for (const day of days) {
    totalInbound += day.inboundMessages;
    totalOutbound += day.outboundMessages;
    if (!peakDay || day.inboundMessages > peakDay.inboundMessages) peakDay = day;
  }

  return (
    <Card className="shadow-2xs border-border">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-semibold">Daily message volume</CardTitle>
            <CardDescription className="text-xs">
              Incoming customer messages and recorded sent replies, by day
            </CardDescription>
          </div>
          {totalInbound > 0 || totalOutbound > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              <span>
                In: <strong className="text-foreground">{totalInbound}</strong>
              </span>
              <span>
                Out: <strong className="text-foreground">{totalOutbound}</strong>
              </span>
              {peakDay && peakDay.inboundMessages > 0 ? (
                <span>
                  Peak:{' '}
                  <strong className="text-foreground">
                    {dateLabel.format(new Date(`${peakDay.date}T00:00:00Z`))}
                  </strong>{' '}
                  ({peakDay.inboundMessages})
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {totalInbound > 0 || totalOutbound > 0 ? (
          <ChartContainer config={series} className="h-60 w-full min-w-0 sm:h-64">
            <LineChart accessibilityLayer data={[...days]} margin={{ left: 0, right: 12 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                minTickGap={28}
                tickFormatter={(day: string) => dateLabel.format(new Date(`${day}T00:00:00Z`))}
              />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={34} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const raw = payload?.[0]?.payload?.date;
                      return typeof raw === 'string'
                        ? fullDateLabel.format(new Date(`${raw}T00:00:00Z`))
                        : '';
                    }}
                  />
                }
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Line
                dataKey="inboundMessages"
                stroke="var(--color-inboundMessages)"
                strokeWidth={2}
                dot={days.length === 1}
                isAnimationActive={false}
              />
              <Line
                dataKey="outboundMessages"
                stroke="var(--color-outboundMessages)"
                strokeWidth={2}
                dot={days.length === 1}
                isAnimationActive={false}
              />
            </LineChart>
          </ChartContainer>
        ) : (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            No messages match the selected filters.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
