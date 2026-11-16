'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import {
  merchandisingLimits,
  type HomepageMerchandisingDto,
  type HomepageSectionInput,
} from '@maevelle/contracts';
import { AdminPage, EmptyState, PageHeader, PageSection } from '@/components/ui/page-shell';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { moveItem, publicationIssues, type Issue } from '@/lib/merchandising/draft';
import { newSection, sourceText, validateSections } from '@/lib/merchandising/homepage-draft';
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
import { HomepageSectionFields } from './homepage-section-fields';
import type { ProductLabel } from './product-presentation';
import { ConfirmAction, PublicationActions } from './publication-actions';
import { useMerchandisingRead } from './use-merchandising-read';
import { useVersionedDraft } from './use-versioned-draft';
import { MerchandisingWorkspace, type WorkspaceAccess } from './workspace';

export function HomepagePage() {
  return (
    <MerchandisingWorkspace navigation="merchandising">
      {(access) => <HomepageResource {...access} />}
    </MerchandisingWorkspace>
  );
}

function HomepageResource(access: WorkspaceAccess) {
  const { state, retry } = useMerchandisingRead('homepage', (signal) =>
    access.api.homepage(signal),
  );
  return (
    <AdminPage variant="wide">
      <PageHeader
        title="Homepage Sections"
        description="Arrange the products and collections shown on the homepage. Save the full layout before publishing it."
      />
      {state.kind === 'loading' ? <EditorSkeleton label="Loading homepage layout" /> : null}
      {state.kind === 'error' ? <ReadError error={state.error} retry={retry} /> : null}
      {state.kind === 'ready' ? <HomepageEditor initial={state.data} {...access} /> : null}
    </AdminPage>
  );
}

const values = (draft: HomepageMerchandisingDto) => draft.sections;
const limit = merchandisingLimits.homepageSections;

function HomepageEditor({
  initial,
  api,
  canEdit,
  canPublish,
}: WorkspaceAccess & { initial: HomepageMerchandisingDto }) {
  const draft = useVersionedDraft({ initial, values, reload: (signal) => api.homepage(signal) });
  const [editing, setEditing] = useState<string>();
  const [removing, setRemoving] = useState<HomepageSectionInput>();
  const [products, setProducts] = useState<Record<string, ProductLabel>>({});
  const [collections, setCollections] = useState<Record<string, string>>({});
  const [attempted, setAttempted] = useState(false);
  const [withdrew, setWithdrew] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const pending = Boolean(draft.pending);
  const blocked = pending || Boolean(draft.recovery);
  const dirty = JSON.stringify(draft.server.sections) !== JSON.stringify(draft.value);
  const automatic = draft.server.automaticSources;
  const errors = attempted ? validateSections(draft.value, automatic) : {};
  const { guardDialog } = useUnsavedChangesGuard({ when: dirty || pending });

  function update(changed: HomepageSectionInput) {
    draft.setValue((current) =>
      current.map((section) => (section.id === changed.id ? changed : section)),
    );
  }
  function add() {
    if (draft.value.length >= limit) return;
    const section = newSection(crypto.randomUUID(), automatic[0]);
    draft.setValue((current) => [...current, section]);
    setEditing(section.id);
    setAnnouncement('Section added to the end of the draft.');
  }
  function move(section: HomepageSectionInput, index: number, offset: -1 | 1) {
    draft.setValue((current) => moveItem(current, index, offset));
    setAnnouncement(
      `${section.title || 'Untitled section'} moved to position ${index + offset + 1}.`,
    );
  }
  async function save() {
    setAttempted(true);
    const validation = validateSections(draft.value, automatic);
    const invalid = Object.keys(validation)[0];
    if (invalid) {
      setEditing(invalid);
      return;
    }
    if (draft.value.length > limit) return;
    await draft.run(
      'Saving layout…',
      (version) => api.saveHomepage({ version, sections: draft.value }),
      'Homepage draft saved.',
    );
  }
  function resolve(issue: Issue) {
    const sectionId = issue.field.split('.')[1];
    const section = draft.value.find((item) => item.id === sectionId);
    const itemName =
      issue.code === 'UNPUBLISHED_COLLECTION' ? collections[issue.id] : products[issue.id]?.title;
    return section
      ? [section.title || 'Untitled section', itemName ?? issue.id].join(' · ')
      : itemName;
  }

  const savedIds = new Set(draft.server.sections.map(({ id }) => id));
  const reviewed = draft.recovery?.latest;
  const reviewedNames = new Map(
    [...(reviewed?.sections ?? []), ...draft.value].map((section) => [
      section.id,
      section.title || 'Untitled section',
    ]),
  );
  const publishable = draft.server.sections.length <= limit;

  return (
    <>
      {guardDialog}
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
          reapply={canEdit && dirty ? () => draft.acceptLatest(() => draft.value) : undefined}
        >
          {reviewed ? (
            <>
              <OrderReview
                label="Sections"
                latest={reviewed.sections.map(({ id }) => id)}
                proposed={(dirty ? draft.value : reviewed.sections).map(({ id }) => id)}
                name={(id) => reviewedNames.get(id) ?? id}
              />
              <details className="rounded-lg border border-border bg-card p-3 text-sm">
                <summary>Review section settings</summary>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <SectionReview
                    title="Latest saved layout"
                    sections={reviewed.sections}
                    collections={collections}
                  />
                  <SectionReview
                    title="Layout after reapplying"
                    sections={dirty ? draft.value : reviewed.sections}
                    collections={collections}
                  />
                </div>
              </details>
            </>
          ) : null}
        </RecoveryPanel>
      ) : null}
      <PageSection
        title="Sections"
        actions={
          canEdit ? (
            <Button
              variant="outline"
              disabled={blocked || draft.value.length >= limit}
              onClick={add}
            >
              <Plus aria-hidden="true" />
              Add section
            </Button>
          ) : null
        }
      >
        <p className="text-sm text-muted-foreground">
          <span className="font-mono tabular-nums">
            {draft.value.length} / {limit}
          </span>{' '}
          sections
        </p>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
        {Object.keys(errors).length ? (
          <p className="text-sm text-destructive" role="alert">
            Review the highlighted section fields before saving.
          </p>
        ) : null}
        {draft.value.length ? (
          <ol className="space-y-3">
            {draft.value.map((section, index) => {
              const open = editing === section.id;
              const name = section.title || 'Untitled section';
              const saved = savedIds.has(section.id);
              return (
                <li key={section.id} className="rounded-xl border border-border bg-card">
                  <div className="grid min-w-0 grid-cols-[2rem_minmax(0,1fr)] items-start gap-2 p-3 lg:grid-cols-[2rem_minmax(0,1fr)_auto]">
                    <span className="pt-1 text-center text-xs font-mono tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <h3 className="break-words font-semibold">{name}</h3>
                      <p className="break-words text-sm text-muted-foreground">
                        {sourceText(section.source, collections)} · Up to{' '}
                        <span className="font-mono tabular-nums">{section.productLimit}</span> cards
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <StatusBadge
                          status={section.enabled ? 'Enabled in draft' : 'Disabled in draft'}
                        />
                        {!saved ? <StatusBadge status="Unsaved section" tone="warning" /> : null}
                        {errors[section.id] ? (
                          <StatusBadge status="Check fields" tone="danger" />
                        ) : null}
                      </div>
                    </div>
                    <div className="col-start-2 flex flex-wrap items-center gap-1.5 lg:col-start-auto">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-expanded={open}
                        aria-controls={`section-${section.id}`}
                        onClick={() => setEditing(open ? undefined : section.id)}
                      >
                        {open ? 'Close settings' : canEdit ? 'Edit section' : 'View section'}
                      </Button>
                      {saved ? (
                        <DraftPreview
                          label="Preview section"
                          load={(_page, signal) => api.previewSection(section.id, signal)}
                          dirty={dirty}
                          resolve={resolve}
                          paged={false}
                          disabled={pending}
                        />
                      ) : null}
                      {canEdit ? (
                        <>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Move ${name} up`}
                            disabled={blocked || index === 0}
                            onClick={() => move(section, index, -1)}
                          >
                            <ArrowUp aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Move ${name} down`}
                            disabled={blocked || index === draft.value.length - 1}
                            onClick={() => move(section, index, 1)}
                          >
                            <ArrowDown aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove ${name}`}
                            disabled={blocked}
                            onClick={() => setRemoving(section)}
                          >
                            <X aria-hidden="true" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {open ? (
                    <div id={`section-${section.id}`}>
                      <HomepageSectionFields
                        api={api}
                        section={section}
                        mode={!canEdit ? 'read' : blocked ? 'locked' : 'edit'}
                        automatic={automatic}
                        errors={errors[section.id] ?? {}}
                        products={products}
                        onChange={update}
                        onCollection={(id, title) =>
                          setCollections((previous) => ({ ...previous, [id]: title }))
                        }
                        onProduct={(product) =>
                          setProducts((previous) => ({ ...previous, [product.id]: product }))
                        }
                      />
                      {!saved ? (
                        <p className="px-3 pb-3 text-sm text-muted-foreground">
                          Save the layout to preview this section.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <EmptyState
            title="No sections in this draft"
            description="Publishing an empty layout gives the storefront an empty merchandising configuration."
          />
        )}
        {canEdit ? (
          <Button variant="secondary" disabled={blocked || !dirty} onClick={() => void save()}>
            {draft.pending === 'Saving layout…' ? draft.pending : 'Save layout draft'}
          </Button>
        ) : null}
      </PageSection>
      <PageSection
        title="Publication"
        description={
          draft.server.publication
            ? dirty
              ? 'Save your layout changes before changing the public release.'
              : 'Only enabled sections are included in the public layout.'
            : 'Without a published layout, the storefront uses its existing New Arrivals fallback.'
        }
      >
        {canPublish ? (
          <PublicationActions
            name="homepage layout"
            revision={draft.server.version}
            published={Boolean(draft.server.publication)}
            unavailable={!publishable}
            disabled={blocked || dirty}
            withdrawCopy="Withdrawing this layout restores the storefront’s New Arrivals fallback. Your saved draft remains available."
            onAction={(action) => {
              if (action !== 'archive')
                void draft
                  .run(
                    action === 'publish' ? 'Publishing…' : 'Withdrawing…',
                    (version) => api.releaseHomepage(action, version),
                    action === 'publish'
                      ? 'Homepage layout published.'
                      : 'Homepage layout withdrawn.',
                  )
                  .then((success) => {
                    if (success) setWithdrew(action === 'unpublish');
                  });
            }}
          />
        ) : null}
        {pending && draft.pending !== 'Saving layout…' ? (
          <p className="text-sm" role="status">
            {draft.pending}
          </p>
        ) : null}
      </PageSection>
      <ConfirmAction
        open={Boolean(removing)}
        title="Remove section?"
        description="This removes the section from your draft. The public layout changes after you save and publish."
        label="Remove from draft"
        destructive
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          if (removing)
            draft.setValue((current) => current.filter((section) => section.id !== removing.id));
        }}
      />
    </>
  );
}

function SectionReview({
  title,
  sections,
  collections,
}: {
  title: string;
  sections: readonly HomepageSectionInput[];
  collections: Readonly<Record<string, string>>;
}) {
  return (
    <div className="min-w-0">
      <p className="font-medium">{title}</p>
      {sections.length ? (
        <ol className="max-h-60 list-decimal space-y-2 overflow-y-auto overscroll-contain pl-5">
          {sections.map((section) => (
            <li key={section.id} className="break-words">
              <strong>{section.title || 'Untitled section'}</strong>
              <p>
                {section.enabled ? 'Enabled' : 'Disabled'} ·{' '}
                {sourceText(section.source, collections)} · {section.productLimit} cards
              </p>
              {section.description ? <p>{section.description}</p> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground">Empty</p>
      )}
    </div>
  );
}
