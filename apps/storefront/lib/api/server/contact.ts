import 'server-only';

import type { PublicContactPageDto } from '@maevelle/contracts';
import { requestStorefrontApi } from '@/lib/api/server/http';

export async function loadPublicContactPage(): Promise<PublicContactPageDto> {
  return requestStorefrontApi<PublicContactPageDto>('/storefront/v1/contact', {
    cache: 'no-store',
  });
}
