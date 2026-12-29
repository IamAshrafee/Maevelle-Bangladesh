import Link from 'next/link';
import { reportMissingPage } from '@/lib/security/report-missing';
import { StatePageCard } from '@/components/layout/state-page-card';
import { SearchIcon } from '@/components/ui/icons';
import {
  catalogPillLinkStyle,
  catalogPrimaryPillLinkStyle,
} from '@/features/catalog/components/listing-layout';

export default async function NotFound() {
  await reportMissingPage();
  return (
    <StatePageCard
      actions={
        <>
          <Link className={catalogPrimaryPillLinkStyle} href="/categories" prefetch={false}>
            Browse categories
          </Link>
          <Link className={catalogPillLinkStyle} href="/shop" prefetch={false}>
            Explore catalog
          </Link>
          <Link className={catalogPillLinkStyle} href="/contact" prefetch={false}>
            Contact Us
          </Link>
        </>
      }
      description="The product, collection, or page you were looking for does not exist or is no longer available."
      eyebrow="404 · Not found"
      icon={<SearchIcon size={24} />}
      title="This page has moved on"
      tone="brand"
    />
  );
}
