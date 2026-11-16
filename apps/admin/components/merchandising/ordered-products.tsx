'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageSection } from '@/components/ui/page-shell';
import type { MerchandisingApi } from '@/lib/merchandising/api';
import { moveItem } from '@/lib/merchandising/draft';
import { Pager } from './feedback';
import { ProductPicker } from './product-picker';
import { ProductIdentity, workspaceLabel, type ProductLabel } from './product-presentation';
import { useMerchandisingRead } from './use-merchandising-read';

const pageSize = 12;

export function OrderedProducts({
  title = 'Product order',
  api,
  ids,
  products,
  limit,
  mode,
  onChange,
  onProduct,
  category,
}: {
  title?: string;
  api: MerchandisingApi;
  ids: readonly string[];
  products: Readonly<Record<string, ProductLabel>>;
  limit: number;
  mode: 'edit' | 'locked' | 'read';
  onChange: (ids: readonly string[]) => void;
  onProduct: (product: ProductLabel) => void;
  category?: boolean;
}) {
  const [requestedPage, setPage] = useState(1);
  const [announcement, setAnnouncement] = useState('');
  const totalPages = Math.max(1, Math.ceil(ids.length / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const start = (page - 1) * pageSize;
  const visible = ids.slice(start, start + pageSize);
  const missing = visible.filter((id) => !products[id]?.state);
  const details = useMerchandisingRead(
    missing.length ? JSON.stringify(missing) : null,
    async (signal) => {
      const loaded: Record<string, ProductLabel> = {};
      for (let index = 0; index < missing.length && !signal.aborted; index += 4) {
        const group = await Promise.allSettled(
          missing.slice(index, index + 4).map((id) => api.product(id, signal)),
        );
        for (const result of group) {
          if (result.status === 'fulfilled' && result.value)
            loaded[result.value.id] = workspaceLabel(result.value);
        }
      }
      return loaded;
    },
  );
  const rich = details.state.kind === 'ready' ? details.state.data : undefined;
  const selected = (id: string) => rich?.[id] ?? products[id];

  function move(id: string, index: number, direction: -1 | 1) {
    onChange(moveItem(ids, index, direction));
    setAnnouncement(
      `${selected(id)?.title ?? 'Product'} moved to position ${index + direction + 1}.`,
    );
    if (Math.floor((index + direction) / pageSize) !== page - 1) {
      setPage(Math.floor((index + direction) / pageSize) + 1);
    }
  }

  return (
    <PageSection
      title={title}
      actions={
        mode !== 'read' ? (
          <ProductPicker
            api={api}
            selected={ids}
            limit={limit}
            disabled={mode === 'locked' || ids.length > limit}
            category={Boolean(category)}
            toggle={(product) => {
              onProduct(product);
              onChange(
                ids.includes(product.id)
                  ? ids.filter((id) => id !== product.id)
                  : [...ids, product.id],
              );
            }}
          />
        ) : null
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-mono tabular-nums">
          {ids.length} / {limit}
        </span>
        <span className="text-muted-foreground">products selected</span>
      </div>
      {ids.length > limit ? (
        <p role="alert" className="rounded-lg border border-warning bg-warning-subtle p-3 text-sm">
          This saved draft contains more than {limit} products. Review all {ids.length} and remove
          at least {ids.length - limit} before saving the order.
        </p>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {ids.length ? (
        <>
          <ol
            start={start + 1}
            className="divide-y divide-border rounded-lg border border-border bg-card"
          >
            {visible.map((id, offset) => {
              const index = start + offset;
              const product = selected(id);
              const label = product?.title ?? `product at position ${index + 1}`;
              return (
                <li
                  key={id}
                  className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 p-2 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:p-3"
                >
                  <span className="text-center font-mono text-xs tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <ProductIdentity id={id} product={product} />
                  {mode !== 'read' ? (
                    <div className="col-start-2 flex flex-wrap gap-1 sm:col-start-auto">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Move ${label} up`}
                        onClick={() => move(id, index, -1)}
                        disabled={mode === 'locked' || index === 0}
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Move ${label} down`}
                        onClick={() => move(id, index, 1)}
                        disabled={mode === 'locked' || index === ids.length - 1}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove ${label}`}
                        onClick={() => {
                          onChange(ids.filter((member) => member !== id));
                          setAnnouncement(`${label} removed.`);
                        }}
                        disabled={mode === 'locked'}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <Pager page={page} total={totalPages} onPage={setPage} label="Selected product pages" />
        </>
      ) : (
        <EmptyState
          title="No products selected"
          description={
            mode === 'read'
              ? 'This saved selection is empty.'
              : 'Choose products to add them to the draft.'
          }
        />
      )}
    </PageSection>
  );
}
