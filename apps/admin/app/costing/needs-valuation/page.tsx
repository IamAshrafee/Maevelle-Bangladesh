import { ValuationQueue } from '@/components/supply/inventory-valuation/valuation-queue';

export default async function NeedsValuationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const filters = Object.fromEntries(
    [
      'search',
      'condition',
      'inventoryItemId',
      'locationId',
      'page',
      'historical',
      'awaitingFinanceReview',
    ].flatMap((key) => {
      const value = query[key];
      return typeof value === 'string' && value ? [[key, value]] : [];
    }),
  );
  return <ValuationQueue query={new URLSearchParams(filters).toString()} />;
}
