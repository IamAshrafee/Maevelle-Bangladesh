import type { Metadata } from 'next';

import { WishlistPageShell } from '@/features/wishlist/components/wishlist-page-shell';

export const metadata: Metadata = {
  title: 'Your Wishlist',
  description: 'Your private saved Maevelle products.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

export default async function WishlistPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const shareParam = Array.isArray(params.share) ? params.share[0] : params.share;
  const initialSharingOpen = shareParam === '1';

  return (
    <main className="min-h-screen bg-surface">
      <WishlistPageShell initialSharingOpen={initialSharingOpen} />
    </main>
  );
}
