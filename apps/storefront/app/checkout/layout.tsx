import { StorefrontQueryProvider } from '@/lib/query/provider';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
};

export default function CheckoutLayout({ children }: { readonly children: React.ReactNode }) {
  return <StorefrontQueryProvider>{children}</StorefrontQueryProvider>;
}
