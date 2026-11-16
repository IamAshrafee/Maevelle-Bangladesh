import type { CollectionDetailDto } from '@maevelle/contracts';

export class MembershipLoadError extends Error {
  override name = 'MembershipLoadError';
}

export async function loadCompleteMembership(read: (page: number) => Promise<CollectionDetailDto>) {
  const first = await read(1);
  const { totalPages, totalItems, pageSize } = first.membershipPagination;
  const members = [...first.items];

  // Legacy drafts can exceed the write limit. Keep each request bounded, then
  // verify every page came from the same draft before exposing replacement controls.
  for (let start = 2; start <= totalPages; start += 4) {
    const pages = Array.from({ length: Math.min(4, totalPages - start + 1) }, (_, i) => start + i);
    const parts = await Promise.all(pages.map((page) => read(page)));
    parts.forEach((part, index) => {
      const paging = part.membershipPagination;
      if (
        part.id !== first.id ||
        part.version !== first.version ||
        paging.page !== pages[index] ||
        paging.totalPages !== totalPages ||
        paging.pageSize !== pageSize ||
        paging.totalItems !== totalItems
      ) {
        throw new MembershipLoadError(
          'The collection changed while its products were loading. Reload the complete draft.',
        );
      }
      members.push(...part.items);
    });
  }

  if (
    first.membershipPagination.page !== 1 ||
    first.productCount !== totalItems ||
    members.length !== totalItems ||
    new Set(members.map(({ productId }) => productId)).size !== totalItems ||
    totalPages !== Math.ceil(totalItems / pageSize)
  ) {
    throw new MembershipLoadError(
      'The full product list could not be verified. Reload the draft before editing.',
    );
  }
  return { ...first, items: members };
}
