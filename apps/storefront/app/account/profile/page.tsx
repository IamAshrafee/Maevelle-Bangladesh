import type { Metadata } from 'next';
import { ShopperProfilePage } from '@/features/account/profile/shopper-profile-page';

export const metadata: Metadata = {
  title: 'Profile & Security',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string }>;
}) {
  return <ShopperProfilePage passwordUpdated={(await searchParams).updated === 'password'} />;
}
