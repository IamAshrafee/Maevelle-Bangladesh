'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type {
  CatalogColorDto,
  CatalogProductTypeDefinitionDto,
  SizeDefinitionDto,
  SizeGuideDetailDto,
  SizeSystemDto,
  WarehouseLocationDto,
} from '@maevelle/contracts';

import { useAdminCapability, useAdminContext } from '@/components/admin-capabilities';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import type { useProductCreatorState } from '../use-product-creator-state';

import type { OpenReference, RecentReferenceSelection, ReferenceTarget } from './actions';
import type { CatalogCreated } from './catalog-dialog';

const CatalogDialog = dynamic(() =>
  import('./catalog-dialog').then((module) => module.CatalogReferenceDialog),
);
const SizingDialog = dynamic(() =>
  import('./sizing-dialog').then((module) => module.SizingReferenceDialog),
);
const ColorDialog = dynamic(() =>
  import('@/components/colors/color-dialog').then((module) => module.ColorDialog),
);
const LocationForm = dynamic(() =>
  import('@/components/inventory/location-form').then((module) => module.LocationForm),
);

type CreatorState = ReturnType<typeof useProductCreatorState>;
type Change = { title: string; details: string; apply: () => void };

function upsert<T extends { id: string }>(items: readonly T[], item: T): readonly T[] {
  return items.some((candidate) => candidate.id === item.id)
    ? items.map((candidate) => (candidate.id === item.id ? item : candidate))
    : [...items, item];
}

function addId(ids: string[], id: string) {
  return ids.includes(id) ? ids : [...ids, id];
}

export function useReferenceActions(state: CreatorState) {
  const [target, setTarget] = useState<ReferenceTarget>();
  const [recentSelection, setRecentSelection] = useState<RecentReferenceSelection>();
  const [change, setChange] = useState<Change>();
  const [workingGuideId, setWorkingGuideId] = useState('');
  const [guideError, setGuideError] = useState('');
  const [stockLocationId, setStockLocationId] = useState('');
  const trigger = useRef<{ button: HTMLButtonElement; fallback?: () => HTMLElement | null }>(null);
  const admin = useAdminContext();
  const canManageCatalog = useAdminCapability('catalog.manage');
  const canManageGuides = useAdminCapability('sizing.guides.manage');
  const canViewSizing = useAdminCapability('sizing.view');
  const canManageSizing = useAdminCapability('sizing.settings.manage');
  const canManageWarehouse = useAdminCapability('warehouse.manage');
  const canViewWarehouse = useAdminCapability('warehouse.view');
  const storageKey = ['product-size-guide', admin.organizationId, admin.actorId].join('/');

  useEffect(() => {
    try {
      setWorkingGuideId(sessionStorage.getItem(storageKey) ?? '');
    } catch {
      setWorkingGuideId('');
    }
  }, [storageKey]);

  function rememberGuide(id: string) {
    setWorkingGuideId(id);
    try {
      if (id) sessionStorage.setItem(storageKey, id);
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* The open editor can still keep the guide ID in memory. */
    }
  }

  function allowed(value: ReferenceTarget) {
    if (state.saving) return false;
    switch (value.kind) {
      case 'guide':
        return canManageGuides && canViewSizing;
      case 'system':
      case 'size':
        return canManageSizing && canViewSizing;
      case 'location':
        return (
          canManageWarehouse &&
          canViewWarehouse &&
          (admin.isOwner ||
            !admin.scopes.some(
              (scope) =>
                (scope.capabilityCode === 'warehouse.manage' ||
                  scope.capabilityCode === 'warehouse.view') &&
                scope.scopeType === 'LOCATION',
            ))
        );
      default:
        return canManageCatalog;
    }
  }

  const open: OpenReference = (value, button, fallback) => {
    if (!allowed(value)) return;
    trigger.current = { button, ...(fallback ? { fallback } : {}) };
    setTarget(value);
    setGuideError('');
  };

  function restoreFocus() {
    const source = trigger.current;
    trigger.current = null;
    requestAnimationFrame(() => {
      const element = source?.button.isConnected ? source.button : source?.fallback?.();
      element?.focus({ preventScroll: true });
    });
  }

  function close(restore = true) {
    setTarget(undefined);
    if (restore) restoreFocus();
  }

  function chooseType(id: string, created?: CatalogProductTypeDefinitionDto) {
    if (id === state.productTypeId) return;
    const next = created ?? state.references.types.find((type) => type.id === id);
    const keep = new Set(next?.attributes.map((attribute) => attribute.id));
    const removed = state.activeAttributes.filter(
      (attribute) =>
        !keep.has(attribute.id) &&
        state.attributeValues[attribute.id] != null &&
        state.attributeValues[attribute.id] !== '',
    );
    const apply = () => state.handleProductTypeChange(id, next);
    if (removed.length) {
      setChange({
        title: 'Change product classification?',
        details:
          'Changing classification will clear these values: ' +
          removed.map((attribute) => attribute.name).join(', ') +
          '.',
        apply,
      });
    } else apply();
  }

  function vocabularySelection(kind: Exclude<RecentReferenceSelection['field'], 'category'>) {
    switch (kind) {
      case 'TAG':
        return { ids: state.selectedTagIds, setIds: state.setSelectedTagIds };
      case 'OCCASION':
        return { ids: state.selectedOccasionIds, setIds: state.setSelectedOccasionIds };
      case 'COLLECTION':
        return { ids: state.selectedCollectionIds, setIds: state.setSelectedCollectionIds };
    }
  }

  function forgetSelection(field: RecentReferenceSelection['field'], id: string) {
    setRecentSelection((current) =>
      current?.field === field && current.id === id ? undefined : current,
    );
  }

  function undoSelection() {
    if (!recentSelection || state.saving) return;
    const { field, id } = recentSelection;
    if (field === 'category') {
      if (state.selectedCategoryIds.includes(id)) state.handleToggleCategory(id);
    } else {
      const { setIds } = vocabularySelection(field);
      setIds((previous) => previous.filter((selected) => selected !== id));
      state.setIsDirty(true);
    }
    setRecentSelection(undefined);
  }

  function useCatalog(created: CatalogCreated) {
    switch (created.kind) {
      case 'category':
        state.setReferences((previous) => ({
          ...previous,
          categories: upsert(previous.categories, created.item),
        }));
        if (!state.selectedCategoryIds.includes(created.item.id)) {
          state.handleToggleCategory(created.item.id);
          setRecentSelection({ field: 'category', id: created.item.id, name: created.item.name });
        }
        break;
      case 'type':
        state.setReferences((previous) => ({
          ...previous,
          types: upsert(previous.types, created.item),
        }));
        chooseType(created.item.id, created.item);
        break;
      case 'attribute':
        state.setReferences((previous) => ({
          ...previous,
          types: upsert(previous.types, created.type),
        }));
        state.setAttributeValues((previous) => ({
          ...previous,
          [target?.kind === 'attribute' ? target.attribute.id : '']: created.item.id,
        }));
        state.setIsDirty(true);
        break;
      case 'vocabulary': {
        const field =
          created.item.kind === 'TAG'
            ? 'tags'
            : created.item.kind === 'OCCASION'
              ? 'occasions'
              : 'collections';
        const { ids, setIds } = vocabularySelection(created.item.kind);
        state.setReferences((previous) => ({
          ...previous,
          [field]: upsert(previous[field], created.item),
        }));
        if (!ids.includes(created.item.id)) {
          setIds((previous) => addId(previous, created.item.id));
          state.setIsDirty(true);
          setRecentSelection({
            field: created.item.kind,
            id: created.item.id,
            name: created.item.name,
          });
        }
        break;
      }
    }
    close(
      created.kind !== 'type' ||
        !state.activeAttributes.some(
          (attribute) =>
            state.attributeValues[attribute.id] != null &&
            state.attributeValues[attribute.id] !== '',
        ),
    );
  }

  function useColor(color: CatalogColorDto) {
    state.setReferences((previous) => ({ ...previous, colors: upsert(previous.colors, color) }));
    if (target?.kind === 'color' && target.axis) {
      state.addOptionValue(target.axis, {
        label: color.name,
        colorId: color.id,
        colorHex: color.hexValue,
      });
    }
    if (target?.kind === 'color' && target.row) {
      state.handleUpdateMatrixRow(target.row, { primaryColorId: color.id });
    }
  }

  function chooseSystem(id: string, created?: SizeSystemDto, after?: () => void) {
    const system = created ?? state.references.sizingData.systems.find((item) => item.id === id);
    const guide = state.references.sizeGuides.find((item) => item.id === state.sizeGuideId);
    const compatible =
      state.sizeGuideId &&
      system &&
      guide &&
      guide.sizingDomainId === system.sizingDomainId &&
      (!guide.sizeSystemId || guide.sizeSystemId === system.id);
    const removeGuide =
      state.sizingGuideSource === 'DIRECT' && Boolean(state.sizeGuideId) && !compatible;
    const apply = () => {
      state.setSizeSystemId(id);
      if (removeGuide) {
        state.setSizeGuideId('');
        state.setSizingGuideSource('CATEGORY');
      }
      after?.();
      state.setIsDirty(true);
    };
    if (removeGuide) {
      setChange({
        title: 'Change the technical size system?',
        details:
          'The selected guide is incompatible with this system. The product will use its primary category guide until you assign a compatible guide.',
        apply,
      });
      return false;
    }
    apply();
    return true;
  }

  function useSystem(system: SizeSystemDto) {
    state.setReferences((previous) => ({
      ...previous,
      sizingData: { ...previous.sizingData, systems: upsert(previous.sizingData.systems, system) },
    }));
    close(chooseSystem(system.id, system));
  }

  function useSize(size: SizeDefinitionDto) {
    state.setReferences((previous) => ({
      ...previous,
      sizingData: {
        ...previous.sizingData,
        sizeDefinitions: upsert(previous.sizingData.sizeDefinitions, size),
      },
    }));
    const applySize = () =>
      state.addOptionValue('Size', { label: size.label, sizeDefinitionId: size.id });
    close(
      state.sizeSystemId === size.sizeSystemId
        ? (applySize(), true)
        : chooseSystem(size.sizeSystemId, undefined, applySize),
    );
  }

  function chooseGuide(guide: { id: string; sizeSystemId: string | null; sizingDomainId: string }) {
    const compatible = state.references.sizingData.systems.filter(
      (system) =>
        system.status === 'ACTIVE' &&
        system.sizingDomainId === guide.sizingDomainId &&
        (!guide.sizeSystemId || guide.sizeSystemId === system.id),
    );
    const system = compatible.find((item) => item.id === state.sizeSystemId) ?? compatible[0];
    if (!system) {
      const message =
        'This guide needs an active compatible size system. Create or select one in Advanced size standard, then use the guide.';
      if (target?.kind === 'guide') setGuideError(message);
      else state.setGeneralError(message);
      return false;
    }
    const apply = () => {
      state.setSizeSystemId(system.id);
      state.setSizeGuideId(guide.id);
      state.setSizingGuideSource('DIRECT');
      state.setNoGuideReason('');
      state.setIsDirty(true);
      if (target?.kind === 'guide') {
        rememberGuide('');
        close();
      }
    };
    if (state.sizeSystemId && state.sizeSystemId !== system.id) {
      setChange({
        title: 'Use this guide and change the size system?',
        details:
          'This guide uses ' +
          system.name +
          '. The product must use a compatible size system to assign it.',
        apply,
      });
    } else apply();
    return true;
  }

  function useGuide(guide: SizeGuideDetailDto) {
    if (guide.status !== 'ACTIVE' || !guide.currentPublishedRevisionId) return;
    state.setReferences((previous) => ({
      ...previous,
      sizeGuides: upsert(previous.sizeGuides, {
        id: guide.id,
        name: guide.name,
        status: guide.status,
        sizingDomainId: guide.sizingDomainId,
        sizeSystemId: guide.sizeSystemId,
        hasPublishedRevision: true,
      }),
    }));
    chooseGuide(guide);
  }

  function useLocation(location: WarehouseLocationDto) {
    state.setReferences((previous) => ({
      ...previous,
      locations: upsert(previous.locations, location),
    }));
    setStockLocationId(location.id);
    close();
    requestAnimationFrame(() =>
      (
        document.getElementById('opening-stock-' + location.id) ??
        document.getElementById('matrix-stock-location')
      )?.focus({ preventScroll: true }),
    );
  }

  const editor =
    target?.kind === 'color' ? (
      <ColorDialog open selectOnCreate onClose={close} onSaved={useColor} />
    ) : target?.kind === 'location' ? (
      <LocationForm inline={{ onClose: close, onCreated: useLocation }} />
    ) : target?.kind === 'system' || target?.kind === 'size' || target?.kind === 'guide' ? (
      <SizingDialog
        kind={target.kind}
        selectedSystem={state.sizeSystemId}
        guideId={workingGuideId}
        guideError={guideError}
        onStartNewGuide={() => rememberGuide('')}
        onGuideCreated={rememberGuide}
        onGuide={useGuide}
        onSystem={useSystem}
        onSize={useSize}
        onClose={close}
      />
    ) : target ? (
      <CatalogDialog
        target={target}
        categories={state.references.categories}
        sizeGuides={state.references.sizeGuides}
        onClose={close}
        onUse={useCatalog}
      />
    ) : null;

  const confirmation = (
    <AlertDialog
      open={Boolean(change)}
      onOpenChange={(visible) => {
        if (!visible) {
          setChange(undefined);
          if (!target) restoreFocus();
        }
      }}
    >
      {change ? (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{change.title}</AlertDialogTitle>
            <AlertDialogDescription>{change.details}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep current</AlertDialogCancel>
            <Button
              type="button"
              onClick={() => {
                change.apply();
                setChange(undefined);
                if (!target) restoreFocus();
              }}
            >
              Continue
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      ) : null}
    </AlertDialog>
  );

  return {
    open,
    allowed,
    recentSelection,
    undoSelection,
    forgetSelection,
    editor,
    confirmation,
    chooseType,
    chooseSystem,
    chooseGuide,
    workingGuideId,
    stockLocationId,
  };
}
