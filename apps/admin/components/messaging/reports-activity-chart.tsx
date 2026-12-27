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
const dateLabel = new Intl.DateTimeFormat('en-BD', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function MessagingActivityChart({ days }: { days: readonly MessagingReportDay[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Daily message volume</CardTitle>
        <CardDescription>Incoming customer messages and recorded sent replies, by day</CardDescription>
      </CardHeader>
      <CardContent>
        {days.some((day) => day.inboundMessages || day.outboundMessages) ? (
          <ChartContainer config={series} className="h-64 w-full">
            <LineChart accessibilityLayer data={[...days]} margin={{ left: 0, right: 12 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={28}
                tickFormatter={(day: string) => dateLabel.format(new Date(day))} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Line dataKey="inboundMessages" stroke="var(--color-inboundMessages)" strokeWidth={2}
                dot={days.length === 1} isAnimationActive={false} />
              <Line dataKey="outboundMessages" stroke="var(--color-outboundMessages)" strokeWidth={2}
                dot={days.length === 1} isAnimationActive={false} />
            </LineChart>
          </ChartContainer>
        ) : (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            No messages match the selected filters.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
