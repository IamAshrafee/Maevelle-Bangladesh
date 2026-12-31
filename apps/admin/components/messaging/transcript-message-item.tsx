'use client';

import {
  AlertCircle,
  Check,
  CheckCheck,
  Copy,
  CornerUpLeft,
  Download,
  ExternalLink,
  FileIcon,
  FileText,
  Film,
  ImageIcon,
  Instagram,
  Loader2,
  Music,
  RefreshCw,
  ShieldAlert,
  SmilePlus,
  X,
} from 'lucide-react';
import * as React from 'react';

import type { AttachmentView, ChannelKind, MessageView } from '@maevelle/contracts/messaging';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from '@/components/ui/message';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { formatFileSize, formatTime } from './format';
import {
  FormattedMessageText,
  HighlightedText,
  isEmojiOnlyMessage,
} from './message-text-utils';
import type { PendingMessage } from './types';

export { HighlightedText };

const QUICK_REACTIONS = ['❤️', '👍', '😊', '😮', '😢', '🙏'] as const;
const SWIPE_THRESHOLD_PX = 44;
const SWIPE_MAX_PX = 64;

function attachmentExtension(fileName: string | null, mimeType: string | null): string {
  const fromName = fileName?.split('.').pop()?.toUpperCase();
  if (fromName && fromName.length <= 5 && /^[A-Z0-9]+$/.test(fromName)) return fromName;
  const fromMime = mimeType?.split('/').pop()?.toUpperCase();
  if (fromMime && fromMime.length <= 5) return fromMime.replace('MPEG', 'MP3');
  return 'FILE';
}

function AttachmentPreview({
  attachment,
  searchQuery,
  onPreviewImage,
}: {
  attachment: AttachmentView;
  searchQuery?: string | undefined;
  onPreviewImage?: ((attachment: AttachmentView) => void) | undefined;
}) {
  const isImage =
    attachment.kind === 'IMAGE' ||
    attachment.mimeType?.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|svg)$/i.test(attachment.fileName ?? '');

  const isPdf =
    attachment.mimeType === 'application/pdf' || /\.pdf$/i.test(attachment.fileName ?? '');

  const href = attachment.downloadPath;

  const isQuarantined =
    attachment.securityStatus === 'QUARANTINED' ||
    attachment.securityStatus === 'REJECTED' ||
    attachment.securityStatus === 'PURGED';

  if (isImage && !isQuarantined && href) {
    return (
      <div className="group/attachment relative mt-1.5 overflow-hidden rounded-[12px] border border-border/80 bg-muted/40">
        <button
          type="button"
          onClick={() => onPreviewImage?.(attachment)}
          className="block w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          title={attachment.fileName ?? 'Preview image'}
          aria-label={`Preview ${attachment.fileName ?? 'image'}`}
        >
          <img
            src={href}
            alt={attachment.fileName ?? 'Customer attachment'}
            loading="lazy"
            className="max-h-64 w-full max-w-full bg-muted/20 object-contain transition-transform duration-200 group-hover/attachment:scale-[1.015] sm:max-h-72"
          />
        </button>
        <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-card/95 px-2.5 py-1 text-[10px]">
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
            className="shrink-0 text-muted-foreground transition-colors duration-150 hover:text-foreground"
            title="Download image"
            onClick={(event) => event.stopPropagation()}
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
      <div className="mt-1.5 overflow-hidden rounded-[12px] border border-border/80 bg-card">
        <video
          src={href}
          controls
          preload="metadata"
          className="max-h-64 w-full bg-black/90"
        />
        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-2.5 py-1 text-[10px] text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5 font-mono">
            <Film className="size-3 shrink-0 text-info" />
            <span className="truncate">{attachment.fileName ?? 'Video'}</span>
          </span>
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
      <div className="mt-1.5 space-y-1.5 rounded-[12px] border border-border/80 bg-card p-2.5">
        <div className="flex items-center gap-2 text-[11px] font-medium text-foreground">
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary-subtle text-primary">
            <Music className="size-3.5" />
          </span>
          <span className="truncate font-mono text-[10px] text-muted-foreground">
            {attachment.fileName ?? 'Voice / Audio message'}
          </span>
          <a
            href={href}
            download={attachment.fileName ?? 'audio.mp3'}
            className="ml-auto shrink-0 text-muted-foreground hover:text-foreground"
            title="Download audio"
          >
            <Download className="size-3.5" />
            <span className="sr-only">Download</span>
          </a>
        </div>
        <audio src={href} controls preload="metadata" className="h-8 w-full max-w-xs" />
      </div>
    );
  }

  if (attachment.kind === 'PROVIDER_SHARE') {
    return (
      <div className="mt-1.5 flex items-start gap-2.5 rounded-[12px] border border-primary/20 bg-primary-subtle/70 p-2.5 text-xs">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
          <Instagram className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-medium text-foreground">Shared Story / Post</p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            Meta supplied share context. The original preview may expire on Instagram.
          </p>
        </div>
      </div>
    );
  }

  const ext = attachmentExtension(attachment.fileName, attachment.mimeType);

  return (
    <div className="mt-1.5 flex items-center justify-between gap-2.5 rounded-[12px] border border-border/80 bg-card p-2.5 text-xs shadow-2xs">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={cn(
            'grid size-9 shrink-0 place-items-center rounded-lg',
            isQuarantined
              ? 'bg-destructive/10 text-destructive'
              : isPdf
                ? 'bg-destructive/10 text-destructive'
                : 'bg-muted text-muted-foreground',
          )}
        >
          {isQuarantined ? (
            <ShieldAlert className="size-4" />
          ) : isPdf ? (
            <FileText className="size-4" />
          ) : (
            <FileIcon className="size-4" />
          )}
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">
            {attachment.fileName ? (
              <HighlightedText text={attachment.fileName} query={searchQuery} />
            ) : (
              'Attachment'
            )}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-muted-foreground">
            <span className="rounded bg-muted px-1 py-px text-[9px] font-semibold uppercase tracking-wide">
              {ext}
            </span>
            {attachment.byteSize ? <span>{formatFileSize(attachment.byteSize)}</span> : null}
            {attachment.securityStatus !== 'AVAILABLE' &&
            attachment.securityStatus !== 'REMOTE_ONLY' ? (
              <span className="text-warning">{attachment.securityStatus.toLowerCase()}</span>
            ) : null}
          </p>
        </div>
      </div>
      {!isQuarantined && href ? (
        <a
          href={href}
          download={attachment.fileName ?? 'attachment'}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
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

function ReactionPickerButton({
  outbound,
  onSelect,
}: {
  outbound: boolean;
  onSelect: (emoji: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="React to message"
            title="React"
          />
        }
      >
        <SmilePlus className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent className="w-auto p-1.5" align={outbound ? 'end' : 'start'}>
        <div className="flex items-center gap-0.5">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onSelect(emoji);
                setOpen(false);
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
  );
}

export interface TranscriptMessageItemProps {
  message: MessageView;
  channelKind?: ChannelKind | undefined;
  replyTarget?: MessageView | undefined;
  groupedWithPrev?: boolean | undefined;
  groupedWithNext?: boolean | undefined;
  canReact?: boolean | undefined;
  onReply?: ((message: MessageView) => void) | undefined;
  onReact?: ((message: MessageView, emoji: string) => void) | undefined;
  onJumpToMessage?: ((messageId: string) => void) | undefined;
  searchQuery?: string | undefined;
  isSearchMatch?: boolean | undefined;
  isTarget?: boolean | undefined;
}

export function TranscriptMessageItem({
  message,
  channelKind,
  replyTarget,
  groupedWithPrev = false,
  groupedWithNext = false,
  canReact,
  onReply,
  onReact,
  onJumpToMessage,
  searchQuery,
  isSearchMatch,
  isTarget,
}: TranscriptMessageItemProps) {
  const [copied, setCopied] = React.useState(false);
  const [tapMenuOpen, setTapMenuOpen] = React.useState(false);
  const [lightboxImage, setLightboxImage] = React.useState<AttachmentView | null>(null);
  const [swipeOffset, setSwipeOffset] = React.useState(0);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const swipeStartRef = React.useRef<{ x: number; y: number; active: boolean; fired: boolean } | null>(
    null,
  );

  React.useEffect(() => {
    if (!tapMenuOpen) return;
    const close = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setTapMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [tapMenuOpen]);

  async function handleCopy() {
    if (!message.text || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(message.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      toast.add({ title: 'Could not copy message', type: 'error' });
    }
  }

  function handleTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    if (!onReply || message.retractedAt || message.type === 'SYSTEM_EVENT') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, video, audio, input')) return;
    const touch = event.touches[0];
    if (!touch) return;
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY, active: false, fired: false };
  }

  function handleTouchMove(event: React.TouchEvent<HTMLDivElement>) {
    const state = swipeStartRef.current;
    const touch = event.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.x;
    const dy = touch.clientY - state.y;
    const dir = outbound ? -1 : 1;
    const forward = dx * dir;
    if (!state.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        swipeStartRef.current = null;
        return;
      }
      if (forward > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        state.active = true;
      } else {
        return;
      }
    }
    const clamped = Math.max(0, Math.min(SWIPE_MAX_PX, forward));
    if (!state.fired && clamped >= SWIPE_THRESHOLD_PX) {
      state.fired = true;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.(12);
      }
    }
    setSwipeOffset(clamped * dir);
  }

  function handleTouchEnd() {
    const state = swipeStartRef.current;
    swipeStartRef.current = null;
    if (state?.fired && onReply) {
      onReply(message);
    }
    setSwipeOffset(0);
  }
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

  const isEmojiOnly =
    !message.retractedAt &&
    !message.structuredPayload?.productCard &&
    !message.attachments.length &&
    !replyTarget &&
    !fbMeta?.replyToMid &&
    isEmojiOnlyMessage(message.text);
  const showHeader = !groupedWithPrev || isStandby;
  const showAvatar = !groupedWithNext;
  const isFailure =
    outbound &&
    (message.delivery.state === 'FAILED_TRANSIENT' ||
      message.delivery.state === 'FAILED_PERMANENT' ||
      message.delivery.state === 'UNKNOWN');
  const showDelivery = outbound && (!groupedWithNext || isFailure);
  const showGroupTime = !groupedWithNext && !showHeader;
  const hasFooterMeta = Boolean(message.editedAt) || showDelivery || showGroupTime;
  const hasQuickActions = Boolean(
    !message.retractedAt && (onReply || (canReact && onReact) || message.text),
  );
  const swipeRatio = Math.min(1, Math.abs(swipeOffset) / SWIPE_THRESHOLD_PX);

  // Authentic squircle 3-corner / chat tail bubble geometry.
  const bubbleRadiusClass = outbound
    ? cn(
        'rounded-[18px]',
        groupedWithPrev && groupedWithNext
          ? 'rounded-r-[6px]'
          : groupedWithPrev
            ? 'rounded-tr-[6px] rounded-br-[5px]'
            : groupedWithNext
              ? 'rounded-br-[6px]'
              : 'rounded-br-[5px]',
      )
    : cn(
        'rounded-[18px]',
        groupedWithPrev && groupedWithNext
          ? 'rounded-l-[6px]'
          : groupedWithPrev
            ? 'rounded-tl-[6px] rounded-bl-[5px]'
            : groupedWithNext
              ? 'rounded-bl-[6px]'
              : 'rounded-bl-[5px]',
      );

  const actionButtons = hasQuickActions ? (
    <>
      {onReply ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-6 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => onReply(message)}
          aria-label="Reply to message"
          title="Reply"
        >
          <CornerUpLeft className="size-3.5" />
        </Button>
      ) : null}
      {message.text ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-6 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => void handleCopy()}
          aria-label={copied ? 'Copied' : 'Copy message text'}
          title={copied ? 'Copied' : 'Copy'}
        >
          {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
        </Button>
      ) : null}
      {canReact && onReact ? (
        <ReactionPickerButton outbound={outbound} onSelect={(emoji) => onReact(message, emoji)} />
      ) : null}
    </>
  ) : null;

  return (
    <>
      <div
        ref={containerRef}
        className={cn(
          'relative min-w-0 max-w-full touch-pan-y',
          Math.abs(swipeOffset) > 0 && 'z-30',
        )}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {/* Mobile swipe-to-reply visual indicator — sized cleanly inside single-line bubble height */}
        {Math.abs(swipeOffset) > 4 ? (
          <div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-y-0 z-10 my-auto flex size-6 items-center justify-center rounded-full border shadow-sm transition-colors duration-150 sm:hidden',
              outbound ? 'right-0.5' : 'left-0.5',
              swipeRatio >= 1
                ? 'border-primary/40 bg-primary-subtle text-primary'
                : 'border-border bg-card text-muted-foreground',
            )}
            style={{
              opacity: swipeRatio,
              transform: `scale(${0.75 + swipeRatio * 0.25})`,
            }}
          >
            <CornerUpLeft className="size-3.5" />
          </div>
        ) : null}

        <div
          style={swipeOffset ? { transform: `translateX(${swipeOffset}px)` } : undefined}
          className={cn('relative z-20', swipeOffset === 0 && 'transition-transform duration-150 ease-out')}
        >
          <Message
            id={`msg-${message.id}`}
            align={outbound ? 'end' : 'start'}
            className={cn(
              'group/msg max-w-full rounded-xl transition-colors duration-150',
              isTarget && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
              isSearchMatch && 'bg-warning/10 p-1',
            )}
          >
            {showAvatar ? (
              <MessageAvatar
                className={cn(
                  'size-6 min-w-6 translate-y-0 select-none text-[10px] font-semibold group-has-data-[slot=message-footer]/message:translate-y-0',
                  hasFooterMeta && 'mb-4',
                  isProviderPage
                    ? channelKind === 'INSTAGRAM'
                      ? 'border border-primary/20 bg-primary-subtle text-primary'
                      : 'border border-info/30 bg-info/10 text-info'
                    : outbound
                      ? 'border border-primary/20 bg-primary/15 text-primary'
                      : 'border border-border bg-muted text-muted-foreground',
                )}
                aria-hidden="true"
              >
                {initials}
              </MessageAvatar>
            ) : (
              <div className="w-6 shrink-0" aria-hidden="true" />
            )}

            <MessageContent className="min-w-0 max-w-[calc(100%-2rem)] gap-0.5 sm:max-w-[78%]">
              {showHeader ? (
                <MessageHeader
                  className={cn('gap-1.5 px-1 pb-1 text-[11px]', outbound ? 'justify-end' : 'justify-start')}
                >
                  <span className="truncate font-medium text-foreground">{senderName}</span>
                  {isStandby ? (
                    <span className="shrink-0 rounded bg-warning/15 px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wide text-warning">
                      Standby
                    </span>
                  ) : null}
                  <time className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground/80">
                    {formatTime(message.createdAt)}
                  </time>
                </MessageHeader>
              ) : null}

              {/* Bubble + desktop hover pill */}
              <div
                className={cn(
                  'relative flex min-w-0 max-w-full items-center gap-1.5',
                  outbound ? 'flex-row-reverse' : 'flex-row',
                )}
              >
                <div
                  onClick={(event) => {
                    if (!hasQuickActions) return;
                    if (typeof window !== 'undefined' && window.innerWidth >= 640) return;
                    const target = event.target as HTMLElement | null;
                    if (target?.closest('a, button, video, audio')) return;
                    setTapMenuOpen((current) => !current);
                  }}
                  className={cn(
                    'min-w-0 max-w-full overflow-hidden text-[15px] leading-[1.55] sm:text-[14px] sm:leading-[1.5]',
                    isEmojiOnly
                      ? 'px-0.5 py-1 text-4xl leading-none select-text'
                      : cn(
                          'px-3.5 py-2.5 shadow-2xs',
                          bubbleRadiusClass,
                          outbound
                            ? 'border border-primary/30 bg-primary-subtle text-foreground'
                            : 'border border-border bg-card text-foreground',
                        ),
                    tapMenuOpen && 'ring-1 ring-primary/40 sm:ring-0',
                  )}
                >
                  {replyTarget || fbMeta?.replyToMid ? (
                    replyTarget && onJumpToMessage ? (
                      <button
                        type="button"
                        onClick={() => onJumpToMessage(replyTarget.id)}
                        className="mb-2 block w-full min-w-0 overflow-hidden rounded-[10px] border-l-2 border-primary/50 bg-muted/50 px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="block truncate font-medium text-foreground">
                          {replyTarget.sender.name ??
                            (replyTarget.direction === 'OUTBOUND' ? 'Page' : 'Customer')}
                        </span>
                        <span className="line-clamp-1">
                          {replyTarget.text ?? 'Referenced attachment'}
                        </span>
                      </button>
                    ) : (
                      <div className="mb-2 min-w-0 overflow-hidden rounded-[10px] border-l-2 border-primary/50 bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground">
                        <span className="block truncate font-medium text-foreground">
                          {replyTarget
                            ? replyTarget.sender.name ??
                              (replyTarget.direction === 'OUTBOUND' ? 'Page' : 'Customer')
                            : 'Replied message'}
                        </span>
                        <span className="line-clamp-1">
                          {replyTarget?.text ?? 'Referenced Messenger message'}
                        </span>
                      </div>
                    )
                  ) : null}
                  {message.structuredPayload?.productCard ? (
                    <div className="mb-2 flex min-w-0 max-w-full items-center gap-3 overflow-hidden rounded-[14px] border border-border/80 bg-card p-2.5 text-xs shadow-2xs transition-colors duration-150 hover:border-primary/40">
                      {message.structuredPayload.productCard.imageUrl ? (
                        <img
                          src={message.structuredPayload.productCard.imageUrl}
                          alt={message.structuredPayload.productCard.title}
                          className="size-13 shrink-0 rounded-[10px] border border-border/60 object-cover"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="line-clamp-2 font-semibold leading-snug text-foreground">
                          {message.structuredPayload.productCard.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {message.structuredPayload.productCard.variantLabel ? (
                            <span className="rounded bg-muted px-1 py-px text-[10px]">
                              {message.structuredPayload.productCard.variantLabel}
                            </span>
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
                            <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                              <span className="size-1.5 rounded-full bg-destructive" />
                              Out of stock
                            </span>
                          ) : message.structuredPayload.productCard.inStock === true ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">
                              <span className="size-1.5 rounded-full bg-success" />
                              In stock
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {message.structuredPayload.productCard.slug ? (
                        <a
                          href={`/products/${encodeURIComponent(message.structuredPayload.productCard.slug)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 rounded-lg border border-border p-1.5 text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
                          aria-label="Open product"
                          title="Open product"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                  {message.text ? (
                    <p
                      className={cn(
                        'whitespace-pre-wrap break-words',
                        message.retractedAt && 'italic text-muted-foreground',
                      )}
                    >
                      {isEmojiOnly ? (
                        message.text
                      ) : (
                        <FormattedMessageText text={message.text} query={searchQuery} />
                      )}
                    </p>
                  ) : null}

                  {message.attachments.map((attachment) => (
                    <AttachmentPreview
                      key={attachment.id}
                      attachment={attachment}
                      searchQuery={searchQuery}
                      onPreviewImage={setLightboxImage}
                    />
                  ))}
                </div>

                {/* Desktop hover/focus-within floating inline action pill */}
                {hasQuickActions ? (
                  <div className="pointer-events-none hidden shrink-0 items-center gap-0.5 rounded-full border border-border bg-card/95 p-0.5 opacity-0 shadow-sm backdrop-blur-md transition-opacity duration-150 group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 group-focus-within/msg:pointer-events-auto group-focus-within/msg:opacity-100 sm:flex">
                    {actionButtons}
                  </div>
                ) : null}
              </div>

              {/* Mobile tap-to-reveal action pill (inline only while tapped, never clipped by paint containment) */}
              {tapMenuOpen && hasQuickActions ? (
                <div
                  className={cn(
                    'mt-1 flex w-fit items-center gap-0.5 rounded-full border border-border bg-popover p-0.5 shadow-sm sm:hidden',
                    outbound ? 'self-end' : 'self-start',
                  )}
                  role="toolbar"
                  aria-label="Message actions"
                >
                  {actionButtons}
                </div>
              ) : null}

              {reactions.length ? (
                <div className={cn('mt-0.5 flex flex-wrap gap-1', outbound && 'justify-end')} aria-label="Message reactions">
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

              {hasFooterMeta ? (
                <MessageFooter
                  className={cn(
                    'flex-wrap items-center gap-1.5 px-1 pt-1 leading-none',
                    outbound ? 'justify-end' : 'justify-start',
                  )}
                >
                  {showGroupTime ? (
                    <time className="font-mono text-[10px] tabular-nums text-muted-foreground/75">
                      {formatTime(message.createdAt)}
                    </time>
                  ) : null}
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
                  {showDelivery ? <DeliveryStatusIndicator delivery={message.delivery} /> : null}
                </MessageFooter>
              ) : null}
            </MessageContent>
          </Message>
        </div>
      </div>

      {/* Image lightbox dialog */}
      <Dialog
        open={Boolean(lightboxImage)}
        onOpenChange={(open) => {
          if (!open) setLightboxImage(null);
        }}
      >
        <DialogContent className="max-h-[92dvh] max-w-4xl overflow-hidden p-2 sm:p-3">
          <DialogHeader className="px-2 pb-1">
            <DialogTitle className="truncate text-sm font-medium">
              {lightboxImage?.fileName ?? 'Image attachment'}
            </DialogTitle>
            <DialogDescription className="font-mono text-[11px] tabular-nums">
              {lightboxImage?.byteSize ? formatFileSize(lightboxImage.byteSize) : 'Full preview'}
            </DialogDescription>
          </DialogHeader>
          {lightboxImage?.downloadPath ? (
            <div className="flex max-h-[74dvh] flex-col items-center gap-2 overflow-auto rounded-lg bg-muted/30 p-2">
              <img
                src={lightboxImage.downloadPath}
                alt={lightboxImage.fileName ?? 'Image attachment'}
                className="max-h-[68dvh] w-auto rounded-md object-contain"
              />
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  render={<a href={lightboxImage.downloadPath} download={lightboxImage.fileName ?? 'image'} />}
                >
                  <Download className="size-3.5" /> Download
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  render={<a href={lightboxImage.downloadPath} target="_blank" rel="noopener noreferrer" />}
                >
                  <ExternalLink className="size-3.5" /> Open original
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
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
