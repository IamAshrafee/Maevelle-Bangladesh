'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';
import { ChatCheckIcon } from '@/components/ui/icons';
import { useChatLauncherPosition } from './use-chat-launcher-position';

import {
  currentChatPageContext,
  subscribeToChatContext,
  subscribeToSupportOpen,
} from './page-context';

const ChatPanel = dynamic(() => import('./chat-panel').then((module) => module.ChatPanel), {
  loading: () => null,
  ssr: false,
});

export function StorefrontChat() {
  const launcher = useChatLauncherPosition();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [unread, setUnread] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);
  const [supportRequest, setSupportRequest] = useState<{ orderId?: string } | null>(null);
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
      {/* On phones, keep the tab above the bottom dock when vertical space is tight. */}
      <Button
        ref={launcher.elementRef}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-describedby="chat-launcher-move-hint"
        aria-label={unread ? `Open support chat, ${unread} unread messages` : 'Open support chat'}
        className="fixed right-[env(safe-area-inset-right,0px)] top-[clamp(max(0.75rem,env(safe-area-inset-top)),calc(50dvh-3.75rem),calc(100dvh-var(--storefront-bottom-clearance,0px)-8rem))] z-30 w-12 touch-none select-none flex-col gap-1.5 rounded-r-none px-0 py-3 shadow-floating sm:top-[max(4rem,calc(50dvh-3.75rem),env(safe-area-inset-top))]"
        style={{
          touchAction: 'none',
          ...(launcher.position
            ? {
                left: launcher.position.x,
                top: launcher.position.y,
                right: 'auto',
                cursor: launcher.dragging ? 'grabbing' : 'grab',
              }
            : {}),
        }}
        onPointerDown={launcher.onPointerDown}
        onPointerMove={launcher.onPointerMove}
        onPointerUp={launcher.finishPointer}
        onPointerCancel={launcher.finishPointer}
        onKeyDown={launcher.onKeyDown}
        onClick={(event) => {
          if (launcher.suppressClick.current) {
            launcher.suppressClick.current = false;
            return;
          }
          event.currentTarget.focus({ preventScroll: true });
          setLoaded(true);
          setOpen(true);
        }}
      >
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
      <span id="chat-launcher-move-hint" className="sr-only">
        Press and hold to move the chat button, or use the arrow keys.
      </span>
    </>
  );
}
