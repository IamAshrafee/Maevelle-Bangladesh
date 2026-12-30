'use client';

import Link from 'next/link';
import { ExternalLink, Star } from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';

import { formatOrderDate } from './order-formatters';

export function OrderReviewsCard({ order }: { readonly order: OrderWorkspaceDto }) {
  const withReview = order.lines.filter(
    (line) => line.reviewState && line.reviewState.status !== 'NOT_INVITED',
  );
  const shouldShow =
    withReview.length > 0 ||
    order.deliveryStatus === 'DELIVERED' ||
    order.status === 'COMPLETED';

  if (!shouldShow) return null;

  return (
    <section
      id="section-reviews"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="reviews-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2">
          <Star className="size-4 text-warning" aria-hidden="true" />
          <h2 id="reviews-heading" className="text-base font-semibold text-foreground">
            Customer Reviews
          </h2>
        </div>
        <Link
          href="/reviews"
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          Manage Reviews
          <ExternalLink className="size-3" aria-hidden="true" />
        </Link>
      </div>

      <ul className="divide-y divide-border px-5 py-2 sm:px-6">
        {order.lines
          .filter((line) => line.status === 'ACTIVE')
          .map((line) => {
            const rs = line.reviewState;
            const status = rs?.status ?? 'NOT_INVITED';
            return (
              <li
                key={line.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{line.productTitle}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">{line.sku}</p>
                </div>
                <div className="flex items-center gap-2">
                  {rs?.rating != null ? (
                    <span className="inline-flex items-center gap-0.5 font-mono font-semibold tabular-nums text-warning">
                      <Star className="size-3.5 fill-current" aria-hidden="true" />
                      {rs.rating}/5
                    </span>
                  ) : null}
                  <Badge variant="outline" className="text-[10px]">
                    {status.replaceAll('_', ' ')}
                  </Badge>
                  {rs?.submittedAt ? (
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatOrderDate(rs.submittedAt)}
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
