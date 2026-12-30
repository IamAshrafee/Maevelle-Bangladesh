import { OrderWorkspace } from '@/components/orders/workspace/order-workspace';

export default async function OrderDetailPage({ params }: { readonly params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderWorkspace orderId={id} />;
}
