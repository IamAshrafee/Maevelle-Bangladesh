'use client';

import { ChatCheckIcon } from '@/components/ui/icons';
import { useStorefrontChatUnread } from '@/features/chat/chat-root';
import { openStorefrontChat } from '@/features/chat/page-context';

export function CheckoutSupportLink() {
  const unread = useStorefrontChatUnread();

  return (
    <button
      aria-haspopup="dialog"
      className="inline-flex min-h-10 items-center gap-1.5 rounded-full font-medium text-primary transition-colors duration-150 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      onClick={() => openStorefrontChat()}
      type="button"
    >
      <ChatCheckIcon aria-hidden="true" size={14} />
      <span>{unread > 0 ? `Live chat (${unread})` : 'Need help? Live chat'}</span>
    </button>
  );
}
