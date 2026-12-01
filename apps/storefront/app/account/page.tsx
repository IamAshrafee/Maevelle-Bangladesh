import type { Metadata } from 'next';
import { safeOrdersReturn } from '@/features/account/orders/order-api';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';
import { ShopperAccount } from '@/features/account/shopper-account';

export const metadata: Metadata = {
  title: 'Your account',
  description: 'Manage your Maevelle sign-in and account access.',
  robots: {
    index: storefrontSeoPolicy.SHOPPER_ACCOUNT.index,
    follow: storefrontSeoPolicy.SHOPPER_ACCOUNT.follow,
  },
  referrer: 'no-referrer',
};

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; returnTo?: string }>;
}) {
  const { view, returnTo } = await searchParams;
  return (
    <ShopperAccount
      returnTo={safeOrdersReturn(returnTo)}
      initialMode={view === 'forgot' || view === 'verification' ? view : 'sign-in'}
    />
  );
}
