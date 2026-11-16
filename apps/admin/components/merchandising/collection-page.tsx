'use client';

import { useState, type FormEvent } from 'react';
import { merchandisingLimits, type CollectionDetailDto } from '@maevelle/contracts';
import { AdminPage, PageHeader, PagePanel, PageSection } from '@/components/ui/page-shell';
import { Button } from '@/components/ui/button';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import {
  collectionFields,
  metadataPatch,
  validateCollection,
  type CollectionFields,
} from '@/lib/merchandising/collection-fields';
import { fieldError, publicationIssues, sameOrder } from '@/lib/merchandising/draft';
import { CollectionMetadataFields } from './collection-fields';
import { DraftPreview } from './draft-preview';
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
import { PublicationActions } from './publication-actions';
import { useMerchandisingRead } from './use-merchandising-read';
import { useVersionedDraft } from './use-versioned-draft';
import { MerchandisingWorkspace, type WorkspaceAccess } from './workspace';

export function CollectionPage({ collectionId }: { collectionId: string }) {
  return (
    <MerchandisingWorkspace>
      {(access) => <CollectionResource key={collectionId} id={collectionId} {...access} />}
    </MerchandisingWorkspace>
  );
}

function CollectionResource({ id, ...access }: { id: string } & WorkspaceAccess) {
  const { state, retry } = useMerchandisingRead(id, (signal) => access.api.collection(id, signal));
  return (
    <AdminPage variant="wide">
      <PageHeader
        title={state.kind === 'ready' ? state.data.name : 'Collection draft'}
        breadcrumbs={[
          { label: 'Collections', href: '/collections' },
          { label: 'Collection draft' },
        ]}
      />
      {state.kind === 'loading' ? (
        <EditorSkeleton label="Loading complete collection membership" />
      ) : null}
      {state.kind === 'error' ? <ReadError error={state.error} retry={retry} /> : null}
      {state.kind === 'ready' ? <CollectionEditor initial={state.data} {...access} /> : null}
    </AdminPage>
  );
}

function values(draft: CollectionDetailDto) {
  return {
    metadata: collectionFields(draft),
    ids: draft.items.map(({ productId }) => productId) as readonly string[],
  };
}

function keepCompleteMembers(result: CollectionDetailDto, previous: CollectionDetailDto) {
  return { ...result, items: previous.items };
}

function CollectionEditor({
  initial,
  api,
  canEdit,
  canPublish,
}: { initial: CollectionDetailDto } & WorkspaceAccess) {
  const { id } = initial;
  const draft = useVersionedDraft({
    initial,
    values,
    reload: (signal) => api.collection(id, signal),
  });
  const [known, setKnown] = useState<Record<string, ProductLabel>>({});
  const [checkFields, setCheckFields] = useState(false);
  const [withdrew, setWithdrew] = useState(false);
  const baseline = values(draft.server);
  const metadataChanged =
    JSON.stringify(baseline.metadata) !== JSON.stringify(draft.value.metadata);
  const membersChanged = !sameOrder(baseline.ids, draft.value.ids);
  const dirty = metadataChanged || membersChanged;
  const archived = draft.server.status === 'ARCHIVED';
  const busy = Boolean(draft.pending || draft.recovery);
  const canChange = canEdit && !archived;
  const limit = merchandisingLimits.collectionProducts;
  const products = {
    ...Object.fromEntries(
      draft.server.items.map((item) => [item.productId, { id: item.productId, title: item.title }]),
    ),
    ...known,
  };
  const { guardDialog } = useUnsavedChangesGuard({ when: dirty || Boolean(draft.pending) });
  const fields = checkFields ? validateCollection(draft.value.metadata) : {};
  for (const field of ['name', 'handle', 'description', 'position', 'status'] as const) {
    const error = fieldError(draft.error, field);
    if (error) fields[field] = error;
  }

  async function saveMetadata(event: FormEvent) {
    event.preventDefault();
    if (!canChange || busy || !metadataChanged) return;
    setCheckFields(true);
    if (Object.keys(validateCollection(draft.value.metadata)).length) return;
    const patch = metadataPatch(baseline.metadata, draft.value.metadata);
    if (!Object.keys(patch).length) {
      draft.setValue((previous) => ({ ...previous, metadata: baseline.metadata }));
      return;
    }
    await draft.run(
      'Saving details…',
      async (version) =>
        keepCompleteMembers(await api.updateCollection(id, { ...patch, version }), draft.server),
      'Collection details saved.',
      (local, result) => ({ ...local, metadata: collectionFields(result) }),
    );
  }

  const reviewed = draft.recovery?.latest;
  const proposed = reviewed
    ? {
        metadata: Object.fromEntries(
          Object.entries(collectionFields(reviewed)).map(([key, current]) => [
            key,
            baseline.metadata[key as keyof CollectionFields] ===
            draft.value.metadata[key as keyof CollectionFields]
              ? current
              : draft.value.metadata[key as keyof CollectionFields],
          ]),
        ) as unknown as CollectionFields,
        ids: membersChanged ? draft.value.ids : values(reviewed).ids,
      }
    : undefined;

  return (
    <>
      {guardDialog}
      <PublicationStatus
        draft={draft.server}
        dirty={dirty}
        status={draft.server.status}
        withdrew={withdrew && !draft.server.publication}
      />
      <DraftFeedback error={draft.error} notice={draft.notice} />
      <Issues
        issues={publicationIssues(draft.error)}
        resolve={(issue) => products[issue.id]?.title}
      />
      {draft.recovery ? (
        <RecoveryPanel
          recovery={draft.recovery}
          review={() => void draft.reviewLatest()}
          useLatest={() => draft.acceptLatest()}
          reapply={
            proposed && dirty && canChange && reviewed?.status !== 'ARCHIVED'
              ? () => draft.acceptLatest(() => proposed)
              : undefined
          }
        >
          {reviewed && proposed ? (
            <>
              {metadataChanged ? (
                <details className="rounded-lg border border-border bg-card p-3 text-sm">
                  <summary>Review collection details</summary>
                  <dl className="mt-2 space-y-2">
                    {(['name', 'handle', 'description', 'position', 'status'] as const).map(
                      (field) => (
                        <div key={field} className="break-words">
                          <dt className="font-medium capitalize">{field}</dt>
                          <dd>Latest · {collectionFields(reviewed)[field] || 'Empty'}</dd>
                          {proposed.metadata[field] !== collectionFields(reviewed)[field] ? (
                            <dd>After reapplying · {proposed.metadata[field] || 'Empty'}</dd>
                          ) : null}
                        </div>
                      ),
                    )}
                  </dl>
                </details>
              ) : null}
              <OrderReview
                latest={values(reviewed).ids}
                proposed={proposed.ids}
                name={(productId) =>
                  products[productId]?.title ??
                  reviewed.items.find((item) => item.productId === productId)?.title ??
                  productId
                }
              />
            </>
          ) : null}
        </RecoveryPanel>
      ) : null}
      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,4fr)]">
        <PageSection title="Collection details">
          <PagePanel className="p-3 sm:p-5">
            <form className="space-y-4" noValidate onSubmit={(event) => void saveMetadata(event)}>
              <CollectionMetadataFields
                value={draft.value.metadata}
                disabled={!canChange || busy}
                archived={archived}
                errors={fields}
                onChange={(metadata) => draft.setValue((local) => ({ ...local, metadata }))}
              />
              {canChange ? (
                <Button type="submit" variant="secondary" disabled={busy || !metadataChanged}>
                  {draft.pending === 'Saving details…' ? draft.pending : 'Save details'}
                </Button>
              ) : null}
            </form>
          </PagePanel>
        </PageSection>
        <div className="min-w-0 space-y-4">
          <OrderedProducts
            api={api}
            ids={draft.value.ids}
            products={products}
            limit={limit}
            mode={!canChange ? 'read' : busy ? 'locked' : 'edit'}
            onProduct={(product) => setKnown((current) => ({ ...current, [product.id]: product }))}
            onChange={(ids) => draft.setValue((local) => ({ ...local, ids }))}
          />
          {canChange ? (
            <Button
              variant="secondary"
              disabled={busy || !membersChanged || draft.value.ids.length > limit}
              onClick={() =>
                void draft.run(
                  'Saving order…',
                  (version) => api.saveMembers(id, { version, productIds: draft.value.ids }),
                  'Product order saved.',
                  (local, result) => ({ ...local, ids: values(result).ids }),
                )
              }
            >
              {draft.pending === 'Saving order…' ? draft.pending : 'Save product order'}
            </Button>
          ) : null}
        </div>
      </div>
      <PageSection
        title="Publication"
        description={
          dirty
            ? 'Save your changes before changing the public release.'
            : 'Preview the saved draft before publishing.'
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <DraftPreview
            load={(page, signal) => api.previewCollection(id, page, signal)}
            dirty={dirty}
            disabled={Boolean(draft.pending)}
            resolve={(issue) => products[issue.id]?.title}
          />
          {canPublish && !archived ? (
            <PublicationActions
              name="collection"
              revision={draft.server.version}
              published={Boolean(draft.server.publication)}
              disabled={busy || dirty}
              archive
              unavailable={draft.server.status !== 'ACTIVE' || draft.server.productCount > limit}
              onAction={(action) =>
                void draft
                  .run(
                    action === 'publish'
                      ? 'Publishing…'
                      : action === 'archive'
                        ? 'Archiving…'
                        : 'Withdrawing…',
                    async (version) =>
                      keepCompleteMembers(
                        await api.releaseCollection(id, action, version),
                        draft.server,
                      ),
                    action === 'publish'
                      ? 'Collection published.'
                      : action === 'archive'
                        ? 'Collection archived.'
                        : 'Collection withdrawn.',
                  )
                  .then((success) => {
                    if (success) setWithdrew(action === 'unpublish');
                  })
              }
            />
          ) : null}
        </div>
        {draft.pending && !draft.pending.startsWith('Saving') ? (
          <p className="text-sm" role="status">
            {draft.pending}
          </p>
        ) : null}
      </PageSection>
    </>
  );
}
