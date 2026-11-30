'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { ChatCheckIcon } from '@/components/ui/icons';

import { currentChatPageContext, subscribeToChatContext } from './page-context';

const ChatPanel = dynamic(() => import('./chat-panel').then((module) => module.ChatPanel), {
  loading: () => null,
  ssr: false,
});

export function StorefrontChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [unread, setUnread] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);
  const closeChat = useCallback(() => setOpen(false), []);
  const onUnreadChange = useCallback((count: number) => setUnread(count), []);

  useEffect(() => subscribeToChatContext(() => setContextVersion((value) => value + 1)), []);
  const context = currentChatPageContext(pathname);
  void contextVersion;

  return (
    <>
      {loaded && (
        <ChatPanel
          context={context}
          onClose={closeChat}
          onUnreadChange={onUnreadChange}
          open={open}
        />
      )}
      <button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread ? `Open support chat, ${unread} unread messages` : 'Open support chat'}
        className="pointer-events-auto relative flex min-h-12 items-center gap-2 rounded-full bg-primary px-4 text-label-md font-semibold text-on-primary shadow-floating transition-[background-color,transform,box-shadow] duration-150 hover:bg-primary-hover active:scale-98 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 min-[35rem]:col-start-2 min-[35rem]:row-start-1 min-[35rem]:justify-self-end [@media(max-height:26rem)_and_(orientation:landscape)]:size-12 [@media(max-height:26rem)_and_(orientation:landscape)]:justify-center [@media(max-height:26rem)_and_(orientation:landscape)]:px-0"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setLoaded(true);
          setOpen(true);
        }}
        type="button"
      >
        <ChatCheckIcon size={22} />
        <span className="[@media(max-height:26rem)_and_(orientation:landscape)]:sr-only">
          Chat with us
        </span>
        {unread ? (
          <span
            aria-hidden="true"
            className="grid size-6 place-items-center rounded-full bg-white font-mono text-label-sm font-bold text-primary tabular-nums shadow-xs [@media(max-height:26rem)_and_(orientation:landscape)]:absolute [@media(max-height:26rem)_and_(orientation:landscape)]:-top-1 [@media(max-height:26rem)_and_(orientation:landscape)]:-right-1"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
    </>
  );
}
