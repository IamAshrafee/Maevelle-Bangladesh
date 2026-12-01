import type { Metadata } from 'next';
import { OrderList } from '@/features/account/orders/order-list';
import { orderStatusLabel } from '@/features/checkout/placement-labels';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';

const { index, follow } = storefrontSeoPolicy.SHOPPER_ACCOUNT;
export const metadata: Metadata = {
  title: 'My Orders',
  robots: { index, follow },
  referrer: 'no-referrer',
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string; status?: string }>;
}) {
  const { reference, status } = await searchParams;
  return (
    <OrderList
      reference={typeof reference === 'string' ? reference.trim().slice(0, 64) : ''}
      status={typeof status === 'string' && Object.hasOwn(orderStatusLabel, status) ? status : ''}
    />
  );
}
