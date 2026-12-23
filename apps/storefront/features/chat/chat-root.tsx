'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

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
const SCROLL_QUIET_RESTORE_MS = 480;

export function StorefrontChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [unread, setUnread] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);
  const [supportRequest, setSupportRequest] = useState<{ orderId?: string } | null>(null);
  const [holdFilled, setHoldFilled] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  const launcher = useChatLauncherPosition({ disabled: open });
  const isHolding = !open && launcher.phase === 'holding';
  const isDragging = !open && launcher.phase === 'dragging';
  const isQuiet =
    !open && isScrolling && !isHolding && !isDragging && !isHovered && !isFocused && unread === 0;

  useEffect(() => {
    if (!isHolding) {
      setHoldFilled(false);
      return;
    }
    const frame = requestAnimationFrame(() => setHoldFilled(true));
    return () => cancelAnimationFrame(frame);
  }, [isHolding]);

  // Gently recede while the shopper scrolls so product photography stays unobstructed.
  useEffect(() => {
    if (open) {
      setIsScrolling(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      setIsScrolling((current) => (current ? current : true));
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        setIsScrolling(false);
      }, SCROLL_QUIET_RESTORE_MS);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (timer !== null) clearTimeout(timer);
    };
  }, [open]);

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

      {/* Whisper-thin right-edge guide rail shown only while repositioning vertically. */}
      {isDragging && launcher.bounds ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed right-[env(safe-area-inset-right,0px)] z-[29] flex w-10 justify-end pr-0.5"
          style={{
            top: `${launcher.bounds.minY}px`,
            height: `${launcher.bounds.trackHeight}px`,
          }}
        >
          <span className="h-full w-0.5 rounded-full bg-primary/30" />
        </div>
      ) : null}

      {/* Default position sits calmly in the lower-right thumb zone, clear of hero media and bottom dock. */}
      <div
        aria-hidden={open || undefined}
        className={cx(
          'group fixed right-[env(safe-area-inset-right,0px)] z-30 origin-right',
          launcher.y === null &&
            'top-[clamp(max(0.75rem,env(safe-area-inset-top)),64dvh,calc(100dvh-var(--storefront-bottom-clearance,0px)-6.5rem))] sm:top-[max(4rem,min(68dvh,calc(100dvh-10rem)),env(safe-area-inset-top))]',
          open
            ? 'pointer-events-none invisible translate-x-full opacity-0'
            : isQuiet
              ? 'visible opacity-55 motion-safe:translate-x-[3px]'
              : 'visible translate-x-0 opacity-100',
        )}
        data-chat-launcher-anchor
        data-drag-state={open ? 'hidden' : launcher.phase}
        style={{
          ...(launcher.y !== null ? { top: `${launcher.y}px` } : {}),
          transitionProperty: 'transform, opacity',
          transitionDuration: open ? '0ms' : isQuiet ? '240ms' : '160ms',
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
              'pointer-events-none absolute right-full top-1/2 mr-2 hidden -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-full border border-border/75 bg-surface-container-lowest/95 px-3 py-1.5 text-label-sm font-semibold text-on-surface opacity-0 shadow-raised backdrop-blur-md transition-[opacity,transform] duration-150 ease-maevelle',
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
            'relative flex w-[34px] sm:w-9 select-none flex-col items-center justify-center gap-1.5 rounded-l-2xl rounded-r-none border border-r-0 pt-2.5 pb-3 pl-[3px] pr-0.5 text-primary',
            // Generous invisible touch hit area without widening the visual edge tab.
            "before:absolute before:-inset-y-1.5 before:-left-2.5 before:right-0 before:content-['']",
            'transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-maevelle',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            '[@media_not_((prefers-reduced-transparency:reduce)_or_(prefers-contrast:more)_or_(forced-colors:active))]:supports-backdrop-filter:backdrop-blur-md',
            isDragging
              ? 'border-primary bg-surface-container-lowest shadow-modal ring-2 ring-primary/20'
              : isHolding
                ? 'border-primary/55 bg-surface-container-lowest shadow-floating ring-2 ring-primary/15'
                : unread
                  ? 'border-primary/45 bg-surface-container-lowest shadow-floating hover:border-primary/70'
                  : 'border-border/85 bg-surface-container-lowest shadow-raised hover:border-primary/45 hover:shadow-floating [@media_not_((prefers-reduced-transparency:reduce)_or_(prefers-contrast:more)_or_(forced-colors:active))]:supports-backdrop-filter:bg-surface-container-lowest/85 [@media_not_((prefers-reduced-transparency:reduce)_or_(prefers-contrast:more)_or_(forced-colors:active))]:supports-backdrop-filter:hover:bg-surface-container-lowest',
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
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setIsHovered(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setIsHovered(false);
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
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
                'block h-full w-[2.5px] origin-bottom bg-primary/80',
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

          {/* Whisper-quiet single grip indicator for vertical repositioning. */}
          <span
            aria-hidden="true"
            className={cx(
              'h-[2px] w-2.5 rounded-full transition-[background-color,width,opacity] duration-150 ease-maevelle',
              isDragging || isHolding
                ? 'w-3 bg-primary opacity-100'
                : 'bg-outline-variant/85 opacity-80 group-hover:w-3 group-hover:bg-primary/65 group-hover:opacity-100',
            )}
          />

          <ChatCheckIcon
            className="transition-transform duration-150 ease-maevelle group-hover:scale-105"
            size={17}
          />
          <span
            className={cx(
              'text-label-sm font-semibold leading-none tracking-[0.02em] transition-colors duration-150 ease-maevelle [writing-mode:vertical-rl]',
              unread || isDragging || isHolding
                ? 'text-primary'
                : 'text-on-surface-variant group-hover:text-primary',
            )}
          >
            Chat
          </span>
          {unread ? (
            <span
              aria-hidden="true"
              className="absolute -start-2.5 -top-2 grid min-h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-label-sm font-bold leading-none text-on-primary tabular-nums shadow-xs ring-2 ring-surface-container-lowest"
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
    </>
  );
}
