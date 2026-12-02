import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ordersPath, safeOrderHistoryReturn } from '@/features/account/account-routes';
import { OrderDetail } from '@/features/account/orders/order-detail';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';

const { index, follow } = storefrontSeoPolicy.SHOPPER_ACCOUNT;
export const metadata: Metadata = {
  title: 'Order details',
  robots: { index, follow },
  referrer: 'no-referrer',
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ from?: string; view?: string }>;
}) {
  const [{ orderId }, { from, view }] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(orderId)) notFound();
  return (
    <OrderDetail
      id={orderId}
      history={safeOrderHistoryReturn(from) ?? ordersPath}
      showPayment={view === 'payment'}
    />
  );
}
