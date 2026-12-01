import type { Metadata } from 'next';
import { ShopperAccounts } from '@/components/customers/shopper-accounts';

export const metadata: Metadata = { title: 'Shopper accounts' };

export default function ShopperAccountsPage() {
  return <ShopperAccounts />;
}
