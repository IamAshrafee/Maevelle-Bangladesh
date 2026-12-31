'use client';

import { ArrowUpRight } from 'lucide-react';
import type { ChannelKind, MessagingReportChannel } from '@maevelle/contracts/messaging';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatMessagingDuration } from './format';
import { reportChannels } from './reports-controls';

const channelKinds = ['WEBSITE', 'FACEBOOK', 'INSTAGRAM'] as const;
const countClassName = 'text-right font-mono text-xs tabular-nums';

export function ReportsChannelBreakdown({
  channels,
  selectedChannel,
  onSelectChannel,
}: {
  channels: readonly MessagingReportChannel[];
  selectedChannel?: ChannelKind | '';
  onSelectChannel?: (channelKind: ChannelKind) => void;
}) {
  const rows = selectedChannel ? [selectedChannel] : channelKinds;
  const byChannel = new Map(channels.map((channel) => [channel.channelKind, channel]));

  return (
    <Card className="shadow-2xs border-border">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold">Channel breakdown</CardTitle>
        <CardDescription className="text-xs">
          Website Live Chat includes Storefront and Checkout. Facebook and Instagram totals cover messages received or imported into Maevelle.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0 sm:px-6 sm:pb-5">
        <Table density="compact" containerClassName="border-0 rounded-none shadow-none">
          <TableHeader>
            <TableRow>
              <TableHead>Channel</TableHead>
              <TableHead className="text-right">New</TableHead>
              <TableHead className="text-right">Inbound</TableHead>
              <TableHead className="text-right">Sent</TableHead>
              <TableHead className="text-right">First response</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((kind) => {
              const channel = byChannel.get(kind);
              return (
                <TableRow
                  key={kind}
                  className={onSelectChannel ? 'cursor-pointer hover:bg-muted/50' : undefined}
                  onClick={onSelectChannel ? () => onSelectChannel(kind) : undefined}
                >
                  <TableCell className="text-xs font-medium">
                    <span className="inline-flex items-center gap-1">
                      {reportChannels[kind]}
                      {onSelectChannel ? (
                        <ArrowUpRight className="size-3 text-muted-foreground" aria-hidden="true" />
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className={countClassName}>{channel?.count ?? 0}</TableCell>
                  <TableCell className={countClassName}>{channel?.inboundMessages ?? 0}</TableCell>
                  <TableCell className={countClassName}>
                    {channel?.outboundMessages ?? 0}
                    {channel?.providerReplies ? (
                      <span className="block text-[11px] text-muted-foreground">
                        {channel.providerReplies} from Meta history
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className={countClassName}>
                    {formatMessagingDuration(channel?.averageFirstResponseSeconds ?? null)}
                    {channel?.firstResponseCount ? (
                      <span className="block text-[11px] text-muted-foreground">
                        {channel.firstResponseCount} measured
                      </span>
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
