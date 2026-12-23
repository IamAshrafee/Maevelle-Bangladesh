'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChatCheckIcon } from '@/components/ui/icons';
import { currentChatPageContext, subscribeToSupportOpen } from '@/features/chat/page-context';

const ChatPanel = dynamic(
  () => import('@/features/chat/chat-panel').then((module) => module.ChatPanel),
  { loading: () => null, ssr: false },
);

/** Calm footer trigger for Live Chat inside Checkout without a distracting floating edge tab. */
export function CheckoutSupportLink() {
  const pathname = usePathname() ?? '/checkout';
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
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

  const handleClose = useCallback(() => {
    setOpen(false);
    setSupportRequest(null);
  }, []);

  const handleUnread = useCallback((count: number) => setUnread(count), []);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setLoaded(true);
          setOpen(true);
        }}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-full font-medium text-primary transition-colors duration-150 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <ChatCheckIcon aria-hidden="true" size={14} />
        <span>{unread > 0 ? `Live chat (${unread})` : 'Need help? Live chat'}</span>
      </button>
      {loaded && (
        <ChatPanel
          context={currentChatPageContext(pathname)}
          supportRequest={supportRequest}
          onClose={handleClose}
          onUnreadChange={handleUnread}
          open={open}
        />
      )}
    </>
  );
}
