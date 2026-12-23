import type { Metadata } from 'next';
import Link from 'next/link';
import { StatePageCard } from '@/components/layout/state-page-card';
import { LockIcon } from '@/components/ui/icons';
import {
  catalogPillLinkStyle,
  catalogPrimaryPillLinkStyle,
  catalogQuietLinkStyle,
} from '@/features/catalog/components/listing-layout';

export const metadata: Metadata = {
  title: 'Order help and tracking',
  robots: { index: false, follow: false },
};

export default function TrackOrderPage() {
  return (
    <StatePageCard
      actions={
        <>
          <Link className={catalogPrimaryPillLinkStyle} href="/account/orders" prefetch={false}>
            View My Orders
          </Link>
          <Link className={catalogPillLinkStyle} href="/orders/confirmation" prefetch={false}>
            Check guest receipt
          </Link>
        </>
      }
      description="To protect your privacy, an order number and phone number alone cannot unlock private order details. Signed-in shoppers can view live status in My Orders, or use the secure link provided with your guest order."
      eyebrow="Order access"
      icon={<LockIcon size={24} />}
      meta={
        <Link className={catalogQuietLinkStyle} href="/cart" prefetch={false}>
          Return to your bag
        </Link>
      }
      title="Access your order securely"
      tone="brand"
    />
  );
}
