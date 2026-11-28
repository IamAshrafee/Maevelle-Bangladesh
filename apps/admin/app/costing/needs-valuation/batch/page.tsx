import { ValuationBatch } from '@/components/supply/inventory-valuation/valuation-batch';

export default async function ValuationBatchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const ids = typeof params.positions === 'string' ? params.positions.split(',') : [];
  const positions = [...new Set(ids)]
    .filter((id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    .slice(0, 50);
  const step =
    typeof params.step === 'string' && /^\d{1,3}$/.test(params.step) ? Number(params.step) : 0;
  return <ValuationBatch positions={positions} step={step} />;
}
