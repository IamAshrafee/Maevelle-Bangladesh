import { HeaderClientShell } from '@/components/layout/header-client-shell';
import { loadPublicCategories, loadPublicStorefrontContext } from '@/lib/api/server/catalog';

export async function StorefrontHeader() {
  const [context, categories] = await Promise.all([
    loadPublicStorefrontContext().catch(() => null),
    loadPublicCategories().catch(() => []),
  ]);

  return (
    <HeaderClientShell
      announcement={context?.announcement}
      categories={categories}
      storeName={context?.storeName ?? 'Maevelle'}
    />
  );
}
