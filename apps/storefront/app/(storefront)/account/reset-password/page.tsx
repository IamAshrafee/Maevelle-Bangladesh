import type { Metadata } from 'next';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';
import { ShopperEmailLink } from '@/features/account/shopper-email-link';

export const metadata: Metadata = {
  title: 'Reset your password',
  robots: {
    index: storefrontSeoPolicy.SHOPPER_ACCOUNT.index,
    follow: storefrontSeoPolicy.SHOPPER_ACCOUNT.follow,
  },
  referrer: 'no-referrer',
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; request?: string }>;
}) {
  const { error, request } = await searchParams;
  return <ShopperEmailLink mode="reset" request={request} invalid={error === 'invalid-link'} />;
}
