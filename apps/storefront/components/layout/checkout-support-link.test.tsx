import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import { subscribeToSupportOpen } from '@/features/chat/page-context';
import { CheckoutSupportLink } from './checkout-support-link';

vi.mock('@/features/chat/chat-root', () => ({ useStorefrontChatUnread: () => 2 }));

it('opens the shared chat from Checkout and shows its unread count', () => {
  vi.stubGlobal('window', new EventTarget());
  const open = vi.fn();
  const unsubscribe = subscribeToSupportOpen(open);
  try {
    expect(renderToStaticMarkup(<CheckoutSupportLink />)).toContain('Live chat (2)');
    const button = CheckoutSupportLink() as ReactElement<{ onClick: () => void }>;
    button.props.onClick();
    expect(open).toHaveBeenCalledOnce();
  } finally {
    unsubscribe();
    vi.unstubAllGlobals();
  }
});
