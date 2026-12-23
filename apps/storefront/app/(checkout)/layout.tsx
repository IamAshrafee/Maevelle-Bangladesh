import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CheckoutShell } from '@/components/layout/checkout-shell';
import { loadPublicStorefrontContext } from '@/lib/api/server/catalog';

export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
};

export default async function CheckoutGroupLayout({
  children,
}: {
  readonly children: ReactNode;
}) {
  const context = await loadPublicStorefrontContext().catch(() => null);
  return <CheckoutShell storeName={context?.storeName ?? 'Maevelle'}>{children}</CheckoutShell>;
}
