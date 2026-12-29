'use client';

import { VocabularyPicker } from './inline-references/vocabulary-picker';
import { Check } from 'lucide-react';
import type { CatalogCategoryChoiceDto, CatalogVocabularyItemDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

import {
  CreatorSizeGuideCard,
  type CreatorOptionAxisInput,
  type CreatorSizeGuideState,
} from './creator-size-guide-card';
import { HierarchicalCategoryPicker } from './hierarchical-category-picker';
import type { ReadinessChecklistItem } from './types';

interface OrganizationSidebarProps {
  readonly categories: readonly CatalogCategoryChoiceDto[];
  readonly categoriesLoading?: boolean | undefined;
  readonly categoriesError?: string | null | undefined;
  readonly onRetryCategories?: (() => void) | undefined;
  readonly selectedCategoryIds: readonly string[];
  readonly primaryCategoryId: string;
  readonly recommendedCategoryId?: string | null | undefined;
  readonly tags: readonly CatalogVocabularyItemDto[];
  readonly selectedTagIds: readonly string[];
  readonly occasions: readonly CatalogVocabularyItemDto[];
  readonly selectedOccasionIds: readonly string[];
  readonly collections: readonly CatalogVocabularyItemDto[];
  readonly selectedCollectionIds: readonly string[];
  readonly sizeGuideV2: CreatorSizeGuideState;
  readonly onSizeGuideV2Change: (next: CreatorSizeGuideState) => void;
  readonly optionAxes?: readonly CreatorOptionAxisInput[];
  readonly canAssignSizing: boolean;
  readonly readinessChecklist: {
    readonly items: readonly ReadinessChecklistItem[];
    readonly progressPercent: number;
    readonly isReadyToPublish: boolean;
  };
  readonly onToggleCategory: (catId: string) => void;
  readonly onSelectPrimaryCategory: (catId: string) => void;
  readonly onToggleTag: (tagId: string) => void;
  readonly onToggleOccasion: (occId: string) => void;
  readonly onToggleCollection: (collId: string) => void;
}

export function OrganizationSidebar({
  categories,
  categoriesLoading = false,
  categoriesError = null,
  onRetryCategories,
  selectedCategoryIds,
  primaryCategoryId,
  recommendedCategoryId,
  tags,
  selectedTagIds,
  occasions,
  selectedOccasionIds,
  collections,
  selectedCollectionIds,
  sizeGuideV2,
  onSizeGuideV2Change,
  optionAxes,
  canAssignSizing,
  readinessChecklist,
  onToggleCategory,
  onSelectPrimaryCategory,
  onToggleTag,
  onToggleOccasion,
  onToggleCollection,
}: OrganizationSidebarProps) {
  return (
    <div className="space-y-6">
      {/* Sidebar Card 1: Publication Readiness Checklist */}
      <Card className="border-primary/20 bg-primary/5 shadow-2xs">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold text-foreground">
              Publication Readiness
            </CardTitle>
            <Badge
              variant={readinessChecklist.isReadyToPublish ? 'default' : 'secondary'}
              className="text-[11px]"
            >
              {readinessChecklist.progressPercent}%
            </Badge>
          </div>
          <CardDescription className="text-xs">
            Review checklist before launching to the public storefront.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {readinessChecklist.items.map((item) => (
            <div key={item.id} className="flex items-start gap-2">
              <div
                className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full ${
                  item.isComplete
                    ? 'bg-success text-success-foreground'
                    : 'border border-muted-foreground/30 text-transparent'
                }`}
              >
                <Check className="size-2.5 stroke-[3]" />
              </div>
              <span
                className={
                  item.isComplete ? 'text-foreground font-medium' : 'text-muted-foreground'
                }
              >
                {item.label}
              </span>
            </div>
          ))}

        </CardContent>
      </Card>

      {/* Sidebar Card 2: Hierarchical Category Picker */}
      <HierarchicalCategoryPicker
        categories={categories}
        selectedCategoryIds={selectedCategoryIds}
        onToggleCategory={onToggleCategory}
        primaryCategoryId={primaryCategoryId}
        onSelectPrimaryCategory={onSelectPrimaryCategory}
        recommendedCategoryId={recommendedCategoryId}
        isLoading={categoriesLoading}
        error={categoriesError}
        onRetry={onRetryCategories}
      />

      {/* Sidebar Card 3: Sizing V2 Guide */}
      {canAssignSizing && (
        <CreatorSizeGuideCard
          primaryCategoryId={primaryCategoryId}
          {...(optionAxes ? { optionAxes } : {})}
          value={sizeGuideV2}
          onChange={onSizeGuideV2Change}
        />
      )}

      {/* Sidebar Card 4: Tags, Occasions & Collections */}
      <Card className="border-border shadow-2xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">Taxonomy & Badges</CardTitle>
          <CardDescription className="text-xs">
            Marketing tags, festive occasions, and seasonal collections.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <VocabularyPicker
            kind="TAG"
            selectedIds={selectedTagIds}
            recent={tags}
            onToggle={onToggleTag}
          />
          <VocabularyPicker
            kind="OCCASION"
            selectedIds={selectedOccasionIds}
            recent={occasions}
            onToggle={onToggleOccasion}
          />
          <VocabularyPicker
            kind="COLLECTION"
            selectedIds={selectedCollectionIds}
            recent={collections}
            onToggle={onToggleCollection}
          />
        </CardContent>
      </Card>
    </div>
  );
}
