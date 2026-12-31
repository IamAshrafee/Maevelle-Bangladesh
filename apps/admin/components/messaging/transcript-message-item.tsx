'use client';

import {
  AlertCircle,
  Check,
  CheckCheck,
  CornerUpLeft,
  Download,
  FileIcon,
  ImageIcon,
  Instagram,
  Loader2,
  RefreshCw,
  ShieldAlert,
  SmilePlus,
  X,
} from 'lucide-react';
import * as React from 'react';

import type { AttachmentView, ChannelKind, MessageView } from '@maevelle/contracts/messaging';

import { Button } from '@/components/ui/button';
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from '@/components/ui/message';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { formatFileSize, formatTime } from './format';
import type { PendingMessage } from './types';

const QUICK_REACTIONS = ['❤️', '👍', '😊', '😮', '😢', '🙏'] as const;

export function HighlightedText({ text, query }: { text: string; query?: string | undefined }) {
  if (!query || !query.trim()) {
    return <>{text}</>;
  }
  const trimmed = query.trim();
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === trimmed.toLowerCase() ? (
          <mark key={index} className="rounded-xs bg-warning/35 px-0.5 font-medium text-foreground">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

function AttachmentPreview({
  attachment,
  searchQuery,
}: {
  attachment: AttachmentView;
  searchQuery?: string | undefined;
}) {
  const isImage =
    attachment.kind === 'IMAGE' ||
    attachment.mimeType?.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|svg)$/i.test(attachment.fileName ?? '');

  const href = attachment.downloadPath;

  const isQuarantined =
    attachment.securityStatus === 'QUARANTINED' ||
    attachment.securityStatus === 'REJECTED' ||
    attachment.securityStatus === 'PURGED';

  if (isImage && !isQuarantined && href) {
    return (
      <div className="group/attachment relative mt-1.5 overflow-hidden rounded-lg border border-border bg-muted/40">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="block overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          title={attachment.fileName ?? 'View image'}
        >
          <img
            src={href}
            alt={attachment.fileName ?? 'Customer attachment'}
            loading="lazy"
            className="max-h-64 max-w-full rounded-md object-contain transition-opacity duration-150 hover:opacity-95 sm:max-h-80"
          />
        </a>
        <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-card px-2.5 py-1 text-[11px]">
          <span className="truncate font-mono text-muted-foreground">
            {attachment.fileName ? (
              <HighlightedText text={attachment.fileName} query={searchQuery} />
            ) : (
              'Image'
            )}
            {attachment.byteSize ? ` · ${formatFileSize(attachment.byteSize)}` : ''}
          </span>
          <a
            href={href}
            download={attachment.fileName ?? 'image'}
            className="shrink-0 text-muted-foreground hover:text-foreground focus-visible:outline-none"
            title="Download image"
          >
            <Download className="size-3.5" />
            <span className="sr-only">Download</span>
          </a>
        </div>
      </div>
    );
  }

  if (attachment.kind === 'VIDEO' && !isQuarantined && href) {
    return (
      <div className="mt-1.5 overflow-hidden rounded-lg border border-border bg-card">
        <video
          src={href}
          controls
          preload="metadata"
          className="max-h-72 w-full bg-black/90"
        />
        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground">
          <span className="truncate font-mono">{attachment.fileName ?? 'Video'}</span>
          <a href={href} download={attachment.fileName ?? 'video.mp4'} title="Download video">
            <Download className="size-3.5" />
            <span className="sr-only">Download</span>
          </a>
        </div>
      </div>
    );
  }

  if (attachment.kind === 'AUDIO' && !isQuarantined && href) {
    return (
      <div className="mt-1.5 space-y-1 rounded-lg border border-border bg-card p-2">
        <audio src={href} controls preload="metadata" className="h-9 w-full max-w-xs" />
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="truncate font-mono">{attachment.fileName ?? 'Audio'}</span>
          <a href={href} download={attachment.fileName ?? 'audio.mp3'} title="Download audio">
            <Download className="size-3.5" />
            <span className="sr-only">Download</span>
          </a>
        </div>
      </div>
    );
  }

  if (attachment.kind === 'PROVIDER_SHARE') {
    return (
      <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-primary/20 bg-primary-subtle p-2.5 text-xs">
        <Instagram className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="font-medium">Instagram Shared Content</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Meta supplied share or story context. The original content may expire or require
            Instagram access.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-2.5 text-xs shadow-2xs">
      <div className="flex min-w-0 items-center gap-2">
        {isQuarantined ? (
          <ShieldAlert className="size-4 shrink-0 text-destructive" />
        ) : (
          <FileIcon className="size-4 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0">
          <p className="truncate font-medium">
            {attachment.fileName ? (
              <HighlightedText text={attachment.fileName} query={searchQuery} />
            ) : (
              'Attachment'
            )}
          </p>
          <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
            {formatFileSize(attachment.byteSize)}
            {attachment.securityStatus !== 'AVAILABLE' &&
            attachment.securityStatus !== 'REMOTE_ONLY' ? (
              <span className="ml-1 text-warning">({attachment.securityStatus.toLowerCase()})</span>
            ) : null}
          </p>
        </div>
      </div>
      {!isQuarantined && href ? (
        <a
          href={href}
          download={attachment.fileName ?? 'attachment'}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
          title="Download file"
        >
          <Download className="size-3.5" />
          <span className="sr-only">Download</span>
        </a>
      ) : null}
    </div>
  );
}

function DeliveryStatusIndicator({ delivery }: { delivery: MessageView['delivery'] }) {
  switch (delivery.state) {
    case 'READ':
      return (
        <span
          className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-primary"
          title="Read by customer"
        >
          <CheckCheck className="size-3" /> Read
        </span>
      );
    case 'DELIVERED':
      return (
        <span
          className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-muted-foreground"
          title="Delivered to customer device"
        >
          <CheckCheck className="size-3" /> Delivered
        </span>
      );
    case 'SENT':
      return (
        <span
          className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-muted-foreground"
          title="Sent to channel provider"
        >
          <Check className="size-3" /> Sent
        </span>
      );
    case 'FAILED_TRANSIENT':
    case 'FAILED_PERMANENT':
      return (
        <span
          className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-destructive"
          title={delivery.failureCode ?? 'Delivery failed'}
        >
          <AlertCircle className="size-3" />
          {delivery.failureCode === 'REPLY_WINDOW_CLOSED' ||
          delivery.failureCode === 'META_10_2018278'
            ? 'Reply window closed'
            : delivery.failureCode === 'META_10_1893063' ||
                delivery.failureCode === 'META_POLICY_BLOCK'
              ? 'Page restricted by Meta'
              : delivery.failureCode === 'META_551' ||
                  delivery.failureCode === 'META_100_2018001'
                ? 'User unavailable'
                : delivery.failureCode === 'META_100_2018109'
                  ? 'Attachment too large'
                  : delivery.failureCode === 'META_RATE_LIMITED'
                    ? 'Rate limited'
                    : delivery.failureCode === 'CONNECTION_DISCONNECTED'
                      ? 'Disconnected'
                      : delivery.failureCode === 'PERMISSION_MISSING'
                        ? 'Permission missing'
                        : 'Failed'}
        </span>
      );
    case 'UNKNOWN':
      return (
        <span
          className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-warning"
          title="Provider send confirmation pending reconciliation"
        >
          <AlertCircle className="size-3" /> Meta confirmation pending
        </span>
      );
    case 'SENDING':
    case 'QUEUED':
    default:
      return (
        <span className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-muted-foreground">
          <Loader2 className="size-3 animate-spin" /> Sending…
        </span>
      );
  }
}

export interface TranscriptMessageItemProps {
  message: MessageView;
  channelKind?: ChannelKind | undefined;
  replyTarget?: MessageView | undefined;
  canReact?: boolean | undefined;
  onReply?: ((message: MessageView) => void) | undefined;
  onReact?: ((message: MessageView, emoji: string) => void) | undefined;
  searchQuery?: string | undefined;
  isSearchMatch?: boolean | undefined;
  isTarget?: boolean | undefined;
}

export function TranscriptMessageItem({
  message,
  channelKind,
  replyTarget,
  canReact,
  onReply,
  onReact,
  searchQuery,
  isSearchMatch,
  isTarget,
}: TranscriptMessageItemProps) {
  const [reactOpen, setReactOpen] = React.useState(false);
  const outbound = message.direction === 'OUTBOUND';
  const system = message.type === 'SYSTEM_EVENT';

  if (system) {
    return (
      <div
        id={`msg-${message.id}`}
        className={cn(
          'mx-auto max-w-md rounded-xl border border-dashed border-border bg-muted/50 px-3 py-1.5 text-center text-xs text-muted-foreground transition-colors duration-200',
          isTarget && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
          isSearchMatch && 'bg-warning/20 border-warning/40',
        )}
      >
        <span>
          <HighlightedText text={message.text ?? 'System notification'} query={searchQuery} />
        </span>
        <time className="ml-2 font-mono text-[10px] tabular-nums opacity-75">
          {formatTime(message.createdAt)}
        </time>
      </div>
    );
  }

  const isProviderPage =
    message.sender.type === 'PROVIDER' || (message.sender as { role?: string }).role === 'PAGE';
  const senderName =
    message.sender.name ??
    (isProviderPage
      ? channelKind === 'INSTAGRAM'
        ? 'Instagram Account'
        : 'Facebook Page'
      : outbound
        ? 'Maevelle Staff'
        : 'Customer');
  const initials = isProviderPage
    ? channelKind === 'INSTAGRAM'
      ? 'IG'
      : 'FB'
    : senderName
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase() || (outbound ? 'M' : 'C');

  const fbMeta = message.structuredPayload?.facebook;
  const reactions = fbMeta?.reactions ? Object.entries(fbMeta.reactions) : [];
  const editHistory = fbMeta?.editHistory ?? [];
  const isStandby = fbMeta?.channel === 'STANDBY';

  return (
    <Message
      id={`msg-${message.id}`}
      align={outbound ? 'end' : 'start'}
      className={cn(
        'group/msg rounded-xl transition-colors duration-150',
        isTarget && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
        isSearchMatch && 'bg-warning/10 p-1',
      )}
    >
      <MessageAvatar
        className={cn(
          'size-7 text-xs font-semibold select-none',
          isProviderPage
            ? channelKind === 'INSTAGRAM'
              ? 'border border-primary/20 bg-primary-subtle text-primary'
              : 'border border-info/30 bg-info/10 text-info'
            : outbound
              ? 'bg-primary/15 text-primary border border-primary/20'
              : 'bg-muted text-muted-foreground border border-border',
        )}
        aria-hidden="true"
      >
        {initials}
      </MessageAvatar>

      <MessageContent className={cn('max-w-[85%] sm:max-w-[78%]')}>
        <MessageHeader className="gap-2">
          <span className="truncate font-medium text-foreground">{senderName}</span>
          {isStandby ? (
            <span className="rounded bg-warning/15 px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wide text-warning">
              Standby
            </span>
          ) : null}
          <time className="font-mono text-[10px] tabular-nums text-muted-foreground">
            {formatTime(message.createdAt)}
          </time>
        </MessageHeader>

        <div
          className={cn(
            'rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs leading-relaxed',
            outbound
              ? 'rounded-tr-xs border border-primary/30 bg-primary-subtle text-foreground'
              : 'rounded-tl-xs border border-border bg-card text-foreground',
          )}
        >
          {replyTarget || fbMeta?.replyToMid ? (
            <div className="mb-2 rounded-lg border-l-2 border-primary/50 bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground">
              <span className="block truncate font-medium text-foreground">
                {replyTarget
                  ? replyTarget.sender.name ?? (replyTarget.direction === 'OUTBOUND' ? 'Page' : 'Customer')
                  : 'Replied message'}
              </span>
              <span className="line-clamp-1">
                {replyTarget?.text ?? 'Referenced Messenger message'}
              </span>
            </div>
          ) : null}
          {message.structuredPayload?.productCard ? (
            <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-border/80 bg-card p-2 text-xs shadow-2xs">
              {message.structuredPayload.productCard.imageUrl ? (
                <img
                  src={message.structuredPayload.productCard.imageUrl}
                  alt={message.structuredPayload.productCard.title}
                  className="size-11 shrink-0 rounded-lg border border-border/60 object-cover"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-foreground">
                  {message.structuredPayload.productCard.title}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {message.structuredPayload.productCard.variantLabel ? (
                    <span>{message.structuredPayload.productCard.variantLabel}</span>
                  ) : null}
                  {message.structuredPayload.productCard.priceAmount ? (
                    <span className="font-semibold text-foreground">
                      {message.structuredPayload.productCard.currency === 'BDT'
                        ? '৳'
                        : `${message.structuredPayload.productCard.currency} `}
                      {Number(message.structuredPayload.productCard.priceAmount).toLocaleString(
                        'en-BD',
                      )}
                    </span>
                  ) : (
                    <span>Price unavailable</span>
                  )}
                  {message.structuredPayload.productCard.inStock === false ? (
                    <span className="rounded bg-destructive/10 px-1 py-0.5 text-[10px] font-medium text-destructive">
                      Out of stock
                    </span>
                  ) : message.structuredPayload.productCard.inStock === true ? (
                    <span className="rounded bg-success/10 px-1 py-0.5 text-[10px] font-medium text-success">
                      In stock
                    </span>
                  ) : null}
                </p>
              </div>
            </div>
          ) : null}
          {message.text ? (
            <p
              className={cn(
                'whitespace-pre-wrap break-words',
                message.retractedAt && 'italic text-muted-foreground',
              )}
            >
              <HighlightedText text={message.text} query={searchQuery} />
            </p>
          ) : null}

          {message.attachments.map((attachment) => (
            <AttachmentPreview
              key={attachment.id}
              attachment={attachment}
              searchQuery={searchQuery}
            />
          ))}
        </div>

        {reactions.length ? (
          <div className="mt-1 flex flex-wrap gap-1" aria-label="Message reactions">
            {reactions.map(([actorId, item]) => {
              const glyph = item.emoji || item.reaction || '👍';
              return (
                <span
                  key={actorId}
                  className="inline-flex items-center rounded-full border border-border bg-card px-1.5 py-0.5 text-xs shadow-2xs"
                  title={`Reacted ${formatTime(item.updatedAt)}`}
                >
                  {glyph}
                </span>
              );
            })}
          </div>
        ) : null}

        <MessageFooter className="flex-wrap gap-2">
          {message.editedAt ? (
            editHistory.length ? (
              <Popover>
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      className="font-mono text-[10px] text-muted-foreground underline-offset-2 hover:underline"
                    />
                  }
                >
                  Edited ({editHistory.length})
                </PopoverTrigger>
                <PopoverContent className="w-64 space-y-2 p-3 text-xs" align={outbound ? 'end' : 'start'}>
                  <p className="font-semibold text-foreground">Edit history</p>
                  <div className="space-y-1.5">
                    {editHistory.map((entry, idx) => (
                      <div key={`${entry.editNumber}-${idx}`} className="rounded border border-border bg-muted/30 p-2">
                        <p className="break-words text-foreground">{entry.text ?? '(empty)'}</p>
                        <p className="mt-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                          Rev {entry.editNumber} · {formatTime(entry.editedAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            ) : (
              <span
                className="font-mono text-[10px] text-muted-foreground"
                title={`Edited ${formatTime(message.editedAt)}`}
              >
                Edited
              </span>
            )
          ) : null}
          {!message.retractedAt && (onReply || (canReact && onReact)) ? (
            <div className="flex items-center gap-1">
              {onReply ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="h-6 gap-1 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                  onClick={() => onReply(message)}
                  aria-label="Reply to message"
                >
                  <CornerUpLeft className="size-3" />
                  <span>Reply</span>
                </Button>
              ) : null}
              {canReact && onReact ? (
                <Popover open={reactOpen} onOpenChange={setReactOpen}>
                  <PopoverTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="xs"
                        className="h-6 gap-1 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                        aria-label="React to message"
                      />
                    }
                  >
                    <SmilePlus className="size-3" />
                    <span>React</span>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-1.5" align={outbound ? 'end' : 'start'}>
                    <div className="flex items-center gap-1">
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            onReact(message, emoji);
                            setReactOpen(false);
                          }}
                          className="grid size-8 place-items-center rounded-md text-base transition-colors duration-150 hover:bg-muted"
                          aria-label={`React with ${emoji}`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              ) : null}
            </div>
          ) : null}
          {outbound ? <DeliveryStatusIndicator delivery={message.delivery} /> : null}
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}

export interface TranscriptPendingItemProps {
  pending: PendingMessage;
  onRetry: (key: string) => void;
  onDismiss: (key: string) => void;
}

export function TranscriptPendingItem({ pending, onRetry, onDismiss }: TranscriptPendingItemProps) {
  const isFailed = pending.state === 'REJECTED' || pending.state === 'UNCERTAIN';

  return (
    <Message
      id={`pending-${pending.key}`}
      align="end"
      className="group/pending opacity-85 transition-opacity duration-150"
    >
      <MessageAvatar
        className="size-7 border border-primary/20 bg-primary/10 text-xs font-semibold text-primary select-none"
        aria-hidden="true"
      >
        M
      </MessageAvatar>

      <MessageContent className="max-w-[85%] sm:max-w-[78%]">
        <MessageHeader className="gap-2 justify-end">
          <span className="truncate font-medium text-foreground">You</span>
          <time className="font-mono text-[10px] tabular-nums text-muted-foreground">
            {formatTime(pending.createdAt)}
          </time>
        </MessageHeader>

        <div className="rounded-2xl rounded-tr-xs border border-primary/25 bg-primary-subtle px-3.5 py-2.5 text-sm text-foreground shadow-2xs leading-relaxed">
          {pending.text ? <p className="whitespace-pre-wrap break-words">{pending.text}</p> : null}
          {pending.attachmentIds.length ? (
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <ImageIcon className="size-3.5" />
              <span>
                {pending.attachmentIds.length} image
                {pending.attachmentIds.length > 1 ? 's' : ''} attached
              </span>
            </div>
          ) : null}
        </div>

        <MessageFooter className="gap-2 justify-end">
          {pending.state === 'SENDING' ? (
            <span className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Sending…
            </span>
          ) : isFailed ? (
            <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums text-destructive">
              <span className="flex items-center gap-1">
                <AlertCircle className="size-3" />
                {pending.error ?? 'Send failed'}
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="h-5 px-1.5 text-[10px] text-foreground hover:bg-muted"
                onClick={() => onRetry(pending.key)}
              >
                <RefreshCw className="mr-1 size-2.5" /> Retry
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-5 text-muted-foreground hover:text-foreground"
                onClick={() => onDismiss(pending.key)}
                aria-label="Dismiss failed message"
              >
                <X className="size-3" />
              </Button>
            </div>
          ) : null}
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}
