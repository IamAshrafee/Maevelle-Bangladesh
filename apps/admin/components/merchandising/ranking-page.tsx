'use client';

import { useId, useState, type ReactNode } from 'react';
import {
  merchandisingLimits,
  type CatalogCategoryChoiceDto,
  type FeaturedRankingDto,
} from '@maevelle/contracts';
import { AdminPage, EmptyState, PageHeader, PageSection } from '@/components/ui/page-shell';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { publicationIssues, sameOrder } from '@/lib/merchandising/draft';
import { DraftPreview } from './draft-preview';
import { ShopRankingComparison } from './shop-ranking-comparison';
import {
  DraftFeedback,
  EditorSkeleton,
  Issues,
  OrderReview,
  PublicationStatus,
  ReadError,
  RecoveryPanel,
} from './feedback';
import { OrderedProducts } from './ordered-products';
import type { ProductLabel } from './product-presentation';
import { ConfirmAction, PublicationActions } from './publication-actions';
import { useMerchandisingRead } from './use-merchandising-read';
import { useVersionedDraft } from './use-versioned-draft';
import { MerchandisingWorkspace, type WorkspaceAccess } from './workspace';

export function RankingPage({ scope }: { scope: 'shop' | 'category' }) {
  return (
    <MerchandisingWorkspace navigation="merchandising">
      {(access) => (
        <AdminPage variant="wide">
          <PageHeader
            title={scope === 'shop' ? 'Shop Featured Order' : 'Category Featured Order'}
            description={
              scope === 'shop'
                ? 'Set which products appear first when shoppers use Recommended in Shop All. Price and Newest keep their own order.'
                : 'Set Recommended order for one category. It applies to that category’s listing, including eligible products in its descendants.'
            }
          />
          {scope === 'shop' ? <RankingResource {...access} /> : <CategoryRankings {...access} />}
        </AdminPage>
      )}
    </MerchandisingWorkspace>
  );
}

function CategoryRankings(access: WorkspaceAccess) {
  const [selected, setSelected] = useState('');
  const [pendingCategory, setPendingCategory] = useState<string>();
  const category = useMerchandisingRead('eligible-categories', (signal) =>
    access.api.categories(signal),
  );
  if (category.state.kind === 'error')
    return <ReadError error={category.state.error} retry={category.retry} />;
  if (category.state.kind === 'loading') return <EditorSkeleton label="Loading categories" />;
  const choices = category.state.data;
  const current = choices.find((item) => item.id === selected);
  if (!choices.length)
    return (
      <EmptyState
        title="No eligible categories"
        description="An active public category is required to set a category ranking."
      />
    );

  function selector(guard = false, disabled = false) {
    return (
      <CategoryChoice
        choices={choices}
        value={selected}
        disabled={disabled}
        onChange={(id) => {
          if (guard) setPendingCategory(id);
          else setSelected(id);
        }}
      />
    );
  }
  return (
    <>
      {current ? (
        <RankingResource key={current.id} {...access} category={current} selector={selector} />
      ) : (
        <>
          {selector()}
          <EmptyState
            title="Choose a category"
            description="Each category has its own featured order."
          />
        </>
      )}
      <ConfirmAction
        title="Switch categories?"
        description="Your unsaved changes to this category’s featured order will be lost."
        label="Discard and switch"
        destructive
        open={pendingCategory !== undefined}
        onClose={() => setPendingCategory(undefined)}
        onConfirm={() => {
          if (pendingCategory !== undefined) setSelected(pendingCategory);
        }}
      />
    </>
  );
}

function CategoryChoice({
  choices,
  value,
  disabled,
  onChange,
}: {
  choices: readonly CatalogCategoryChoiceDto[];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const id = useId();
  return (
    <Field className="max-w-xl">
      <FieldLabel htmlFor={id}>Category</FieldLabel>
      <NativeSelect
        id={id}
        className="w-full"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <NativeSelectOption value="">Choose a category</NativeSelectOption>
        {choices.map((choice) => (
          <NativeSelectOption value={choice.id} key={choice.id}>
            {choice.path}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}

type RankingScope = {
  category?: CatalogCategoryChoiceDto;
  selector?: (dirty?: boolean, disabled?: boolean) => ReactNode;
};

function RankingResource({ category, selector, ...access }: WorkspaceAccess & RankingScope) {
  const { state, retry } = useMerchandisingRead(category?.id ?? 'shop', (signal) =>
    access.api.ranking(category?.id, signal),
  );
  if (state.kind === 'ready')
    return (
      <RankingEditor
        initial={state.data}
        {...access}
        {...(category ? { category } : {})}
        {...(selector ? { selector } : {})}
      />
    );
  return (
    <>
      {selector?.()}
      {state.kind === 'error' ? (
        <ReadError error={state.error} retry={retry} />
      ) : (
        <EditorSkeleton label="Loading featured order" />
      )}
    </>
  );
}

const values = (draft: FeaturedRankingDto) => draft.productIds;

function RankingEditor({
  api,
  initial,
  canEdit,
  canPublish,
  category,
  selector,
}: WorkspaceAccess & RankingScope & { initial: FeaturedRankingDto }) {
  const scope = category?.id;
  const draft = useVersionedDraft({
    initial,
    values,
    reload: (signal) => api.ranking(scope, signal),
  });
  const [products, setProducts] = useState<Record<string, ProductLabel>>({});
  const [withdrew, setWithdrew] = useState(false);
  const dirty = !sameOrder(draft.server.productIds, draft.value);
  const pending = Boolean(draft.pending);
  const blocked = pending || Boolean(draft.recovery);
  const limit = merchandisingLimits.featuredProducts;
  const { guardDialog } = useUnsavedChangesGuard({ when: dirty || pending });
  const resolve = (issue: { id: string }) =>
    issue.id === scope ? category?.path : products[issue.id]?.title;

  return (
    <>
      {guardDialog}
      {selector?.(dirty || Boolean(draft.recovery), pending)}
      <PublicationStatus
        draft={draft.server}
        dirty={dirty}
        withdrew={withdrew && !draft.server.publication}
      />
      <DraftFeedback error={draft.error} notice={draft.notice} />
      <Issues issues={publicationIssues(draft.error)} resolve={resolve} />
      {draft.recovery ? (
        <RecoveryPanel
          recovery={draft.recovery}
          review={() => void draft.reviewLatest()}
          useLatest={() => draft.acceptLatest()}
          reapply={dirty && canEdit ? () => draft.acceptLatest(() => draft.value) : undefined}
        >
          {draft.recovery.latest ? (
            <OrderReview
              latest={draft.recovery.latest.productIds}
              proposed={dirty ? draft.value : draft.recovery.latest.productIds}
              name={(id) => products[id]?.title ?? id}
            />
          ) : null}
        </RecoveryPanel>
      ) : null}
      <OrderedProducts
        title="Featured products"
        api={api}
        ids={draft.value}
        products={products}
        limit={limit}
        mode={!canEdit ? 'read' : blocked ? 'locked' : 'edit'}
        category={Boolean(scope)}
        onChange={draft.setValue}
        onProduct={(product) => setProducts((current) => ({ ...current, [product.id]: product }))}
      />
      {canEdit ? (
        <div>
          <Button
            variant="secondary"
            disabled={blocked || !dirty || draft.value.length > limit}
            onClick={() =>
              void draft.run(
                'Saving draft…',
                (version) => api.saveRanking(scope, { version, productIds: draft.value }),
                'Featured order saved.',
              )
            }
          >
            {draft.pending === 'Saving draft…' ? draft.pending : 'Save draft'}
          </Button>
        </div>
      ) : null}
      <PageSection
        title="Publication"
        description={
          dirty
            ? 'Save your changes before changing the public ranking.'
            : 'An empty released order leaves browsing to the standard Recommended ranking.'
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <DraftPreview
            load={(page, signal) => api.previewRanking(scope, page, signal)}
            dirty={dirty}
            disabled={pending}
            resolve={resolve}
          />
          {!scope && <ShopRankingComparison api={api} dirty={dirty} disabled={pending} />}
          {canPublish ? (
            <PublicationActions
              name="featured order"
              revision={draft.server.version}
              published={Boolean(draft.server.publication)}
              disabled={blocked || dirty}
              onAction={(action) => {
                if (action !== 'archive')
                  void draft
                    .run(
                      action === 'publish' ? 'Publishing…' : 'Withdrawing…',
                      (version) => api.releaseRanking(scope, action, version),
                      action === 'publish'
                        ? 'Featured order published.'
                        : 'Featured order withdrawn.',
                    )
                    .then((success) => {
                      if (success) setWithdrew(action === 'unpublish');
                    });
              }}
            />
          ) : null}
        </div>
        {pending && draft.pending !== 'Saving draft…' ? (
          <p className="text-sm" role="status">
            {draft.pending}
          </p>
        ) : null}
      </PageSection>
    </>
  );
}
