import type { Metadata } from 'next';
import { AccountAddresses } from '@/features/account/addresses/account-addresses';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';

const { index, follow } = storefrontSeoPolicy.SHOPPER_ACCOUNT;
export const metadata: Metadata = {
  title: 'Saved Addresses',
  robots: { index, follow },
  referrer: 'no-referrer',
};

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  return <AccountAddresses openEditor={view === 'add'} />;
}
