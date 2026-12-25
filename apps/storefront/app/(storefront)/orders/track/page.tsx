import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Container } from '@/components/layout/container';
import { OrderTrackView } from '@/features/orders/components/order-track-view';

export const metadata: Metadata = {
  title: 'Track your order',
  description:
    'Enter your order number and phone number to view live fulfillment, courier tracking, and order details.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

function OrderTrackFallback() {
  return (
    <main className="min-h-[68vh] w-full bg-surface pb-24 pt-6 sm:pt-10">
      <Container>
        <div className="mx-auto max-w-xl space-y-4">
          <div className="h-6 w-32 rounded-full bg-surface-container-high" />
          <div className="h-10 w-64 rounded-lg bg-surface-container-high" />
          <div className="h-72 w-full rounded-2xl border border-border-subtle bg-surface-container-lowest p-6" />
        </div>
      </Container>
    </main>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense fallback={<OrderTrackFallback />}>
      <OrderTrackView />
    </Suspense>
  );
}
