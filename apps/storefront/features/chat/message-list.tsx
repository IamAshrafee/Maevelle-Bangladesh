'use client';

import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { m } from 'motion/react';

import { MAEVELLE_EASE } from '../../components/motion/storefront-motion';
import { Button } from '../../components/ui/button';
import { cx } from '../../components/ui/classnames';
import { CheckIcon, ChevronDownIcon } from '../../components/ui/icons';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
} from '../../components/ui/message-scroller';

import { ImageLightbox } from './image-lightbox';
import { findFirstUnreadStaffIndex } from './model';
import { PrivateChatImage } from './private-image';
import type { ChatMessageItem, PendingMessage } from './types';

const URL_REGEX = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;
const BANGLA_REGEX = /[\u0980-\u09FF]/;

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat('en-BD', { hour: 'numeric', minute: '2-digit' }).format(
    new Date(value),
  );
}

export function formatDay(value: string): string {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return new Intl.DateTimeFormat('en-BD', { day: 'numeric', month: 'short' }).format(date);
}

export function deliveryLabel(item: ChatMessageItem): string | null {
  if (item.pending) {
    if (item.pending.state === 'sending') return 'Sending…';
    if (item.pending.state === 'uncertain') return 'Not confirmed';
    return 'Not sent';
  }
  const state = item.canonical?.delivery.state;
  if (state === 'READ') return 'Seen';
  if (state === 'FAILED_PERMANENT' || state === 'FAILED_TRANSIENT') return 'Delivery failed';
  return item.canonical?.direction === 'INBOUND' ? 'Sent' : null;
}

export function renderFormattedMessage(text: string) {
  const hasBangla = BANGLA_REGEX.test(text);
  const parts = text.split(URL_REGEX);

  return (
    <p
      className={cx(
        'whitespace-pre-wrap break-words font-normal',
        hasBangla ? 'font-bangla leading-[1.68]' : 'font-sans leading-[1.52]',
      )}
      lang={hasBangla ? 'bn' : undefined}
    >
      {parts.map((part, index) => {
        if (/^https?:\/\//i.test(part)) {
          return (
            <a
              className="break-all font-medium underline underline-offset-2 hover:opacity-85"
              href={part}
              key={index}
              rel="noopener noreferrer"
              target="_blank"
            >
              {part}
            </a>
          );
        }
        return part;
      })}
    </p>
  );
}

export function MessageBubble({
  animateEnter = false,
  isGrouped,
  item,
  onOpenImage,
  onRemove,
  onRetry,
}: {
  readonly animateEnter?: boolean;
  readonly isGrouped: boolean;
  readonly item: ChatMessageItem;
  readonly onOpenImage: (props: {
    imageSrc: string;
    altText: string;
    fileName?: string | null;
    downloadPath?: string | null;
  }) => void;
  readonly onRemove: (id: string) => void;
  readonly onRetry: (message: PendingMessage) => void;
}) {
  const message = item.canonical;
  const pending = item.pending;
  const fromCustomer = pending !== null || message?.direction === 'INBOUND';
  const createdAt = pending?.createdAt ?? message?.createdAt ?? new Date().toISOString();
  const text = pending?.text ?? message?.text;
  const savedFiles = pending?.files;
  const [filePreviews, setFilePreviews] = useState<readonly string[]>([]);
  useEffect(() => {
    if (!savedFiles?.length) return;
    const urls = savedFiles.map(({ file }) => URL.createObjectURL(file));
    setFilePreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [savedFiles]);
  const previewUrls = savedFiles?.length ? filePreviews : (pending?.previewUrls ?? []);
  const attachments = message?.attachments ?? [];
  const productCard = pending?.productCard ?? message?.structuredPayload?.productCard ?? null;
  const status = deliveryLabel(item);

  const bubbleContent = (
    <>
      {!fromCustomer && message?.sender.name && !isGrouped ? (
        <span className="px-1 font-sans text-caption font-semibold leading-none tracking-normal text-on-surface-variant">
          {message.sender.name}
        </span>
      ) : null}
      <div
        className={cx(
          'max-w-full overflow-hidden rounded-2xl px-3.5 py-2.5 text-body-md',
          fromCustomer
            ? cx(
                'bg-primary text-on-primary',
                isGrouped ? 'rounded-r-md' : 'rounded-br-sm',
              )
            : cx(
                'border border-border-subtle bg-surface-container-lowest text-on-surface shadow-xs',
                isGrouped ? 'rounded-l-md' : 'rounded-bl-sm',
              ),
          pending?.state !== 'sending' && pending ? 'ring-1 ring-warning' : '',
        )}
      >
        {productCard ? (
          <a
            className={cx(
              'mb-2 flex items-center gap-2.5 rounded-xl border p-2 text-left transition-colors duration-150',
              fromCustomer
                ? 'border-white/25 bg-white/10 text-on-primary hover:bg-white/15'
                : 'border-border-subtle bg-surface-container-low text-on-surface hover:bg-surface-container',
            )}
            href={`/products/${encodeURIComponent(productCard.slug)}`}
            rel="noopener noreferrer"
            target="_blank"
          >
            {productCard.imageUrl ? (
              <img
                alt={productCard.title}
                className="size-12 shrink-0 rounded-lg object-cover"
                src={productCard.imageUrl}
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="truncate text-body-sm font-semibold leading-snug">
                {productCard.title}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-caption opacity-85">
                {productCard.variantLabel ? <span>{productCard.variantLabel}</span> : null}
                {productCard.priceAmount ? (
                  <span className="font-semibold tabular-nums">
                    {productCard.currency === 'BDT' ? '৳' : `${productCard.currency} `}
                    {Number(productCard.priceAmount).toLocaleString('en-BD')}
                  </span>
                ) : null}
                {productCard.inStock === false ? (
                  <span className="rounded bg-danger-subtle px-1 py-0.5 text-label-sm font-medium text-danger-foreground">
                    Out of stock
                  </span>
                ) : productCard.inStock === true ? (
                  <span className="rounded bg-success-subtle px-1 py-0.5 text-label-sm font-medium text-success-foreground">
                    In stock
                  </span>
                ) : null}
              </div>
            </div>
          </a>
        ) : null}
        {previewUrls.length ? (
          <div className={cx('mb-2 grid gap-1.5', previewUrls.length > 1 && 'grid-cols-2')}>
            {previewUrls.map((url, index) => (
              <button
                className="group relative aspect-square min-w-24 overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                key={url}
                onClick={() =>
                  onOpenImage({
                    imageSrc: url,
                    altText: `Preview image ${index + 1}`,
                  })
                }
                type="button"
              >
                <img
                  alt={`Selected image ${index + 1}`}
                  className="size-full object-cover transition-transform duration-150 group-hover:scale-105"
                  src={url}
                />
              </button>
            ))}
          </div>
        ) : null}
        {attachments.length ? (
          <div className={cx('mb-2 grid gap-1.5', attachments.length > 1 && 'grid-cols-2')}>
            {attachments.map((attachment, index) =>
              attachment.downloadPath ? (
                <button
                  className="group relative aspect-square min-w-24 overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  key={attachment.id}
                  onClick={() =>
                    onOpenImage({
                      imageSrc: attachment.downloadPath!,
                      altText: attachment.fileName ?? `Chat image ${index + 1}`,
                      fileName: attachment.fileName,
                      downloadPath: attachment.downloadPath,
                    })
                  }
                  type="button"
                >
                  <PrivateChatImage
                    alt={attachment.fileName ?? `Chat image ${index + 1}`}
                    className="size-full transition-transform duration-150 group-hover:scale-105"
                    path={attachment.downloadPath}
                  />
                </button>
              ) : (
                <div
                  className="grid aspect-square min-w-24 place-items-center rounded-xl bg-surface-container text-body-sm text-on-surface-variant"
                  key={attachment.id}
                >
                  Processing image…
                </div>
              ),
            )}
          </div>
        ) : null}
        {text ? renderFormattedMessage(text) : null}
      </div>
      <div className="flex items-center gap-1 px-1 font-sans text-label-sm font-normal leading-none tracking-normal text-on-surface-variant/80 tabular-nums">
        <time dateTime={createdAt}>{formatTime(createdAt)}</time>
        {status === 'Seen' ? (
          <span
            aria-label="Seen"
            className="ml-0.5 inline-flex items-center text-primary"
            title="Seen"
          >
            <CheckIcon size={12} />
            <CheckIcon className="-ml-1.5" size={12} />
          </span>
        ) : status === 'Sent' ? (
          <span
            aria-label="Sent"
            className="ml-0.5 inline-flex items-center text-on-surface-variant/75"
            title="Sent"
          >
            <CheckIcon size={12} />
          </span>
        ) : status ? (
          <span>· {status}</span>
        ) : null}
      </div>
      {pending && pending.state !== 'sending' ? (
        <div className="flex items-center gap-1.5 pt-0.5">
          <button
            className="flex min-h-9 select-none items-center rounded-lg px-2.5 text-label-md font-semibold text-primary press-cta hover:bg-primary-subtle"
            onClick={() => onRetry(pending)}
            type="button"
          >
            Retry
          </button>
          <button
            className="flex min-h-9 select-none items-center rounded-lg px-2.5 text-label-md text-on-surface-variant press-cta hover:bg-surface-container"
            onClick={() => onRemove(pending.clientMessageId)}
            type="button"
          >
            Remove
          </button>
        </div>
      ) : null}
    </>
  );

  const articleClass = cx(
    'flex flex-col gap-1',
    fromCustomer ? 'items-end pl-12' : 'items-start pr-12',
    isGrouped ? 'mt-1' : 'mt-3.5',
  );

  if (!animateEnter) {
    return <article className={articleClass}>{bubbleContent}</article>;
  }

  return (
    <m.article
      animate={{ opacity: 1, y: 0 }}
      className={articleClass}
      initial={{ opacity: 0, y: 6 }}
      transition={{ duration: 0.14, ease: MAEVELLE_EASE }}
    >
      {bubbleContent}
    </m.article>
  );
}

export interface MessageListProps {
  readonly conversationId?: string | undefined;
  readonly lastReadSequence?: string | null | undefined;
  readonly hasMore: boolean;
  readonly items: readonly ChatMessageItem[];
  readonly loadingOlder: boolean;
  readonly onLoadOlder: () => void;
  readonly onMarkAsRead?: ((sequence: string) => Promise<boolean>) | undefined;
  readonly onRemove: (id: string) => void;
  readonly onRetry: (message: PendingMessage) => void;
  readonly open?: boolean | undefined;
}

function MessageListInner({
  hasMore,
  items,
  lastReadSequence,
  loadingOlder,
  onLoadOlder,
  onMarkAsRead,
  onRemove,
  onRetry,
  open = true,
}: MessageListProps) {
  const scroller = useMessageScroller();
  const scrollable = useMessageScrollerScrollable();
  const { visibleMessageIds } = useMessageScrollerVisibility();

  const [offscreenUnreadCount, setOffscreenUnreadCount] = useState(0);
  const [lightbox, setLightbox] = useState<{
    isOpen: boolean;
    imageSrc: string;
    altText: string;
    fileName?: string | null;
    downloadPath?: string | null;
  } | null>(null);

  const previousCountRef = useRef(items.length);
  const previousPendingCountRef = useRef(items.filter((i) => i.pending !== null).length);
  const isAtEndRef = useRef(!scrollable.end);
  const currentReadingIdRef = useRef<string | null>(null);
  const wasOpenRef = useRef(open);

  // Maintain reading position anchor based on visible messages
  useEffect(() => {
    if (visibleMessageIds.length > 0) {
      const candidate = visibleMessageIds.find((id) => id.startsWith('msg-'));
      if (candidate) {
        currentReadingIdRef.current = candidate;
      }
    }
  }, [visibleMessageIds]);

  // Keep track of live edge state; reset offscreen unread counter when at bottom
  useEffect(() => {
    isAtEndRef.current = !scrollable.end;
    if (!scrollable.end) {
      setOffscreenUnreadCount(0);
    }
  }, [scrollable.end]);

  // When new messages arrive while away from the edge, increment offscreen unread counter
  useEffect(() => {
    if (items.length > previousCountRef.current) {
      const addedItems = items.slice(previousCountRef.current);
      if (scrollable.end) {
        const newStaffCount = addedItems.filter(
          (item) => item.canonical?.direction === 'OUTBOUND',
        ).length;
        if (newStaffCount > 0) {
          setOffscreenUnreadCount((count) => count + newStaffCount);
        }
      }
    }
    previousCountRef.current = items.length;
  }, [items, scrollable.end]);

  // When customer sends an outgoing message (pending message added), follow to the live edge
  const currentPendingCount = useMemo(
    () => items.filter((i) => i.pending !== null).length,
    [items],
  );
  const initialKeysRef = useRef<Set<string> | null>(null);
  if (initialKeysRef.current === null) {
    initialKeysRef.current = new Set(items.map((item) => item.key));
  }
  const animatedNewKeysRef = useRef<Set<string>>(new Set());
  const wasLoadingOlderRef = useRef(loadingOlder);
  if (wasLoadingOlderRef.current && !loadingOlder) {
    // Messages prepended via pagination must never animate in as new arrivals.
    for (const item of items) initialKeysRef.current.add(item.key);
  }
  wasLoadingOlderRef.current = loadingOlder;
  useEffect(() => {
    if (currentPendingCount > previousPendingCountRef.current) {
      scroller.scrollToEnd({ behavior: 'smooth' });
      setOffscreenUnreadCount(0);
    }
    previousPendingCountRef.current = currentPendingCount;
  }, [currentPendingCount, scroller]);

  // Restore position when chat transitions from minimized to reopened
  useEffect(() => {
    if (!wasOpenRef.current && open) {
      if (isAtEndRef.current) {
        scroller.scrollToEnd({ behavior: 'instant' });
      } else if (currentReadingIdRef.current) {
        scroller.scrollToMessage(currentReadingIdRef.current, {
          behavior: 'instant',
          align: 'start',
        });
      }
    }
    wasOpenRef.current = open;
  }, [open, scroller]);

  // Viewport visibility-driven read receipts: only mark staff messages read when visible
  useEffect(() => {
    if (!open || !onMarkAsRead || !visibleMessageIds.length) return;

    let highestVisibleStaffSeq: bigint | null = null;

    for (const visibleId of visibleMessageIds) {
      if (!visibleId.startsWith('msg-')) continue;
      const key = visibleId.slice(4);
      const item = items.find((i) => i.key === key);
      if (item?.canonical && item.canonical.direction === 'OUTBOUND') {
        try {
          const seq = BigInt(item.canonical.sequence);
          if (highestVisibleStaffSeq === null || seq > highestVisibleStaffSeq) {
            highestVisibleStaffSeq = seq;
          }
        } catch {
          // ignore parsing error
        }
      }
    }

    if (highestVisibleStaffSeq === null) return;
    const sequence = highestVisibleStaffSeq.toString();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let running = false;
    const sendReceipt = () => {
      if (running || stopped || document.visibilityState !== 'visible' || !navigator.onLine) return;
      clearTimeout(timer);
      running = true;
      void onMarkAsRead(sequence).then((accepted) => {
        if (!accepted && !stopped) timer = setTimeout(sendReceipt, 4_000);
      }).finally(() => { running = false; });
    };
    document.addEventListener('visibilitychange', sendReceipt);
    window.addEventListener('online', sendReceipt);
    sendReceipt();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', sendReceipt);
      window.removeEventListener('online', sendReceipt);
    };
  }, [visibleMessageIds, items, onMarkAsRead, open]);

  const handleScrollToEnd = useCallback(() => {
    scroller.scrollToEnd({ behavior: 'smooth' });
    setOffscreenUnreadCount(0);
  }, [scroller]);

  // Identify first unread outbound staff message for unread marker
  const firstUnreadIndex = useMemo(() => {
    return findFirstUnreadStaffIndex(items, lastReadSequence);
  }, [items, lastReadSequence]);

  let lastDay = '';

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <MessageScroller className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <MessageScrollerViewport
          aria-label="Customer conversation messages"
          className="size-full min-h-0 overflow-y-auto overscroll-contain px-4 py-4"
          preserveScrollOnPrepend={true}
          role="log"
        >
          <MessageScrollerContent className="mx-auto flex w-full flex-col gap-0.5">
            {/* History loader / start marker */}
            {hasMore ? (
              <MessageScrollerItem
                messageId="history-loader"
                className="my-2 flex justify-center [contain-intrinsic-size:auto_2.5rem]"
              >
                <Button
                  disabled={loadingOlder}
                  loading={loadingOlder}
                  onClick={onLoadOlder}
                  size="sm"
                  variant="ghost"
                >
                  {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
                </Button>
              </MessageScrollerItem>
            ) : items.length > 0 ? (
              <MessageScrollerItem
                messageId="history-start"
                className="my-2 flex justify-center [contain-intrinsic-size:auto_2rem]"
              >
                <span className="font-sans text-label-sm font-normal leading-none tracking-normal text-on-surface-variant/65 select-none">
                  Beginning of conversation history
                </span>
              </MessageScrollerItem>
            ) : null}

            {/* Message transcript items */}
            {items.map((item, index) => {
              const createdAt =
                item.pending?.createdAt ?? item.canonical?.createdAt ?? '';
              const currentDay = formatDay(createdAt);
              const separator = currentDay !== lastDay;
              lastDay = currentDay;

              const prevItem = index > 0 ? items[index - 1] : null;
              const prevCreatedAt =
                prevItem?.pending?.createdAt ?? prevItem?.canonical?.createdAt ?? '';
              const isCustomer =
                item.pending !== null || item.canonical?.direction === 'INBOUND';
              const prevIsCustomer =
                prevItem?.pending !== null || prevItem?.canonical?.direction === 'INBOUND';

              const timeDiff =
                createdAt && prevCreatedAt
                  ? Math.abs(new Date(createdAt).getTime() - new Date(prevCreatedAt).getTime())
                  : Infinity;

              const isGrouped =
                !separator &&
                prevItem !== null &&
                isCustomer === prevIsCustomer &&
                timeDiff < 2 * 60_000;

              const isFirstUnread = index === firstUnreadIndex;

              return (
                <React.Fragment key={item.key}>
                  {/* Calendar day divider */}
                  {separator ? (
                    <MessageScrollerItem
                      messageId={`date-${item.key}`}
                      scrollAnchor={false}
                      className="my-4 flex justify-center [contain-intrinsic-size:auto_2rem]"
                    >
                      <span className="rounded-full border border-border-subtle/80 bg-surface-container-lowest/90 px-3 py-1 font-sans text-label-sm font-medium leading-none tracking-[0.01em] text-on-surface-variant shadow-xs select-none">
                        {currentDay}
                      </span>
                    </MessageScrollerItem>
                  ) : null}

                  {/* Unread marker divider */}
                  {isFirstUnread ? (
                    <MessageScrollerItem
                      messageId="unread-marker"
                      scrollAnchor={true}
                      className="my-3 flex items-center gap-3 [contain-intrinsic-size:auto_2rem]"
                    >
                      <div className="h-px flex-1 bg-primary/25" />
                      <span className="flex items-center gap-1 rounded-full bg-primary-subtle px-3 py-1 font-sans text-label-sm font-semibold leading-none tracking-normal text-primary shadow-xs select-none">
                        New messages
                      </span>
                      <div className="h-px flex-1 bg-primary/25" />
                    </MessageScrollerItem>
                  ) : null}

                  {/* Standard message bubble */}
                  <MessageScrollerItem
                    messageId={`msg-${item.key}`}
                    scrollAnchor={false}
                    className="min-w-0"
                  >
                    <MessageBubble
                      animateEnter={(() => {
                        if (initialKeysRef.current?.has(item.key)) return false;
                        if (animatedNewKeysRef.current.has(item.key)) return false;
                        if (index < items.length - 2) {
                          initialKeysRef.current?.add(item.key);
                          return false;
                        }
                        animatedNewKeysRef.current.add(item.key);
                        return true;
                      })()}
                      isGrouped={isGrouped}
                      item={item}
                      onOpenImage={(props) => setLightbox({ isOpen: true, ...props })}
                      onRemove={onRemove}
                      onRetry={onRetry}
                    />
                  </MessageScrollerItem>
                </React.Fragment>
              );
            })}
          </MessageScrollerContent>
        </MessageScrollerViewport>

        {/* Floating scroll to end button centered cleanly above the composer */}
        {offscreenUnreadCount > 0 ? (
          <MessageScrollerButton
            direction="end"
            className="bottom-3 z-10"
            onClick={handleScrollToEnd}
          >
            <span className="flex min-h-9 select-none items-center gap-1.5 rounded-full bg-primary px-3.5 font-sans text-caption font-semibold leading-none text-on-primary shadow-floating press-cta hover:bg-primary-hover">
              <ChevronDownIcon size={15} />
              <span>
                {offscreenUnreadCount} new message
                {offscreenUnreadCount > 1 ? 's' : ''}
              </span>
            </span>
          </MessageScrollerButton>
        ) : (
          <MessageScrollerButton
            direction="end"
            className="bottom-3 z-10"
            onClick={handleScrollToEnd}
          />
        )}
      </MessageScroller>

      {lightbox?.isOpen ? (
        <ImageLightbox
          altText={lightbox.altText}
          downloadPath={lightbox.downloadPath}
          fileName={lightbox.fileName}
          imageSrc={lightbox.imageSrc}
          isOpen={lightbox.isOpen}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  );
}

export function MessageList(props: MessageListProps) {
  const { conversationId, items, lastReadSequence } = props;

  // Determine if this conversation opens with unread staff messages
  const hasInitialUnread = useMemo(() => {
    return findFirstUnreadStaffIndex(items, lastReadSequence) !== -1;
  }, [items, lastReadSequence]);

  return (
    <MessageScrollerProvider
      key={conversationId ?? 'storefront-chat'}
      defaultScrollPosition={hasInitialUnread ? 'last-anchor' : 'end'}
      scrollPreviousItemPeek={48}
      scrollEdgeThreshold={48}
      autoScroll={true}
    >
      <MessageListInner {...props} />
    </MessageScrollerProvider>
  );
}
