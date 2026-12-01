import { HeaderClientShell } from '@/components/layout/header-client-shell';
import { loadPublicCategories, loadPublicStorefrontContext } from '@/lib/api/server/catalog';
import { readPublishedAnnouncements } from './published-announcements';

export async function StorefrontHeader() {
  const [context, categories] = await Promise.all([
    loadPublicStorefrontContext().catch(() => null),
    loadPublicCategories().catch(() => []),
  ]);

  return (
    <HeaderClientShell
      announcements={readPublishedAnnouncements(context?.announcements)}
      categories={categories}
      organizationId={context?.organizationId}
      storeName={context?.storeName ?? 'Maevelle'}
    />
  );
}
