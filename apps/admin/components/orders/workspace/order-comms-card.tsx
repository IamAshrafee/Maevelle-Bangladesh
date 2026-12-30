'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ExternalLink,
  Mail,
  MessageSquareText,
  MessagesSquare,
} from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { WorkspaceTabs, type WorkspaceTabItem } from '@/components/ui/workspace-tabs';

import { OrderEmailStatus } from '../order-email-status';
import { OrderSmsStatus } from '../order-sms-status';

import { formatOrderDateTime, formatRelativeTime } from './order-formatters';
import { InfoHint } from './info-hint';

type CommsTab = 'email' | 'sms' | 'chat';

export function OrderCommsCard({
  order,
  onUpdated,
}: {
  readonly order: OrderWorkspaceDto;
  readonly onUpdated: () => void;
}) {
  const [tab, setTab] = useState<CommsTab>('email');
  const [drawerChannel, setDrawerChannel] = useState<'email' | 'sms' | null>(null);
  const mutatedRef = useRef(false);

  const closeDrawer = () => {
    setDrawerChannel(null);
    if (mutatedRef.current) {
      mutatedRef.current = false;
      onUpdated();
    }
  };

  const { email, sms } = order.communications;
  const chats = order.customer.recentConversations;

  const tabs: WorkspaceTabItem<CommsTab>[] = [
    { value: 'email', label: 'Email', count: email.totalCount },
    { value: 'sms', label: 'SMS', count: sms.totalCount },
    { value: 'chat', label: 'Chat', count: chats.length },
  ];

  return (
    <section
      id="section-comms"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="comms-heading"
    >
      <div className="border-b border-border px-5 pt-4 pb-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="comms-heading" className="text-sm font-semibold text-foreground">
            Communications
          </h2>
          <Link
            href={`/notifications?tab=history&sourceId=${encodeURIComponent(order.id)}`}
            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
          >
            All logs
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
        </div>
        <WorkspaceTabs
          items={tabs}
          value={tab}
          onValueChange={setTab}
          variant="underline"
          ariaLabel="Communication channels"
        />
      </div>

      <div className="p-5 text-xs">
        {tab === 'email' ? (
          <div className="space-y-3">
            {email.isSuppressed ? (
              <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 p-2.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                <span className="flex-1">
                  Email suppressed{email.suppressionReason ? ` (${email.suppressionReason})` : ''}.
                </span>
                <InfoHint text="Suppressed addresses are blocked from receiving email due to bounce, complaint, or manual opt-out. Clear in Email Operations." />
              </div>
            ) : null}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-muted/40 py-2">
                <p className="font-mono text-sm font-bold tabular-nums text-success">
                  {email.deliveredCount}
                </p>
                <p className="text-[10px] text-muted-foreground">Delivered</p>
              </div>
              <div className="rounded-lg bg-muted/40 py-2">
                <p className="font-mono text-sm font-bold tabular-nums text-foreground">
                  {email.pendingCount}
                </p>
                <p className="text-[10px] text-muted-foreground">Pending</p>
              </div>
              <div className="rounded-lg bg-muted/40 py-2">
                <p className="font-mono text-sm font-bold tabular-nums text-destructive">
                  {email.failedCount}
                </p>
                <p className="text-[10px] text-muted-foreground">Failed</p>
              </div>
            </div>

            {email.latest ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">
                    {email.latest.notificationType.replaceAll('_', ' ')}
                  </p>
                  <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {formatOrderDateTime(email.latest.createdAt)}
                  </p>
                </div>
                <StatusBadge status={email.latest.status} />
              </div>
            ) : (
              <p className="italic text-muted-foreground">
                {order.customer.email ? 'No emails sent for this order yet.' : 'No email address on this order.'}
              </p>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setDrawerChannel('email')}
            >
              <Mail className="mr-1.5 size-3.5" aria-hidden="true" />
              Manage & Preview Emails
            </Button>
          </div>
        ) : null}

        {tab === 'sms' ? (
          <div className="space-y-3">
            {sms.isSuppressed ? (
              <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 p-2.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                <span className="flex-1">
                  SMS suppressed{sms.suppressionReason ? ` (${sms.suppressionReason})` : ''}.
                </span>
                <InfoHint text="Suppressed phone numbers are blocked from transactional SMS. Manage suppressions in SMS Operations." />
              </div>
            ) : null}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-muted/40 py-2">
                <p className="font-mono text-sm font-bold tabular-nums text-success">
                  {sms.deliveredCount}
                </p>
                <p className="text-[10px] text-muted-foreground">Delivered</p>
              </div>
              <div className="rounded-lg bg-muted/40 py-2">
                <p className="font-mono text-sm font-bold tabular-nums text-foreground">
                  {sms.pendingCount}
                </p>
                <p className="text-[10px] text-muted-foreground">Pending</p>
              </div>
              <div className="rounded-lg bg-muted/40 py-2">
                <p className="font-mono text-sm font-bold tabular-nums text-destructive">
                  {sms.failedCount}
                </p>
                <p className="text-[10px] text-muted-foreground">Failed</p>
              </div>
            </div>

            {sms.latest ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">
                    {sms.latest.notificationType.replaceAll('_', ' ')}
                  </p>
                  <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {formatOrderDateTime(sms.latest.createdAt)}
                  </p>
                </div>
                <StatusBadge status={sms.latest.status} />
              </div>
            ) : (
              <p className="italic text-muted-foreground">No SMS notifications sent yet.</p>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setDrawerChannel('sms')}
            >
              <MessageSquareText className="mr-1.5 size-3.5" aria-hidden="true" />
              Manage & Preview SMS
            </Button>
          </div>
        ) : null}

        {tab === 'chat' ? (
          <div className="space-y-2.5">
            {chats.length > 0 ? (
              <ul className="space-y-2">
                {chats.map((conv) => (
                  <li key={conv.id}>
                    <Link
                      href={`/messaging?conversationId=${encodeURIComponent(conv.id)}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2.5 transition-colors hover:bg-muted/50"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="secondary" className="text-[10px]">
                            {conv.channelKind}
                          </Badge>
                          <span className="text-[10px] uppercase text-muted-foreground">
                            {conv.status}
                          </span>
                        </div>
                        <p className="truncate font-medium text-foreground">
                          {conv.subject ?? 'Customer conversation'}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                        {formatRelativeTime(conv.lastMessageAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-5 text-center">
                <MessagesSquare className="mb-1.5 size-5 text-muted-foreground/60" aria-hidden="true" />
                <p className="text-muted-foreground">No linked inbox conversations yet.</p>
                <Link href="/messaging" className="mt-1.5 text-primary hover:underline">
                  Open Live Inbox
                </Link>
              </div>
            )}
          </div>
        ) : null}
        {order.communications.linkedPaymentNotificationCount &&
        order.communications.linkedPaymentNotificationCount > 0 ? (
          <p className="mt-3 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
            Plus{' '}
            <span className="font-mono tabular-nums text-foreground">
              {order.communications.linkedPaymentNotificationCount}
            </span>{' '}
            payment notification
            {order.communications.linkedPaymentNotificationCount === 1 ? '' : 's'} linked to this
            order.
          </p>
        ) : null}
      </div>

      {/* Full Email / SMS Operations Drawer reusing existing authoritative panels */}
      <Sheet
        open={drawerChannel !== null}
        onOpenChange={(open) => {
          if (!open) closeDrawer();
        }}
      >
        <SheetContent className="sm:max-w-2xl">
          <SheetHeader className="border-b border-border">
            <SheetTitle>
              {drawerChannel === 'email' ? 'Order Email Operations' : 'Order SMS Operations'}
            </SheetTitle>
            <SheetDescription>
              Preview, send, retry, or inspect delivery diagnostics without leaving this order.
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="p-4 sm:p-5">
            {drawerChannel === 'email' ? (
              <OrderEmailStatus
                orderId={order.id}
                hasEmail={Boolean(order.customer.email)}
                embedded
                onMutated={() => {
                  mutatedRef.current = true;
                }}
              />
            ) : drawerChannel === 'sms' ? (
              <OrderSmsStatus
                orderId={order.id}
                embedded
                onMutated={() => {
                  mutatedRef.current = true;
                }}
              />
            ) : null}
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="outline" onClick={closeDrawer}>
              Close
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </section>
  );
}
