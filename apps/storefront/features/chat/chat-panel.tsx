'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';

import {
  MAEVELLE_EASE,
  MAEVELLE_EXIT_EASE,
  MAEVELLE_INDICATOR_SPRING,
  MAEVELLE_SPRING,
} from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import {
  ArrowLeftIcon,
  BellIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  ClockIcon,
  CloseIcon,
  PackageCheckIcon,
  PlusIcon,
  RefreshCwIcon,
  SparklesIcon,
  SupportAgentIcon,
  TagIcon,
  TruckIcon,
  VerifiedIcon,
} from '@/components/ui/icons';
import { acquireScrollLock } from '@/components/ui/scroll-lock';
import { Spinner } from '@/components/ui/spinner';
import { computeKeyboardViewportState } from '@/lib/forms/mobile-form-utils';

import { accountPath, safeAccountReturn } from '@/features/account/account-routes';
import {
  readChatSoundEnabled,
  readChatStarterLang,
  saveChatSoundEnabled,
  saveChatStarterLang,
  type ChatStarterLang,
} from './chat-helpers';
import { Composer } from './composer';
import { ContactForm } from './contact-form';
import { formatDay, formatTime, MessageList } from './message-list';
import type { ChatPageContext } from './types';
import { useChat } from './use-chat';

function historyStatusMeta(status: string): {
  readonly label: string;
  readonly className: string;
  readonly dotClassName: string;
} {
  switch (status) {
    case 'NEW':
    case 'OPEN':
      return {
        label: 'Open',
        className: 'border-primary/25 bg-primary-subtle/75 text-primary',
        dotClassName: 'bg-primary',
      };
    case 'PENDING':
      return {
        label: 'Waiting',
        className: 'border-warning/30 bg-warning-subtle text-warning-foreground',
        dotClassName: 'bg-warning',
      };
    case 'RESOLVED':
      return {
        label: 'Resolved',
        className: 'border-success/30 bg-success-subtle text-success-foreground',
        dotClassName: 'bg-success',
      };
    case 'CLOSED':
      return {
        label: 'Closed',
        className: 'border-border-subtle bg-surface-container-low text-on-surface-variant',
        dotClassName: 'bg-on-surface-variant/60',
      };
    default:
      return {
        label: status,
        className: 'border-border-subtle bg-surface-container-low text-on-surface-variant',
        dotClassName: 'bg-on-surface-variant/60',
      };
  }
}

function quickStarters(
  productTitle?: string | null,
  lang: ChatStarterLang = 'en',
): readonly {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}[] {
  if (lang === 'bn') {
    if (productTitle) {
      return [
        {
          id: 'size',
          label: 'সাইজ বাছাইয়ে সাহায্য',
          text: `আসসালামু আলাইকুম, ${productTitle}-এর জন্য সঠিক সাইজ বাছাই করতে সাহায্য করবেন?`,
        },
        {
          id: 'stock',
          label: 'এটি কি স্টকে আছে?',
          text: `আসসালামু আলাইকুম, ${productTitle} কি এখন স্টকে আছে?`,
        },
        {
          id: 'delivery',
          label: 'ডেলিভারি সময় ও চার্জ',
          text: `আসসালামু আলাইকুম, ${productTitle}-এর ডেলিভারি সময় ও চার্জ কত?`,
        },
      ];
    }
    return [
      {
        id: 'track',
        label: 'আমার অর্ডার ট্র্যাক করুন',
        text: 'আসসালামু আলাইকুম, আমার অর্ডারের সর্বশেষ আপডেট জানতে চাই।',
      },
      {
        id: 'size',
        label: 'সাইজ বাছাইয়ে সাহায্য',
        text: 'আসসালামু আলাইকুম, সঠিক সাইজ বাছাই করতে সাহায্য প্রয়োজন।',
      },
      {
        id: 'delivery',
        label: 'ডেলিভারি ও রিটার্ন',
        text: 'আসসালামু আলাইকুম, ডেলিভারি ও রিটার্ন নীতিমালা সম্পর্কে জানতে চাই।',
      },
    ];
  }
  if (productTitle) {
    return [
      {
        id: 'size',
        label: 'Size & fit help',
        text: `Hi, I need help choosing a size for ${productTitle}.`,
      },
      {
        id: 'stock',
        label: 'Is this in stock?',
        text: `Hi, is ${productTitle} currently available?`,
      },
      {
        id: 'delivery',
        label: 'Delivery time & charge',
        text: `Hi, what is the delivery time and charge for ${productTitle}?`,
      },
    ];
  }
  return [
    {
      id: 'track',
      label: 'Track my order',
      text: 'Hi, I would like an update on my order.',
    },
    {
      id: 'size',
      label: 'Size & fit help',
      text: 'Hi, I need help choosing the right size.',
    },
    {
      id: 'delivery',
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
  const [view, setView] = useState<'active' | 'history'>('active');
  const [soundEnabled, setSoundEnabled] = useState(() => readChatSoundEnabled());
  const [starterLang, setStarterLang] = useState<ChatStarterLang>(() => readChatStarterLang());
  const [showOrderPicker, setShowOrderPicker] = useState(false);
  const [showGuestSignInHint, setShowGuestSignInHint] = useState(false);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [productSending, setProductSending] = useState(false);
  const [productSentId, setProductSentId] = useState<string | null>(null);
  const chat = useChat({
    active: true,
    context,
    supportRequest: supportRequest ?? null,
    onUnreadChange,
    open,
  });
  useEffect(() => {
    if (chat.phase === 'expired') setView('active');
  }, [chat.phase]);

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
  const starters = quickStarters(context.productTitle, starterLang);
  const safeReturn = safeAccountReturn(context.path);
  const signInHref = safeReturn
    ? `${accountPath}?returnTo=${encodeURIComponent(safeReturn)}`
    : accountPath;
  const richProduct = chat.conversation?.context?.product ?? null;
  const agentName = chat.conversation?.assigneeFirstName ?? null;
  const headerSubtitle = (() => {
    if (view === 'history') {
      return chat.customer ? `Signed in as ${chat.customer.firstName}` : 'This browser session';
    }
    if (availability === 'DISABLED') return 'Currently unavailable';
    const expectation =
      chat.responseExpectation?.label ??
      (availability === 'OFFLINE' ? 'Offline · Leave us a message' : 'Ready to help');
    if (agentName) return `${agentName} · ${expectation}`;
    if (chat.customer) return `${chat.customer.firstName} · ${expectation}`;
    return availability === 'AVAILABLE' ? `Online · ${expectation}` : expectation;
  })();

  return createPortal(
    <>
      {/* Soft desktop backdrop so clicking outside closes the panel effortlessly. */}
      <AnimatePresence>
        {open ? (
          <m.div
            animate={{ opacity: 1 }}
            aria-hidden="true"
            className="fixed inset-0 z-40 hidden bg-scrim/20 backdrop-blur-[1px] md:block"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
            key="chat-backdrop"
            onClick={onClose}
            ref={backdropRef}
            transition={{ duration: 0.16, ease: MAEVELLE_EASE }}
          />
        ) : null}
      </AnimatePresence>

      <m.div
        animate={open ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 20, scale: 0.96 }}
        aria-hidden={!open}
        aria-label="Maevelle customer support chat"
        aria-modal={open ? 'true' : undefined}
        className={cx(
          'fixed inset-0 z-50 flex h-dvh origin-bottom-right flex-col overflow-hidden bg-background shadow-modal md:inset-auto md:bottom-6 md:right-6 md:h-[min(43rem,calc(100dvh-3rem))] md:w-full md:max-w-[26.5rem] md:rounded-3xl md:border md:border-border/70',
          !open && 'pointer-events-none invisible',
        )}
        data-chat-panel=""
        initial={{ opacity: 0, y: 20, scale: 0.96 }}
        ref={panel}
        role="dialog"
        tabIndex={-1}
        transition={open ? MAEVELLE_SPRING : { duration: 0.16, ease: MAEVELLE_EXIT_EASE }}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-gradient-to-br from-primary via-primary to-primary-container px-4 pb-3.5 pt-[calc(0.875rem+env(safe-area-inset-top,0px))] text-on-primary shadow-sm md:rounded-t-3xl md:pt-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {view === 'history' ? (
              <button
                aria-label="Back to active conversation"
                className="grid size-10 shrink-0 select-none place-items-center rounded-full text-on-primary/90 press-icon hover:bg-white/15 hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                onClick={() => setView('active')}
                type="button"
              >
                <ArrowLeftIcon size={20} />
              </button>
            ) : (
              <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white/15 shadow-xs ring-1 ring-white/25">
                <SupportAgentIcon size={20} />
                {availability === 'AVAILABLE' ? (
                  <span
                    aria-label="Staff online"
                    className="absolute bottom-0 right-0 size-2.5 rounded-full bg-success ring-2 ring-primary"
                  />
                ) : null}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate font-sans text-headline-sm font-semibold leading-snug tracking-[-0.01em]">
                {view === 'history'
                  ? 'Conversations'
                  : agentName
                    ? `${agentName} · Maevelle`
                    : 'Maevelle Support'}
              </h2>
              <p className="mt-0.5 truncate font-sans text-caption font-normal leading-tight text-white/85">
                {headerSubtitle}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {chat.phase === 'ready' ? (
              <button
                aria-label={soundEnabled ? 'Mute reply sound' : 'Enable reply sound'}
                aria-pressed={soundEnabled}
                className={cx(
                  'grid size-10 shrink-0 select-none place-items-center rounded-full text-on-primary/90 transition-colors duration-150 press-icon hover:bg-white/15 hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
                  !soundEnabled && 'opacity-65',
                )}
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  saveChatSoundEnabled(next);
                }}
                title={soundEnabled ? 'Reply sound on' : 'Reply sound muted'}
                type="button"
              >
                <BellIcon size={17} />
              </button>
            ) : null}
            {view === 'active' && chat.phase === 'ready' ? (
              <button
                aria-label="View conversation history"
                className="flex min-h-10 shrink-0 select-none items-center gap-1.5 rounded-full px-2.5 text-caption font-medium text-on-primary/95 transition-colors duration-150 press-icon hover:bg-white/15 hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                onClick={() => {
                  setView('history');
                  void chat.loadHistory(true);
                }}
                type="button"
              >
                <ClockIcon size={17} />
                <span className="hidden sm:inline">History</span>
              </button>
            ) : null}
            <button
              aria-label="Close chat"
              className="grid size-10 shrink-0 select-none place-items-center rounded-full text-on-primary/90 press-icon hover:bg-white/15 hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              onClick={onClose}
              type="button"
            >
              <CloseIcon size={20} />
            </button>
          </div>
        </header>

        {/* Read-only archive strip when inspecting a closed conversation from history */}
        {view === 'active' && status === 'CLOSED' && chat.phase === 'ready' ? (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface-container-low px-4 py-2 text-caption text-on-surface-variant">
            <span>Viewing a closed conversation</span>
            <button
              className="flex min-h-8 shrink-0 items-center font-semibold text-primary underline-offset-2 hover:underline"
              onClick={() => {
                setView('history');
                void chat.loadHistory(true);
              }}
              type="button"
            >
              All conversations
            </button>
          </div>
        ) : null}

        {/* Product context strip when chatting about a specific item */}
        {(richProduct || context.productTitle) && chat.items.length > 0 && view === 'active' ? (
          <div className="flex shrink-0 items-center gap-2.5 border-b border-border-subtle bg-surface-container-low px-4 py-2 font-sans text-caption font-normal leading-snug text-on-surface-variant">
            {richProduct?.imageUrl ? (
              <img
                alt={richProduct.title}
                className="size-9 shrink-0 rounded-md border border-border-subtle object-cover"
                src={richProduct.imageUrl}
              />
            ) : (
              <TagIcon className="shrink-0 text-primary" size={14} />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-on-surface">
                {richProduct?.title ?? context.productTitle}
              </p>
              {richProduct ? (
                <p className="flex flex-wrap items-center gap-1.5 text-label-sm text-on-surface-variant">
                  {richProduct.variantLabel ? <span>{richProduct.variantLabel}</span> : null}
                  {richProduct.priceAmount ? (
                    <span className="font-semibold text-on-surface tabular-nums">
                      {richProduct.currency === 'BDT' ? '৳' : `${richProduct.currency} `}
                      {Number(richProduct.priceAmount).toLocaleString('en-BD')}
                    </span>
                  ) : null}
                  {richProduct.inStock === false ? (
                    <span className="font-medium text-danger">Out of stock</span>
                  ) : richProduct.inStock === true ? (
                    <span className="font-medium text-success">In stock</span>
                  ) : null}
                </p>
              ) : null}
            </div>
            {richProduct && composerAvailable ? (
              <button
                className={cx(
                  'min-h-8 shrink-0 rounded-full border px-2.5 py-1 text-label-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60',
                  productSentId === richProduct.productId
                    ? 'border-success/35 bg-success-subtle text-success-foreground'
                    : 'border-primary/30 bg-primary-subtle/75 text-primary hover:bg-primary hover:text-on-primary',
                )}
                disabled={productSending}
                onClick={() => {
                  setProductSending(true);
                  void chat
                    .sendProductCard(richProduct)
                    .then((ok) => {
                      if (ok) {
                        setProductSentId(richProduct.productId);
                        window.setTimeout(() => setProductSentId(null), 2500);
                      }
                    })
                    .finally(() => setProductSending(false));
                }}
                type="button"
              >
                {productSentId === richProduct.productId
                  ? 'Sent'
                  : productSending
                    ? 'Sending…'
                    : 'Send this product'}
              </button>
            ) : null}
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

        {/* Ready state: animated Active <-> History view slide */}
        <AnimatePresence initial={false} mode="wait">
        {chat.phase === 'ready' && view === 'history' ? (
          <m.div
            animate={{ opacity: 1, x: 0 }}
            className="flex min-h-0 flex-1 flex-col bg-background"
            exit={{ opacity: 0, x: 16 }}
            initial={{ opacity: 0, x: 16 }}
            key="chat-view-history"
            transition={{ duration: 0.16, ease: MAEVELLE_EASE }}
          >
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 py-4">
              {chat.historyLoading && !chat.history.length ? (
                <div aria-busy="true" aria-label="Loading conversations" className="space-y-2.5">
                  {[0, 1, 2].map((index) => (
                    <div
                      className="animate-pulse rounded-2xl border border-border-subtle bg-surface-container-lowest p-3.5"
                      key={index}
                    >
                      <div className="flex items-center justify-between">
                        <div className="h-5 w-16 rounded-full bg-surface-container" />
                        <div className="h-3.5 w-24 rounded bg-surface-container" />
                      </div>
                      <div className="mt-3 h-4 w-4/5 rounded bg-surface-container" />
                      <div className="mt-1.5 h-3.5 w-1/2 rounded bg-surface-container" />
                    </div>
                  ))}
                </div>
              ) : null}
              {chat.historyError && !chat.history.length ? (
                <div className="rounded-2xl border border-danger/20 bg-danger-subtle p-4 text-center">
                  <p className="text-body-sm text-danger-foreground">{chat.historyError}</p>
                  <Button
                    className="mt-3"
                    onClick={() => void chat.loadHistory(true)}
                    size="sm"
                    variant="outline"
                  >
                    Try again
                  </Button>
                </div>
              ) : null}
              {!chat.customer ? (
                <a
                  className="flex items-center justify-between gap-2 rounded-2xl border border-primary/20 bg-primary-subtle/45 px-3.5 py-2.5 text-caption text-on-surface transition-colors duration-150 hover:bg-primary-subtle/75"
                  href={signInHref}
                >
                  <span>
                    <strong className="font-semibold text-primary">Sign in</strong> to see your
                    orders and keep chat history across devices.
                  </span>
                  <ChevronRightIcon className="shrink-0 text-primary" size={15} />
                </a>
              ) : null}
              {!chat.historyLoading && !chat.historyError && !chat.history.length ? (
                <div className="rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 text-center">
                  <p className="text-body-md font-medium text-on-surface">No past conversations</p>
                  <p className="mt-1 text-body-sm text-on-surface-variant">
                    Your messages with Maevelle Support will appear here.
                  </p>
                </div>
              ) : null}
              {chat.history.map((item) => {
                const isCurrent = item.id === chat.conversation?.id;
                const when = item.lastMessageAt ?? item.createdAt;
                const badge = historyStatusMeta(item.status);
                const directionPrefix =
                  item.lastMessageDirection === 'INBOUND'
                    ? 'You: '
                    : item.lastMessageDirection === 'OUTBOUND'
                      ? 'Support: '
                      : '';
                return (
                  <button
                    className={cx(
                      'group block w-full rounded-2xl border p-3.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                      isCurrent
                        ? 'border-primary/40 bg-primary-subtle/55 shadow-xs'
                        : 'border-border-subtle bg-surface-container-lowest hover:border-border hover:bg-surface-container-low',
                    )}
                    key={item.id}
                    onClick={() => {
                      void chat.selectConversation(item).then(() => setView('active'));
                    }}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={cx(
                            'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-caption font-medium leading-none',
                            badge.className,
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cx('size-1.5 rounded-full', badge.dotClassName)}
                          />
                          {badge.label}
                        </span>
                        {isCurrent ? (
                          <span className="text-label-sm font-semibold text-primary">Current</span>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {item.unreadCount > 0 ? (
                          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-caption font-semibold leading-none text-on-primary tabular-nums">
                            {item.unreadCount}
                          </span>
                        ) : null}
                        <time className="font-sans text-caption text-on-surface-variant tabular-nums">
                          {formatDay(when)} · {formatTime(when)}
                        </time>
                      </div>
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-body-sm leading-snug text-on-surface">
                          {item.lastMessagePreview ? (
                            <>
                              {directionPrefix ? (
                                <span className="font-medium text-on-surface-variant">
                                  {directionPrefix}
                                </span>
                              ) : null}
                              {item.lastMessagePreview}
                            </>
                          ) : item.context?.productTitle ? (
                            `About ${item.context.productTitle}`
                          ) : (
                            'New conversation'
                          )}
                        </p>
                        {item.context?.productTitle && item.lastMessagePreview ? (
                          <p className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-caption text-on-surface-variant">
                            <TagIcon className="shrink-0 text-primary" size={12} />
                            <span className="truncate">{item.context.productTitle}</span>
                          </p>
                        ) : null}
                      </div>
                      <ChevronRightIcon
                        className="mb-0.5 shrink-0 text-on-surface-variant/60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:group-hover:translate-x-0"
                        size={16}
                      />
                    </div>
                  </button>
                );
              })}
              {chat.historyHasMore ? (
                <div className="pt-1">
                  <Button
                    className="w-full"
                    loading={chat.historyLoading}
                    onClick={() => void chat.loadHistory(false)}
                    size="sm"
                    variant="outline"
                  >
                    Load older conversations
                  </Button>
                </div>
              ) : null}
            </div>
            {acceptsMessages ? (
              <div className="shrink-0 border-t border-border-subtle bg-surface-container-lowest px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3 md:rounded-b-3xl md:pb-4">
                {chat.conversation?.status === 'CLOSED' ? (
                  <Button
                    className="w-full"
                    onClick={() => {
                      void chat.startNew().then(() => setView('active'));
                    }}
                    size="sm"
                  >
                    <PlusIcon size={16} />
                    Start a new conversation
                  </Button>
                ) : (
                  <Button className="w-full" onClick={() => setView('active')} size="sm">
                    Return to current chat
                  </Button>
                )}
              </div>
            ) : null}
          </m.div>
        ) : null}

        {chat.phase === 'ready' && view === 'active' ? (
          <m.div
            animate={{ opacity: 1, x: 0 }}
            className="flex min-h-0 flex-1 flex-col"
            exit={{ opacity: 0, x: -16 }}
            initial={{ opacity: 0, x: -16 }}
            key="chat-view-active"
            transition={{ duration: 0.16, ease: MAEVELLE_EASE }}
          >
            <div className="flex min-h-0 flex-1 flex-col bg-surface-container-low/40">
              {chat.items.length === 0 ? (
                <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5">
                  <div className="rounded-3xl border border-border-subtle/85 bg-surface-container-lowest p-5 shadow-raised">
                    <span className="mb-2.5 inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-primary-subtle/60 px-2.5 py-1 font-sans text-label-sm font-medium leading-none text-primary">
                      <SparklesIcon size={12} />
                      Maevelle Concierge
                    </span>
                    <h3 className="font-serif text-headline-lg-mobile font-semibold leading-snug tracking-[-0.015em] text-balance text-on-surface">
                      {chat.customer &&
                      (!chat.config?.greeting || chat.config.greeting === 'How can we help?')
                        ? `Hi ${chat.customer.firstName}, how can we help?`
                        : (chat.config?.greeting ?? 'How can we help?')}
                    </h3>
                    <p className="mt-2 font-sans text-body-md font-normal leading-relaxed text-pretty text-on-surface-variant">
                      {availability === 'OFFLINE'
                        ? chat.config?.offlineMessage
                        : 'Ask about sizing, fabric details, delivery, or an existing order.'}
                    </p>
                    {richProduct ? (
                      <div className="mt-3.5 space-y-2.5 rounded-xl border border-border-subtle bg-surface-container-low p-2.5">
                        <a
                          className="flex items-center gap-3 transition-opacity duration-150 hover:opacity-90"
                          href={`/products/${encodeURIComponent(richProduct.slug)}`}
                        >
                          {richProduct.imageUrl ? (
                            <img
                              alt={richProduct.title}
                              className="size-12 shrink-0 rounded-lg object-cover"
                              src={richProduct.imageUrl}
                            />
                          ) : (
                            <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-primary-subtle text-primary">
                              <TagIcon size={18} />
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-body-sm font-semibold text-on-surface">
                              {richProduct.title}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-caption text-on-surface-variant">
                              {richProduct.variantLabel ? (
                                <span>{richProduct.variantLabel}</span>
                              ) : null}
                              {richProduct.priceAmount ? (
                                <span className="font-semibold text-on-surface tabular-nums">
                                  {richProduct.currency === 'BDT'
                                    ? '৳'
                                    : `${richProduct.currency} `}
                                  {Number(richProduct.priceAmount).toLocaleString('en-BD')}
                                </span>
                              ) : null}
                              {richProduct.inStock === false ? (
                                <span className="font-medium text-danger">Out of stock</span>
                              ) : richProduct.inStock === true ? (
                                <span className="font-medium text-success">In stock</span>
                              ) : null}
                            </p>
                          </div>
                        </a>
                        {composerAvailable ? (
                          <Button
                            className="w-full"
                            loading={productSending}
                            onClick={() => {
                              setProductSending(true);
                              void chat
                                .sendProductCard(richProduct)
                                .then((ok) => {
                                  if (ok) {
                                    setProductSentId(richProduct.productId);
                                    window.setTimeout(() => setProductSentId(null), 2500);
                                  }
                                })
                                .finally(() => setProductSending(false));
                            }}
                            size="sm"
                            variant="outline"
                          >
                            {productSentId === richProduct.productId
                              ? 'Product sent'
                              : 'Send this product'}
                          </Button>
                        ) : null}
                      </div>
                    ) : context.productTitle ? (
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
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={cx(
                            'font-sans text-caption font-semibold leading-none text-on-surface-variant',
                            starterLang === 'bn' && 'font-bangla',
                          )}
                          lang={starterLang === 'bn' ? 'bn' : undefined}
                        >
                          {starterLang === 'bn' ? 'দ্রুত প্রশ্ন' : 'Quick questions'}
                        </p>
                        <div
                          aria-label="Quick question language"
                          className="inline-flex rounded-full border border-border/80 bg-surface-container-low p-0.5"
                          role="group"
                        >
                          {(
                            [
                              { code: 'en', label: 'EN' },
                              { code: 'bn', label: 'বাংলা' },
                            ] as const
                          ).map((option) => {
                            const selected = starterLang === option.code;
                            return (
                              <button
                                aria-pressed={selected}
                                className={cx(
                                  'relative min-h-6 rounded-full px-2.5 text-label-sm font-medium transition-colors duration-150',
                                  option.code === 'bn' && 'font-bangla',
                                  selected
                                    ? 'text-primary'
                                    : 'text-on-surface-variant hover:text-on-surface',
                                )}
                                key={option.code}
                                onClick={() => {
                                  setStarterLang(option.code);
                                  saveChatStarterLang(option.code);
                                }}
                                type="button"
                              >
                                {selected ? (
                                  <m.span
                                    aria-hidden="true"
                                    className="absolute inset-0 rounded-full bg-surface-container-lowest shadow-xs"
                                    layoutId="chat-starter-lang-pill"
                                    transition={MAEVELLE_INDICATOR_SPRING}
                                  />
                                ) : null}
                                <span className="relative z-10">{option.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {starters.map((starter) => (
                          <button
                            className={cx(
                              'inline-flex min-h-10 select-none items-center gap-1.5 rounded-full border border-border/80 bg-surface-container-lowest px-3.5 py-2 text-body-sm font-medium leading-none text-on-surface shadow-xs press-cta hover:border-primary/45 hover:bg-primary-subtle/60 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                              starterLang === 'bn' ? 'font-bangla' : 'font-sans',
                            )}
                            key={`${starterLang}-${starter.id}`}
                            lang={starterLang === 'bn' ? 'bn' : undefined}
                            onClick={() => {
                              if (starter.id === 'track') {
                                if (chat.customer) {
                                  setShowOrderPicker(true);
                                  void chat.loadOrders();
                                  return;
                                }
                                setShowGuestSignInHint(true);
                              }
                              seedIdRef.current += 1;
                              setDraftSeed({ id: seedIdRef.current, text: starter.text });
                            }}
                            type="button"
                          >
                            <span aria-hidden="true" className="shrink-0 text-primary">
                              {starter.id === 'track' ? (
                                <PackageCheckIcon size={15} />
                              ) : starter.id === 'delivery' ? (
                                <TruckIcon size={15} />
                              ) : starter.id === 'stock' ? (
                                <TagIcon size={15} />
                              ) : (
                                <SparklesIcon size={15} />
                              )}
                            </span>
                            <span>{starter.label}</span>
                          </button>
                        ))}
                      </div>
                      {showOrderPicker && chat.customer ? (
                        <div className="space-y-2 rounded-2xl border border-primary/20 bg-surface-container-lowest p-3.5 shadow-raised">
                          <div className="flex items-center justify-between gap-2">
                            <p className="inline-flex items-center gap-1.5 text-caption font-semibold text-on-surface">
                              <PackageCheckIcon className="text-primary" size={15} />
                              Which order do you need help with?
                            </p>
                            <button
                              aria-label="Close order picker"
                              className="text-caption text-on-surface-variant hover:text-on-surface"
                              onClick={() => setShowOrderPicker(false)}
                              type="button"
                            >
                              Hide
                            </button>
                          </div>
                          {chat.ordersLoading ? (
                            <p className="py-2 text-caption text-on-surface-variant">
                              Loading your recent orders…
                            </p>
                          ) : chat.orders.length ? (
                            <div className="space-y-1.5">
                              {chat.orders.map((order) => (
                                <button
                                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-container-low px-3 py-2.5 text-left transition-colors duration-150 hover:border-primary/40 hover:bg-primary-subtle/50"
                                  key={order.id}
                                  onClick={() => {
                                    void chat.attachOrderContext(order.id).catch(() => {});
                                    seedIdRef.current += 1;
                                    setDraftSeed({
                                      id: seedIdRef.current,
                                      text: `Hi, I need an update on order #${order.orderNumber}.`,
                                    });
                                    setShowOrderPicker(false);
                                  }}
                                  type="button"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-mono text-body-sm font-semibold text-on-surface tabular-nums">
                                      #{order.orderNumber}
                                    </p>
                                    <p className="text-label-sm capitalize text-on-surface-variant">
                                      {order.status.toLowerCase().replaceAll('_', ' ')} ·{' '}
                                      {order.deliveryStatus.toLowerCase().replaceAll('_', ' ')}
                                    </p>
                                  </div>
                                  <span className="shrink-0 font-mono text-body-sm font-semibold text-on-surface tabular-nums">
                                    {order.currency === 'BDT' ? '৳' : `${order.currency} `}
                                    {Number(order.totalAmount).toLocaleString('en-BD')}
                                  </span>
                                </button>
                              ))}
                            </div>
                          ) : (
                            <p className="py-1 text-caption text-on-surface-variant">
                              No orders found on this account yet. You can still message us below.
                            </p>
                          )}
                        </div>
                      ) : null}
                      {showGuestSignInHint && !chat.customer ? (
                        <a
                          className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary-subtle/50 px-3 py-2.5 text-caption text-on-surface transition-colors duration-150 hover:bg-primary-subtle/80"
                          href={signInHref}
                        >
                          <span>
                            Have an account? <strong className="font-semibold text-primary">Sign in</strong>{' '}
                            to pick your order directly.
                          </span>
                          <ChevronRightIcon className="shrink-0 text-primary" size={14} />
                        </a>
                      ) : null}
                    </div>
                  ) : null}

                  {chat.customer ? (
                    <div className="flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary-subtle/50 px-4 py-3 text-body-sm text-on-surface">
                      <VerifiedIcon className="mt-0.5 shrink-0 text-primary" size={18} />
                      <div className="min-w-0">
                        <p className="font-sans text-body-sm font-semibold leading-snug">
                          Signed in as {chat.customer.firstName}
                        </p>
                        <p className="mt-0.5 font-sans text-caption font-normal leading-snug text-on-surface-variant">
                          This chat is linked to your account for faster order help and history
                          across devices.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <ContactForm onSave={chat.saveContact} saved={chat.contactSaved} />
                  )}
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

            <AnimatePresence initial={false}>
              {chat.staffTyping ? (
                <m.div
                  animate={{ opacity: 1, y: 0 }}
                  aria-live="polite"
                  className="flex shrink-0 items-center gap-2 border-t border-border-subtle bg-surface-container-low/70 px-4 py-1.5 text-caption text-on-surface-variant"
                  exit={{ opacity: 0, y: 4 }}
                  initial={{ opacity: 0, y: 4 }}
                  key="staff-typing-indicator"
                  transition={{ duration: 0.14, ease: MAEVELLE_EASE }}
                >
                  <span className="inline-flex items-center gap-1" aria-hidden="true">
                    {[0, 1, 2].map((index) => (
                      <m.span
                        animate={{ y: [0, -3.5, 0], opacity: [0.45, 1, 0.45] }}
                        className="size-1.5 rounded-full bg-primary"
                        key={index}
                        transition={{
                          duration: 0.9,
                          repeat: Infinity,
                          delay: index * 0.14,
                          ease: 'easeInOut',
                        }}
                      />
                    ))}
                  </span>
                  <span>{agentName ? `${agentName} is typing…` : 'Support is typing…'}</span>
                </m.div>
              ) : null}
            </AnimatePresence>

            {status === 'RESOLVED' ? (
              <div className="shrink-0 space-y-3 border-t border-border-subtle bg-surface-container-lowest px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-4 text-center md:rounded-b-3xl md:pb-4">
                <AnimatePresence initial={false} mode="wait">
                  {chat.conversation?.feedback ? (
                    <m.p
                      animate={{ opacity: 1, scale: 1 }}
                      className="inline-flex items-center justify-center gap-1.5 text-caption font-medium text-success"
                      initial={{ opacity: 0, scale: 0.92 }}
                      key="csat-saved-resolved"
                      transition={MAEVELLE_INDICATOR_SPRING}
                    >
                      <CheckCircleIcon size={15} /> Thanks for your feedback!
                    </m.p>
                  ) : (
                    <m.div
                      animate={{ opacity: 1 }}
                      className="space-y-2"
                      exit={{ opacity: 0 }}
                      initial={{ opacity: 0 }}
                      key="csat-prompt-resolved"
                      transition={{ duration: 0.14 }}
                    >
                      <p className="text-caption font-medium text-on-surface-variant">
                        Was this conversation helpful?
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        {(
                          [
                            { value: 'HELPFUL', label: 'Yes, helpful' },
                            { value: 'NEEDS_FOLLOW_UP', label: 'Needs follow-up' },
                            { value: 'UNHELPFUL', label: 'Not helpful' },
                          ] as const
                        ).map((option) => (
                          <m.button
                            className="min-h-8 rounded-full border border-border-subtle bg-surface-container-low px-3 py-1 text-caption font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:bg-primary-subtle/60 disabled:opacity-50"
                            disabled={feedbackBusy}
                            key={option.value}
                            onClick={() => {
                              setFeedbackBusy(true);
                              void chat
                                .submitFeedback(option.value)
                                .catch(() => {})
                                .finally(() => setFeedbackBusy(false));
                            }}
                            transition={MAEVELLE_INDICATOR_SPRING}
                            type="button"
                            whileTap={{ scale: 0.94 }}
                          >
                            {option.label}
                          </m.button>
                        ))}
                      </div>
                    </m.div>
                  )}
                </AnimatePresence>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button onClick={() => void chat.reopen()} size="sm">
                    Reopen conversation
                  </Button>
                  <Button
                    onClick={() => {
                      setView('history');
                      void chat.loadHistory(true);
                    }}
                    size="sm"
                    variant="outline"
                  >
                    History
                  </Button>
                </div>
              </div>
            ) : status === 'CLOSED' ? (
              <div className="shrink-0 space-y-3 border-t border-border-subtle bg-surface-container-lowest px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-4 text-center md:rounded-b-3xl md:pb-4">
                <AnimatePresence initial={false} mode="wait">
                  {chat.conversation?.feedback ? (
                    <m.p
                      animate={{ opacity: 1, scale: 1 }}
                      className="inline-flex items-center justify-center gap-1.5 text-caption font-medium text-success"
                      initial={{ opacity: 0, scale: 0.92 }}
                      key="csat-saved-closed"
                      transition={MAEVELLE_INDICATOR_SPRING}
                    >
                      <CheckCircleIcon size={15} /> Thanks for your feedback!
                    </m.p>
                  ) : (
                    <m.div
                      animate={{ opacity: 1 }}
                      className="space-y-2"
                      exit={{ opacity: 0 }}
                      initial={{ opacity: 0 }}
                      key="csat-prompt-closed"
                      transition={{ duration: 0.14 }}
                    >
                      <p className="text-caption font-medium text-on-surface-variant">
                        Was this conversation helpful?
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        {(
                          [
                            { value: 'HELPFUL', label: 'Yes, helpful' },
                            { value: 'NEEDS_FOLLOW_UP', label: 'Needs follow-up' },
                            { value: 'UNHELPFUL', label: 'Not helpful' },
                          ] as const
                        ).map((option) => (
                          <m.button
                            className="min-h-8 rounded-full border border-border-subtle bg-surface-container-low px-3 py-1 text-caption font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:bg-primary-subtle/60 disabled:opacity-50"
                            disabled={feedbackBusy}
                            key={option.value}
                            onClick={() => {
                              setFeedbackBusy(true);
                              void chat
                                .submitFeedback(option.value)
                                .catch(() => {})
                                .finally(() => setFeedbackBusy(false));
                            }}
                            transition={MAEVELLE_INDICATOR_SPRING}
                            type="button"
                            whileTap={{ scale: 0.94 }}
                          >
                            {option.label}
                          </m.button>
                        ))}
                      </div>
                    </m.div>
                  )}
                </AnimatePresence>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button onClick={() => void chat.startNew()} size="sm">
                    Start a new conversation
                  </Button>
                  <Button
                    onClick={() => {
                      setView('history');
                      void chat.loadHistory(true);
                    }}
                    size="sm"
                    variant="outline"
                  >
                    History
                  </Button>
                </div>
              </div>
            ) : (
              <Composer
                acceptsAttachments={chat.config?.capabilities.attachments === true}
                conversationId={chat.conversation?.id}
                disabled={!composerAvailable}
                draftSeed={draftSeed}
                maximumBytes={chat.config?.attachmentPolicy.maximumBytes ?? 5 * 1_048_576}
                maximumCount={chat.config?.attachmentPolicy.maximumCount ?? 5}
                maximumTextLength={chat.config?.capabilities.maximumTextLength ?? 10_000}
                onSend={chat.send}
                onTyping={chat.notifyTyping}
              />
            )}
          </m.div>
        ) : null}
        </AnimatePresence>

        <span aria-live="polite" className="sr-only">
          {chat.connection === 'connected'
            ? 'Live chat connected'
            : chat.connection === 'reconnecting'
              ? 'Live chat reconnecting'
              : ''}
        </span>
      </m.div>
    </>,
    document.body,
  );
}
