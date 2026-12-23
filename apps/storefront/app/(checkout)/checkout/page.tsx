import { CheckoutReview } from '@/features/checkout/components/checkout-review';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return <CheckoutReview />;
}
