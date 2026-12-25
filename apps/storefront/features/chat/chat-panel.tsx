'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { CloseIcon, RefreshCwIcon, SupportAgentIcon, TagIcon } from '@/components/ui/icons';
import { acquireScrollLock } from '@/components/ui/scroll-lock';
import { Spinner } from '@/components/ui/spinner';
import { computeKeyboardViewportState } from '@/lib/forms/mobile-form-utils';

import { Composer } from './composer';
import { ContactForm } from './contact-form';
import { MessageList } from './message-list';
import type { ChatPageContext } from './types';
import { useChat } from './use-chat';

function quickStarters(productTitle?: string | null): readonly {
  readonly label: string;
  readonly text: string;
}[] {
  if (productTitle) {
    return [
      {
        label: 'Size & fit help',
        text: `Hi, I need help choosing a size for ${productTitle}.`,
      },
      {
        label: 'Is this in stock?',
        text: `Hi, is ${productTitle} currently available?`,
      },
      {
        label: 'Delivery time & charge',
        text: `Hi, what is the delivery time and charge for ${productTitle}?`,
      },
    ];
  }
  return [
    {
      label: 'Track my order',
      text: 'Hi, I would like an update on my order.',
    },
    {
      label: 'Size & fit help',
      text: 'Hi, I need help choosing the right size.',
    },
    {
      label: 'Delivery & returns',
      text: 'Hi, can you share details about delivery and returns?',
    },
  ];
}

export function ChatPanel({
  context,
  supportRequest,
  onClose,
  onUnreadChange,
  open,
}: {
  readonly context: ChatPageContext;
  readonly supportRequest?: { orderId?: string } | null;
  readonly onClose: () => void;
  readonly onUnreadChange: (count: number) => void;
  readonly open: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const seedIdRef = useRef(0);
  const [draftSeed, setDraftSeed] = useState<{ readonly id: number; readonly text: string } | null>(
    null,
  );
  const chat = useChat({
    active: true,
    context,
    supportRequest: supportRequest ?? null,
    onUnreadChange,
    open,
  });
  // Mobile virtual keyboard & visual viewport positioning (direct-DOM, rAF-throttled)
  useEffect(() => {
    const node = panel.current;
    if (!open || !node) return;
    const viewport = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!viewport) return;

    let frame = 0;
    let blurTimer: number | null = null;

    const clearStyles = () => {
      node.style.height = '';
      node.style.top = '';
      delete node.dataset.keyboardOpen;
    };

    const syncViewport = () => {
      if (
        !window.matchMedia('(max-width: 767px)').matches ||
        Math.abs(viewport.scale - 1) > 0.01
      ) {
        clearStyles();
        return;
      }
      node.style.height = `${viewport.height}px`;
      node.style.top = `${viewport.offsetTop}px`;
      const keyboard = computeKeyboardViewportState({
        layoutHeight: window.innerHeight,
        visualHeight: viewport.height,
        offsetTop: viewport.offsetTop,
        scale: viewport.scale,
      });
      if (keyboard.open) {
        node.dataset.keyboardOpen = 'true';
      } else {
        delete node.dataset.keyboardOpen;
      }
    };

    const scheduleSync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncViewport);
    };

    const onFocusOut = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(scheduleSync, 120);
    };

    syncViewport();
    viewport.addEventListener('resize', scheduleSync, { passive: true });
    viewport.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    node.addEventListener('focusout', onFocusOut, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      viewport.removeEventListener('resize', scheduleSync);
      viewport.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      node.removeEventListener('focusout', onFocusOut);
      clearStyles();
    };
  }, [open]);

  // Focus trap, ref-counted ScrollMemory-safe body lock, Escape key handling
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const siblings = [...document.body.children]
      .filter((element): element is HTMLElement => element instanceof HTMLElement)
      .filter((element) => !element.contains(panel.current) && element !== backdropRef.current);
    const previousInert = siblings.map((element) => element.inert);
    for (const element of siblings) element.inert = true;
    const mobile = window.matchMedia('(max-width: 767px)').matches;
    const releaseLock = mobile ? acquireScrollLock('maevelle-chat-panel') : undefined;

    // Focus panel on open
    panel.current?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab' || !panel.current) return;
      const focusable = [
        ...panel.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]',
        ),
      ];
      if (!focusable.length) return;
      const first = focusable[0]!;
      const last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      releaseLock?.();
      siblings.forEach((element, index) => {
        element.inert = previousInert[index] ?? false;
      });
      previous?.focus({ preventScroll: true });
    };
  }, [onClose, open]);

  const availability = chat.config?.availability;
  const acceptsMessages = chat.config?.acceptsMessages === true;
  const status = chat.conversation?.status;
  const composerAvailable = acceptsMessages && status !== 'CLOSED' && chat.phase === 'ready';
  const starters = quickStarters(context.productTitle);

  return createPortal(
    <>
      {/* Soft desktop backdrop so clicking outside closes the panel effortlessly. */}
      {open ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 hidden bg-scrim/20 backdrop-blur-[1px] transition-opacity duration-150 md:block"
          onClick={onClose}
          ref={backdropRef}
        />
      ) : null}

      <div
        aria-hidden={!open}
        aria-label="Maevelle customer support chat"
        aria-modal={open ? 'true' : undefined}
        className={cx(
          'fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden bg-background shadow-modal md:inset-auto md:bottom-6 md:right-6 md:h-[min(43rem,calc(100dvh-3rem))] md:w-full md:max-w-[26.5rem] md:rounded-3xl md:border md:border-border/70',
          !open && 'hidden pointer-events-none',
        )}
        data-chat-panel=""
        ref={panel}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 bg-primary px-4 pb-3.5 pt-[calc(0.875rem+env(safe-area-inset-top,0px))] text-on-primary shadow-xs md:rounded-t-3xl md:pt-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white/15 ring-1 ring-white/20">
              <SupportAgentIcon size={20} />
              {availability === 'AVAILABLE' ? (
                <span
                  aria-label="Staff online"
                  className="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-primary bg-success"
                />
              ) : null}
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-sans text-headline-sm font-semibold leading-snug tracking-[-0.01em]">
                Maevelle Support
              </h2>
              <p className="mt-0.5 truncate font-sans text-caption font-normal leading-tight text-white/85">
                {availability === 'AVAILABLE'
                  ? 'Online · Ready to help'
                  : availability === 'OFFLINE'
                    ? 'Offline · Leave us a message'
                    : availability === 'DISABLED'
                      ? 'Currently unavailable'
                      : 'Here to help with your order'}
              </p>
            </div>
          </div>
          <button
            aria-label="Close chat"
            className="grid size-10 shrink-0 select-none place-items-center rounded-full text-on-primary/90 press-icon hover:bg-white/15 hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={onClose}
            type="button"
          >
            <CloseIcon size={20} />
          </button>
        </header>

        {/* Product context strip when chatting about a specific item */}
        {context.productTitle && chat.items.length > 0 ? (
          <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-surface-container-low px-4 py-2 font-sans text-caption font-normal leading-snug text-on-surface-variant">
            <TagIcon className="shrink-0 text-primary" size={14} />
            <span className="truncate">
              About <strong className="font-semibold text-on-surface">{context.productTitle}</strong>
            </span>
          </div>
        ) : null}

        {/* Offline or Reconnecting banner */}
        {chat.connection === 'offline' || chat.connection === 'reconnecting' ? (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-warning/20 bg-warning-subtle px-4 py-2 text-body-sm text-warning-foreground"
            role="status"
          >
            <span>
              {chat.connection === 'offline'
                ? 'You are offline. Messages remain visible.'
                : 'Reconnecting to live updates…'}
            </span>
            <button
              className="flex min-h-9 shrink-0 items-center font-semibold underline underline-offset-2 active:opacity-75"
              onClick={() => void chat.refresh()}
              type="button"
            >
              Retry
            </button>
          </div>
        ) : null}

        {/* Loading state */}
        {chat.phase === 'initializing' || chat.phase === 'idle' ? (
          <div className="grid min-h-0 flex-1 place-items-center p-6 text-center">
            <div>
              <Spinner label="Opening chat" />
              <p className="mt-3 text-body-sm text-on-surface-variant">
                Opening your conversation…
              </p>
            </div>
          </div>
        ) : null}

        {/* Error or Expired state */}
        {['error', 'expired', 'unavailable'].includes(chat.phase) ? (
          <div className="grid min-h-0 flex-1 place-items-center p-6 text-center">
            <div className="max-w-xs">
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-primary-subtle text-primary">
                <SupportAgentIcon size={26} />
              </span>
              <h3 className="mt-4 text-headline-md font-semibold text-on-surface">
                {chat.phase === 'expired'
                  ? 'Session expired'
                  : chat.phase === 'unavailable'
                    ? 'Chat is unavailable'
                    : 'We could not open chat'}
              </h3>
              <p className="mt-2 text-body-md text-on-surface-variant">
                {chat.phase === 'expired'
                  ? 'Your guest session expired. Start a fresh chat to continue.'
                  : (chat.error ?? 'Please try again shortly.')}
              </p>
              {chat.phase !== 'unavailable' ? (
                <Button className="mt-5" onClick={() => void chat.initialize()}>
                  <RefreshCwIcon />
                  {chat.phase === 'expired' ? 'Start new chat' : 'Try again'}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Ready state: Messages + Composer */}
        {chat.phase === 'ready' ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col bg-background">
              {chat.items.length === 0 ? (
                <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5">
                  <div className="rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 shadow-raised">
                    <h3 className="font-serif text-headline-lg-mobile font-semibold leading-snug tracking-[-0.015em] text-balance text-on-surface">
                      {chat.config?.greeting ?? 'How can we help?'}
                    </h3>
                    <p className="mt-2 font-sans text-body-md font-normal leading-relaxed text-pretty text-on-surface-variant">
                      {availability === 'OFFLINE'
                        ? chat.config?.offlineMessage
                        : 'Ask about sizing, fabric details, delivery, or an existing order.'}
                    </p>
                    {context.productTitle ? (
                      <div className="mt-3.5 flex items-center gap-2 rounded-xl bg-primary-subtle/75 px-3 py-2 font-sans text-body-sm leading-snug text-on-primary-fixed-variant">
                        <TagIcon className="shrink-0 text-primary" size={15} />
                        <span className="truncate">
                          Asking about <strong className="font-semibold">{context.productTitle}</strong>
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {composerAvailable ? (
                    <div className="space-y-2.5 px-0.5">
                      <p className="font-sans text-caption font-semibold leading-none text-on-surface-variant">
                        Quick questions
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {starters.map((starter) => (
                          <button
                            className="min-h-9 select-none rounded-full border border-border/80 bg-surface-container-lowest px-3.5 py-2 font-sans text-body-sm font-medium leading-none text-on-surface shadow-xs press-cta hover:border-primary/45 hover:bg-primary-subtle/60 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                            key={starter.label}
                            onClick={() => {
                              seedIdRef.current += 1;
                              setDraftSeed({ id: seedIdRef.current, text: starter.text });
                            }}
                            type="button"
                          >
                            {starter.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <ContactForm onSave={chat.saveContact} saved={chat.contactSaved} />
                </div>
              ) : (
                <MessageList
                  conversationId={chat.conversation?.id}
                  hasMore={chat.hasMore}
                  items={chat.items}
                  lastReadSequence={chat.conversation?.lastReadSequence}
                  loadingOlder={chat.loadingOlder}
                  onLoadOlder={() => void chat.loadOlder()}
                  onMarkAsRead={chat.markAsRead}
                  onRemove={chat.removePending}
                  onRetry={(message) => void chat.retry(message)}
                  open={open}
                />
              )}
            </div>

            {chat.error ? (
              <div
                className="shrink-0 border-t border-danger/20 bg-danger-subtle px-4 py-2 text-body-sm text-danger-foreground"
                role="alert"
              >
                {chat.error}
              </div>
            ) : null}

            {status === 'RESOLVED' ? (
              <div className="shrink-0 border-t border-border-subtle bg-surface-container-lowest px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-4 text-center md:rounded-b-3xl md:pb-4">
                <p className="mb-3 text-body-sm text-on-surface-variant">
                  This conversation was resolved.
                </p>
                <Button onClick={() => void chat.reopen()} size="sm">
                  Reopen conversation
                </Button>
              </div>
            ) : status === 'CLOSED' ? (
              <div className="shrink-0 border-t border-border-subtle bg-surface-container-lowest px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-4 text-center md:rounded-b-3xl md:pb-4">
                <p className="mb-3 text-body-sm text-on-surface-variant">
                  This conversation is closed and remains read-only.
                </p>
                <Button onClick={() => void chat.startNew()} size="sm">
                  Start a new conversation
                </Button>
              </div>
            ) : (
              <Composer
                acceptsAttachments={chat.config?.capabilities.attachments === true}
                disabled={!composerAvailable}
                draftSeed={draftSeed}
                maximumBytes={chat.config?.attachmentPolicy.maximumBytes ?? 5 * 1_048_576}
                maximumCount={chat.config?.attachmentPolicy.maximumCount ?? 5}
                maximumTextLength={chat.config?.capabilities.maximumTextLength ?? 10_000}
                onSend={chat.send}
              />
            )}
          </>
        ) : null}

        <span aria-live="polite" className="sr-only">
          {chat.connection === 'connected'
            ? 'Live chat connected'
            : chat.connection === 'reconnecting'
              ? 'Live chat reconnecting'
              : ''}
        </span>
      </div>
    </>,
    document.body,
  );
}
