'use client';

import type { ChannelKind, MessagingReportChannel } from '@maevelle/contracts/messaging';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatMessagingDuration } from './format';
import { reportChannels } from './reports-controls';

const channelKinds = ['WEBSITE', 'FACEBOOK', 'INSTAGRAM'] as const;
const countClassName = 'text-right font-mono tabular-nums';

export function ReportsChannelBreakdown({
  channels,
  selectedChannel,
}: {
  channels: readonly MessagingReportChannel[];
  selectedChannel?: ChannelKind | '';
}) {
  const rows = selectedChannel ? [selectedChannel] : channelKinds;
  const byChannel = new Map(channels.map((channel) => [channel.channelKind, channel]));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Channel breakdown</CardTitle>
        <CardDescription>
          Website Live Chat includes Storefront and Checkout. Facebook and Instagram totals cover messages received or imported into Maevelle.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Channel</TableHead>
              <TableHead className="text-right">New conversations</TableHead>
              <TableHead className="text-right">Inbound messages</TableHead>
              <TableHead className="text-right">Sent replies</TableHead>
              <TableHead className="text-right">First response</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((kind) => {
              const channel = byChannel.get(kind);
              return (
                <TableRow key={kind}>
                  <TableCell className="font-medium">{reportChannels[kind]}</TableCell>
                  <TableCell className={countClassName}>{channel?.count ?? 0}</TableCell>
                  <TableCell className={countClassName}>{channel?.inboundMessages ?? 0}</TableCell>
                  <TableCell className={countClassName}>
                    {channel?.outboundMessages ?? 0}
                    {channel?.providerReplies ? (
                      <span className="block text-xs text-muted-foreground">{channel.providerReplies} from Meta history</span>
                    ) : null}
                  </TableCell>
                  <TableCell className={countClassName}>
                    {formatMessagingDuration(channel?.averageFirstResponseSeconds ?? null)}
                    {channel?.firstResponseCount ? (
                      <span className="block text-xs text-muted-foreground">{channel.firstResponseCount} measured</span>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
