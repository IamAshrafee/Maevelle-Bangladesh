'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { cx } from '@/components/ui/classnames';
import { ArrowDownIcon, ArrowUpIcon, ChatCheckIcon } from '@/components/ui/icons';
import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';
import { useChatUnread } from './use-chat-unread';
import { cleanChatSendJournal } from './send-journal';
import { clearAllChatDrafts, playSubtleChatChime, readChatSoundEnabled } from './chat-helpers';
import {
  HOLD_FEEDBACK_DELAY_MS,
  HOLD_MS,
  useChatLauncherPosition,
} from './use-chat-launcher-position';

import {
  currentChatPageContext,
  subscribeToChatContext,
  subscribeToSupportOpen,
} from './page-context';

const ChatPanel = dynamic(() => import('./chat-panel').then((module) => module.ChatPanel), {
  loading: () => null,
  ssr: false,
});

const HOLD_FILL_MS = Math.max(120, HOLD_MS - HOLD_FEEDBACK_DELAY_MS);

function clearLocalChatCursors() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('maevelle:website-chat:')) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors in private/restricted browsers.
  }
}

const ChatUnreadContext = createContext(0);

export function useStorefrontChatUnread() {
  return useContext(ChatUnreadContext);
}

export function StorefrontChat({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { unread: unreadSnapshot, invalidate: onUnreadInvalidated } = useChatUnread();
  const unread = unreadSnapshot ?? 0;
  const [contextVersion, setContextVersion] = useState(0);
  const [supportRequest, setSupportRequest] = useState<{ orderId?: string } | null>(null);
  const [holdFilled, setHoldFilled] = useState(false);
  const previousUnreadRef = useRef<number | null>(null);

  const isCheckout = pathname === '/checkout' || Boolean(pathname?.startsWith('/checkout/'));
  const launcher = useChatLauncherPosition({ disabled: open || isCheckout });
  const isHolding = !open && launcher.phase === 'holding';
  const isDragging = !open && launcher.phase === 'dragging';

  // Tab-title nudge + optional subtle sound when a new staff reply arrives while closed/unfocused.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const isHidden = document.visibilityState === 'hidden';
    if (
      previousUnreadRef.current !== null &&
      unread > previousUnreadRef.current &&
      (!open || isHidden) &&
      readChatSoundEnabled()
    ) {
      playSubtleChatChime();
    }
    previousUnreadRef.current = unreadSnapshot;
  }, [open, unread, unreadSnapshot]);

  useEffect(() => {
    let decoration = '';
    const restoreTitle = () => {
      if (decoration && document.title.startsWith(decoration))
        document.title = document.title.slice(decoration.length);
      decoration = '';
    };
    const syncTitle = () => {
      restoreTitle();
      if (!unread || (open && document.visibilityState === 'visible')) return;
      decoration = `(${unread > 9 ? '9+' : unread}) `;
      document.title = decoration + document.title;
    };
    syncTitle();
    document.addEventListener('visibilitychange', syncTitle);
    return () => {
      document.removeEventListener('visibilitychange', syncTitle);
      restoreTitle();
    };
  }, [open, pathname, unread]);

  useEffect(() => {
    if (!isHolding) {
      setHoldFilled(false);
      return;
    }
    const frame = requestAnimationFrame(() => setHoldFilled(true));
    return () => cancelAnimationFrame(frame);
  }, [isHolding]);

  useEffect(
    () =>
      subscribeToSupportOpen((orderId) => {
        setSupportRequest(orderId ? { orderId } : {});
        setLoaded(true);
        setOpen(true);
      }),
    [],
  );
  useEffect(
    () =>
      subscribeShopperTransitions((phase, meta) => {
        setOpen(false);
        setLoaded(false);
        setSupportRequest(null);
        if (phase !== 'settled') return;
        clearLocalChatCursors();
        clearAllChatDrafts();
        void cleanChatSendJournal(true);
        if (meta?.signedOut) {
          // Revoke the server-side visitor session and clear the HttpOnly cookie
          // so shared-device users never inherit a signed-out shopper's chat.
          void fetch('/api/storefront/v1/chat/session', {
            method: 'DELETE',
            credentials: 'include',
            cache: 'no-store',
            keepalive: true,
          }).catch(() => {});
        }
      }),
    [],
  );

  const closeChat = useCallback(() => {
    setOpen(false);
    setSupportRequest(null);
  }, []);

  useEffect(() => subscribeToChatContext(() => setContextVersion((value) => value + 1)), []);
  const context = currentChatPageContext(pathname);
  const hideMobileLauncherOnAccount = Boolean(pathname?.startsWith('/account'));
  void contextVersion;

  return (
    <ChatUnreadContext.Provider value={unread}>
      {children}
      {loaded && (
        <ChatPanel
          context={context}
          supportRequest={supportRequest}
          onClose={closeChat}
          onUnreadInvalidated={onUnreadInvalidated}
          open={open}
        />
      )}

      {/* Subtle right-edge guide rail shown only while repositioning vertically. */}
      {isDragging && launcher.bounds ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed right-[env(safe-area-inset-right,0px)] z-[29] flex w-10 justify-end pr-0.5 print:hidden"
          style={{
            top: `${launcher.bounds.minY}px`,
            height: `${launcher.bounds.trackHeight}px`,
          }}
        >
          <span className="h-full w-0.5 rounded-full bg-primary/35" />
        </div>
      ) : null}

      {/* Default position sits in easy peripheral reach without blocking center content or the bottom dock.
          On mobile Account routes, the redundant floating tab yields to explicit in-page Help triggers
          so order cards, copy buttons, and address actions stay completely unobstructed. */}
      <div
        aria-hidden={open || undefined}
        className={cx(
          'group fixed right-[env(safe-area-inset-right,0px)] z-30 origin-right print:hidden',
          isCheckout ? 'hidden' : hideMobileLauncherOnAccount && 'hidden lg:block',
          launcher.y === null &&
            'top-[clamp(max(0.75rem,env(safe-area-inset-top)),56dvh,calc(100dvh-var(--storefront-bottom-clearance,0px)-7rem))] sm:top-[max(4rem,min(58dvh,calc(100dvh-9rem)),env(safe-area-inset-top))]',
          open
            ? 'pointer-events-none invisible translate-x-full opacity-0'
            : 'visible translate-x-0 opacity-100',
        )}
        data-chat-launcher-anchor
        data-storefront-chat=""
        data-drag-state={open ? 'hidden' : launcher.phase}
        style={{
          ...(launcher.y !== null ? { top: `${launcher.y}px` } : {}),
          transitionProperty: 'transform, opacity',
          transitionDuration: open ? '0ms' : '150ms',
          transitionTimingFunction: 'var(--ease-maevelle)',
        }}
      >
        {/* Minimal cue pill beside the tab while drag mode is active. */}
        {isDragging ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-full top-1/2 mr-2.5 flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-inverse-surface/92 px-3 py-1.5 text-label-sm font-medium text-inverse-on-surface shadow-modal backdrop-blur-sm"
          >
            <span className="flex flex-col items-center leading-none text-inverse-primary">
              <ArrowUpIcon size={10} />
              <ArrowDownIcon className="-mt-1" size={10} />
            </span>
            <span>Move up or down</span>
          </div>
        ) : !isHolding ? (
          /* Fine-pointer desktop hover/focus pill — stays hidden on touch devices. */
          <div
            aria-hidden="true"
            className={cx(
              'pointer-events-none absolute right-full top-1/2 mr-2.5 hidden -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-full border border-border/80 bg-surface-container-lowest/95 px-3 py-1.5 text-label-sm font-semibold text-primary opacity-0 shadow-floating backdrop-blur-md transition-[opacity,transform] duration-150 ease-maevelle',
              '[@media(hover:hover)_and_(pointer:fine)]:block',
              '[@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100',
              '[@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]:translate-x-0 [@media(hover:hover)_and_(pointer:fine)]:group-has-[:focus-visible]:opacity-100',
            )}
          >
            {unread ? `Chat · ${unread} unread` : 'Chat with us'}
          </div>
        ) : null}

        <button
          ref={launcher.elementRef}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-describedby="chat-launcher-move-hint"
          aria-label={unread ? `Open support chat, ${unread} unread messages` : 'Open support chat'}
          tabIndex={open ? -1 : undefined}
          type="button"
          className={cx(
            'relative flex w-[38px] sm:w-10 select-none flex-col items-center justify-center gap-1.5 rounded-l-2xl rounded-r-none border border-r-0 border-white/20 bg-primary pt-2.5 pb-3 pl-0.5 text-on-primary ring-1 ring-surface-container-lowest/80',
            // Generous invisible touch hit area without widening the visual edge tab.
            "before:absolute before:-inset-y-1 before:-left-2 before:right-0 before:content-['']",
            'transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-maevelle',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            isDragging
              ? 'bg-primary-hover shadow-modal ring-2 ring-primary-fixed'
              : isHolding
                ? 'bg-primary-hover shadow-floating ring-2 ring-white/75'
                : 'shadow-floating hover:bg-primary-hover hover:shadow-modal',
          )}
          style={{
            touchAction: 'none',
            WebkitTouchCallout: 'none',
            WebkitUserSelect: 'none',
            userSelect: 'none',
            transformOrigin: 'right center',
            transform: isDragging ? 'scale(1.04)' : isHolding ? 'scale(0.97)' : 'scale(1)',
            cursor: isDragging ? 'ns-resize' : isHolding ? 'grabbing' : 'pointer',
          }}
          onPointerDown={launcher.onPointerDown}
          onPointerMove={launcher.onPointerMove}
          onPointerUp={launcher.finishPointer}
          onPointerCancel={launcher.finishPointer}
          onKeyDown={launcher.onKeyDown}
          onContextMenu={launcher.onContextMenu}
          onDragStart={launcher.onDragStart}
          onClick={(event) => {
            if (open) return;
            if (launcher.shouldSuppressClick()) return;
            event.currentTarget.focus({ preventScroll: true });
            setLoaded(true);
            setOpen(true);
          }}
        >
          {/* Delicate inner hold-progress hairline along the left edge. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-l-2xl"
          >
            <span
              className={cx(
                'block h-full w-[2.5px] origin-bottom bg-white/85',
                isDragging ? 'opacity-100' : isHolding ? 'opacity-90' : 'opacity-0',
              )}
              style={{
                transform: isDragging || holdFilled ? 'scaleY(1)' : 'scaleY(0)',
                transitionProperty: 'transform, opacity',
                transitionDuration: isHolding ? `${HOLD_FILL_MS}ms, 80ms` : '120ms, 120ms',
                transitionTimingFunction: isHolding ? 'linear, ease-out' : 'ease-out, ease-out',
              }}
            />
          </span>

          {/* Subtle single grip handle for vertical repositioning. */}
          <span
            aria-hidden="true"
            className={cx(
              'h-[2px] rounded-full transition-[background-color,width,opacity] duration-150 ease-maevelle',
              isDragging || isHolding
                ? 'w-3.5 bg-white opacity-100'
                : 'w-3 bg-white/45 opacity-90 group-hover:w-3.5 group-hover:bg-white/80 group-hover:opacity-100',
            )}
          />

          {/* Soft circular icon well gives the compact tab clear visual identity as live support. */}
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-full bg-white/15 text-on-primary transition-[background-color,transform] duration-150 ease-maevelle group-hover:scale-105 group-hover:bg-white/22"
          >
            <ChatCheckIcon size={16} />
          </span>

          <span className="text-caption font-semibold leading-none tracking-[0.04em] text-on-primary [writing-mode:vertical-rl]">
            Chat
          </span>

          {unread ? (
            <span
              aria-hidden="true"
              className="absolute -start-2 -top-2 grid min-h-5 min-w-5 place-items-center rounded-full bg-surface-container-lowest px-1 text-label-sm font-bold leading-none text-primary tabular-nums shadow-xs ring-2 ring-primary"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          ) : null}
        </button>
      </div>

      <span id="chat-launcher-move-hint" className="sr-only">
        Press and hold to slide the chat button up or down along the right edge, or use the Up and
        Down arrow keys.
      </span>
      <span aria-live="polite" className="sr-only">
        {launcher.announcement}
      </span>
    </ChatUnreadContext.Provider>
  );
}
