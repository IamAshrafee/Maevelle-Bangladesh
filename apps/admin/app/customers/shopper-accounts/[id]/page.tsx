import Link from 'next/link';
import { AdminPage, PageHeader, PageTitle } from '@/components/ui/page-shell';
import { CustomerAccountCard } from '@/components/customers/customer-account-card';

export default async function ShopperDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <AdminPage>
      <PageHeader>
        <PageTitle>Shopper account</PageTitle>
        <Link href="/customers/shopper-accounts" className="text-sm underline">
          Back to Shopper Accounts
        </Link>
      </PageHeader>
      <CustomerAccountCard shopperId={id} />
    </AdminPage>
  );
}
