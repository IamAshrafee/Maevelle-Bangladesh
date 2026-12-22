'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { ArrowDownIcon, ArrowUpIcon, ChatCheckIcon } from '@/components/ui/icons';
import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';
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

export function StorefrontChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [unread, setUnread] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);
  const [supportRequest, setSupportRequest] = useState<{ orderId?: string } | null>(null);
  const [holdFilled, setHoldFilled] = useState(false);

  const launcher = useChatLauncherPosition({ disabled: open });
  const isHolding = !open && launcher.phase === 'holding';
  const isDragging = !open && launcher.phase === 'dragging';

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
      subscribeShopperTransitions(() => {
        setOpen(false);
        setLoaded(false);
        setSupportRequest(null);
        setUnread(0);
      }),
    [],
  );

  const closeChat = useCallback(() => {
    setOpen(false);
    setSupportRequest(null);
  }, []);
  const onUnreadChange = useCallback((count: number) => setUnread(count), []);

  useEffect(() => subscribeToChatContext(() => setContextVersion((value) => value + 1)), []);
  const context = currentChatPageContext(pathname);
  void contextVersion;

  return (
    <>
      {loaded && (
        <ChatPanel
          context={context}
          supportRequest={supportRequest}
          onClose={closeChat}
          onUnreadChange={onUnreadChange}
          open={open}
        />
      )}

      {/* Subtle right-edge guide rail shown only while sliding the tab vertically. */}
      {isDragging && launcher.bounds ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed right-[env(safe-area-inset-right,0px)] z-[29] flex w-12 justify-end pr-0.5"
          style={{
            top: `${launcher.bounds.minY}px`,
            height: `${launcher.bounds.trackHeight}px`,
          }}
        >
          <span className="h-full w-1 rounded-full bg-primary/25 ring-1 ring-primary/15" />
        </div>
      ) : null}

      {/* On phones, keep the default tab above the bottom dock when vertical space is tight. */}
      <div
        aria-hidden={open || undefined}
        className={cx(
          'fixed right-[env(safe-area-inset-right,0px)] z-30 origin-right',
          launcher.y === null &&
            'top-[clamp(max(0.75rem,env(safe-area-inset-top)),calc(50dvh-3.75rem),calc(100dvh-var(--storefront-bottom-clearance,0px)-8rem))] sm:top-[max(4rem,calc(50dvh-3.75rem),env(safe-area-inset-top))]',
          open
            ? 'pointer-events-none invisible translate-x-full opacity-0'
            : 'visible translate-x-0 opacity-100',
        )}
        data-chat-launcher-anchor
        data-drag-state={open ? 'hidden' : launcher.phase}
        style={{
          ...(launcher.y !== null ? { top: `${launcher.y}px` } : {}),
          transitionProperty: 'transform, opacity',
          transitionDuration: open ? '0ms' : '150ms',
          transitionTimingFunction: 'var(--ease-maevelle)',
        }}
      >
        {/* High-contrast cue pill beside the tab while drag mode is active. */}
        {isDragging ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-full top-1/2 mr-2.5 flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-inverse-surface px-3 py-1.5 text-label-sm font-semibold text-inverse-on-surface shadow-modal"
          >
            <span className="flex flex-col items-center leading-none text-inverse-primary">
              <ArrowUpIcon size={11} />
              <ArrowDownIcon className="-mt-1" size={11} />
            </span>
            <span>Slide up or down</span>
          </div>
        ) : null}

        <Button
          ref={launcher.elementRef}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-describedby="chat-launcher-move-hint"
          aria-label={unread ? `Open support chat, ${unread} unread messages` : 'Open support chat'}
          tabIndex={open ? -1 : undefined}
          title="Click to chat · Hold to move up or down"
          className={cx(
            'relative w-12 select-none flex-col gap-1.5 rounded-r-none border-r-0 px-0 py-3',
            isDragging
              ? 'shadow-modal ring-2 ring-primary-fixed'
              : isHolding
                ? 'shadow-floating ring-2 ring-white/50'
                : 'shadow-floating',
          )}
          style={{
            touchAction: 'none',
            WebkitTouchCallout: 'none',
            WebkitUserSelect: 'none',
            userSelect: 'none',
            transformOrigin: 'right center',
            transform: isDragging ? 'scale(1.06)' : isHolding ? 'scale(0.97)' : 'scale(1)',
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
          {/* Inner hold-progress fill along the left edge so users feel press-and-hold engaging. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-l-xl"
          >
            <span
              className={cx(
                'block h-full w-1 origin-bottom bg-white/85',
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

          {/* Subtle vertical-drag grip indicator at the top of the tab. */}
          <span
            aria-hidden="true"
            className={cx(
              'flex flex-col items-center gap-0.5 transition-opacity duration-150',
              isDragging || isHolding ? 'opacity-100' : 'opacity-65',
            )}
          >
            <span className="h-0.5 w-3.5 rounded-full bg-white" />
            <span className="h-0.5 w-3.5 rounded-full bg-white" />
          </span>

          <ChatCheckIcon size={20} />
          <span className="[writing-mode:vertical-rl]">Chat with us</span>
          {unread ? (
            <span
              aria-hidden="true"
              className="absolute -start-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-surface-container-lowest px-1 font-mono text-label-sm font-bold text-primary tabular-nums ring-1 ring-primary"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          ) : null}
        </Button>
      </div>

      <span id="chat-launcher-move-hint" className="sr-only">
        Press and hold to slide the chat button up or down along the right edge, or use the Up and
        Down arrow keys.
      </span>
      <span aria-live="polite" className="sr-only">
        {launcher.announcement}
      </span>
    </>
  );
}
