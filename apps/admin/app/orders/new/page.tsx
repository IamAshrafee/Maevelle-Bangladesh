import { Suspense } from 'react';
import { ManualOrderForm } from '@/components/orders/manual-order-form';
import { PageHeader, PageSkeleton } from '@/components/ui/page-shell';
import { FormWorkspace } from '@/components/workspaces/form-workspace';

export const metadata = {
  title: 'Create Manual Order | Maevelle',
};

export default function CreateManualOrderPage() {
  return (
    <FormWorkspace
      widthVariant="wide"
      header={
        <PageHeader
          breadcrumbs={[
            { label: 'Orders', href: '/orders' },
            { label: 'New Manual Order', current: true },
          ]}
          eyebrow="Orders Workspace"
          title="Create Manual Order"
          description="Capture phone or social orders with live customer matching, warehouse stock visibility, editable pricing, stacked discounts, and storefront-parity delivery areas."
        />
      }
    >
      <Suspense fallback={<PageSkeleton variant="form" widthVariant="wide" />}>
        <ManualOrderForm />
      </Suspense>
    </FormWorkspace>
  );
}
