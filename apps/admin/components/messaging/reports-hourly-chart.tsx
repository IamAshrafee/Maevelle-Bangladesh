'use client';

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import type { MessagingReportHour } from '@maevelle/contracts/messaging';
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
  outboundMessages: { label: 'Sent replies', color: 'var(--chart-2)' },
} satisfies ChartConfig;

function formatHour(hour: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve} ${period}`;
}

export function MessagingHourlyChart({ hours }: { hours: readonly MessagingReportHour[] }) {
  const hasTraffic = hours.some((item) => item.inboundMessages || item.outboundMessages);
  const peak = hours.reduce<MessagingReportHour | null>(
    (best, item) =>
      !best || item.inboundMessages > best.inboundMessages ? item : best,
    null,
  );

  return (
    <Card className="shadow-2xs border-border">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-semibold">Hourly traffic distribution</CardTitle>
            <CardDescription className="text-xs">
              Customer messages and replies by hour (Bangladesh time) to tune business hours
            </CardDescription>
          </div>
          {peak && peak.inboundMessages > 0 ? (
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              Peak: <strong className="text-foreground">{formatHour(peak.hour)}</strong> ({peak.inboundMessages} inbound)
            </span>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {hasTraffic ? (
          <ChartContainer config={series} className="h-56 w-full min-w-0">
            <BarChart accessibilityLayer data={[...hours]} margin={{ left: 0, right: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="hour"
                tickLine={false}
                axisLine={false}
                minTickGap={20}
                tickFormatter={(hour: number) => `${String(hour).padStart(2, '0')}h`}
              />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const hour = payload?.[0]?.payload?.hour;
                      return typeof hour === 'number'
                        ? `${formatHour(hour)} – ${formatHour((hour + 1) % 24)} (BST)`
                        : '';
                    }}
                  />
                }
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar
                dataKey="inboundMessages"
                fill="var(--color-inboundMessages)"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="outboundMessages"
                fill="var(--color-outboundMessages)"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
        ) : (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            No hourly message activity recorded for the selected filters.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
