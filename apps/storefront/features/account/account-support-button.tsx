'use client';

import { Button } from '@/components/ui/button';
import { openStorefrontChat } from '@/features/chat/page-context';

export function AccountSupportButton({ orderId }: { orderId?: string }) {
  return (
    <Button type="button" variant="outline" onClick={() => openStorefrontChat(orderId)}>
      {orderId ? 'Get help with this order' : 'Get help with my account'}
    </Button>
  );
}
