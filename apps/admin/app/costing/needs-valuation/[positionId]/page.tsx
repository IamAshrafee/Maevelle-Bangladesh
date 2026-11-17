import { ValuationPosition } from '@/components/supply/inventory-valuation/valuation-position';

export default async function ValuationPositionPage({
  params,
  searchParams,
}: {
  params: Promise<{ positionId: string }>;
  searchParams: Promise<{ queue?: string | string[] }>;
}) {
  const [{ positionId }, { queue }] = await Promise.all([params, searchParams]);
  const query = typeof queue === 'string' ? new URLSearchParams(queue).toString() : '';
  return <ValuationPosition positionId={positionId} queueQuery={query} />;
}
