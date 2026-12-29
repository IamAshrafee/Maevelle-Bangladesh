'use client';

import {
  canToggleInchCm,
  convertLengthValue,
  resolveDisplayUnit,
  unitShortLabel,
  type GuideCellValue,
  type GuideColumn,
  type MeasurementBasis,
  type ProductFitFeedback,
  type PublicGuideRowV2Dto,
  type PublicSizeGuideV2Dto,
  type SizingUnit,
} from '@maevelle/contracts/sizing';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { CheckIcon } from '@/components/ui/icons';

const MEASUREMENT_BASIS_LABELS: Record<MeasurementBasis, string> = {
  BODY: 'Body measurements',
  GARMENT: 'Garment measurements',
  PRODUCT: 'Product dimensions',
};

const FIT_FEEDBACK_LABELS: Record<ProductFitFeedback, string> = {
  RUNS_SMALL: 'Runs small',
  TRUE_TO_SIZE: 'True to size',
  RUNS_LARGE: 'Runs large',
};

function formatCell(
  cell: GuideCellValue | undefined,
  column: GuideColumn,
  defaultUnit: SizingUnit,
  displayUnit: 'inch' | 'cm' | null,
): string {
  if (!cell) return '—';
  if (column.type === 'LABEL') return cell.text?.trim() || '—';

  const baseUnit = column.unit ?? defaultUnit;
  const targetUnit = resolveDisplayUnit(column, defaultUnit, displayUnit);
  const conv = (raw: string) =>
    targetUnit === baseUnit ? raw : convertLengthValue(raw, baseUnit, targetUnit);
  const approx = cell.isApproximate ? '≈' : '';
  const suffix = unitShortLabel(targetUnit);

  if (cell.exact !== undefined) return `${approx}${conv(cell.exact)} ${suffix}`;
  if (cell.min !== undefined && cell.max !== undefined) {
    return `${approx}${conv(cell.min)}–${conv(cell.max)} ${suffix}`;
  }
  if (cell.min !== undefined) return `${approx}≥${conv(cell.min)} ${suffix}`;
  if (cell.max !== undefined) return `${approx}≤${conv(cell.max)} ${suffix}`;
  return '—';
}

export interface SizeGuideDialogProps {
  readonly guide?: PublicSizeGuideV2Dto | null;
  readonly productTitle: string;
  readonly selectedOptionValueId?: string | undefined;
  readonly selectedSizeLabel?: string | undefined;
  readonly optionValueState?: (optionValueId: string) => 'available' | 'out-of-stock' | 'unavailable';
  readonly onSelectSize?: (label: string, productOptionValueId: string) => void;
  readonly isOpen?: boolean;
  readonly onClose?: () => void;
  /** Kept optional for backwards compatibility; BottomSheet manages modality internally. */
  readonly dialogRef?: RefObject<HTMLDialogElement | null>;
}

/**
 * Customer Size & Fit Guide rendered inside the unified BottomSheet / desktop modal.
 * Supports multi-section tabs with keyboard navigation, FIXED specs, section-scoped
 * unit conversion (in <-> cm), product fit feedback, diagrams, and live stock state.
 */
export function SizeGuideDialog({
  guide,
  productTitle,
  selectedOptionValueId,
  selectedSizeLabel,
  optionValueState,
  onSelectSize,
  isOpen = false,
  onClose,
}: SizeGuideDialogProps) {
  const titleId = useId();
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [activeSectionId, setActiveSectionId] = useState<string>('');
  const [displayUnit, setDisplayUnit] = useState<'inch' | 'cm' | null>(null);
  const [diagramFailed, setDiagramFailed] = useState(false);

  useEffect(() => {
    setDiagramFailed(false);
  }, [guide?.diagramImageUrl]);

  const guideSupportsInchCm = useMemo(() => {
    if (!guide) return false;
    return guide.sections.some((section) => canToggleInchCm(section.columns, guide.defaultUnit));
  }, [guide]);

  useEffect(() => {
    if (!guide) {
      setActiveSectionId('');
      setDisplayUnit(null);
      return;
    }
    setActiveSectionId(guide.sections[0]?.id ?? '');
    if (!guideSupportsInchCm) {
      setDisplayUnit(null);
      return;
    }
    const hasCmColumn = guide.sections.some((s) =>
      s.columns.some((c) => c.type === 'MEASURE' && (c.unit ?? guide.defaultUnit) === 'cm'),
    );
    const hasInchColumn = guide.sections.some((s) =>
      s.columns.some((c) => c.type === 'MEASURE' && (c.unit ?? guide.defaultUnit) === 'inch'),
    );
    setDisplayUnit(
      guide.defaultUnit === 'inch' || guide.defaultUnit === 'cm'
        ? guide.defaultUnit
        : hasCmColumn && !hasInchColumn
          ? 'cm'
          : 'inch',
    );
  }, [guide, guideSupportsInchCm]);

  if (!guide || guide.sections.length === 0) return null;

  const activeSection =
    guide.sections.find((s) => s.id === activeSectionId) ?? guide.sections[0]!;
  // Only show the in/cm toggle when switching actually converts values in the active section.
  const canConvertActiveSection = canToggleInchCm(activeSection.columns, guide.defaultUnit);
  const instructionColumns = activeSection.columns.filter((c) => c.howToMeasure?.trim());
  const normalizedSelected = selectedSizeLabel?.trim().toLocaleLowerCase();
  const activeTabId = `${titleId}-tab-${activeSection.id}`;
  const activePanelId = `${titleId}-panel-${activeSection.id}`;

  function selectRow(row: PublicGuideRowV2Dto) {
    if (!row.productOptionValueId || !onSelectSize) return;
    onSelectSize(row.label, row.productOptionValueId);
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (!guide || guide.sections.length < 2) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % guide.sections.length;
    else if (event.key === 'ArrowLeft')
      nextIndex = (currentIndex - 1 + guide.sections.length) % guide.sections.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = guide.sections.length - 1;
    if (nextIndex === -1) return;

    event.preventDefault();
    const target = guide.sections[nextIndex]!;
    setActiveSectionId(target.id);
    tabRefs.current.get(target.id)?.focus();
  }

  return (
    <BottomSheet
      contentClassName="px-4 py-5 sm:px-6 sm:py-6"
      desktopVariant="center"
      footer={
        <div className="flex justify-end">
          <Button
            className="w-full rounded-full px-6 sm:w-auto"
            onClick={() => onClose?.()}
            variant="primary"
          >
            {selectedSizeLabel ? `Done · ${selectedSizeLabel}` : 'Done'}
          </Button>
        </div>
      }
      headingId={titleId}
      isOpen={isOpen}
      onClose={() => onClose?.()}
      size="xl"
      subtitle={`${MEASUREMENT_BASIS_LABELS[guide.measurementBasis]} for ${productTitle}`}
      title={guide.name}
    >
      <div className="space-y-5">
        {/* Product-level fit badge & model note */}
        {guide.productFitFeedback || guide.productModelNote ? (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/60 bg-surface-container-low px-4 py-3 text-xs">
            {guide.productFitFeedback ? (
              <span className="rounded-full bg-primary-fixed px-2.5 py-1 font-semibold text-primary">
                {FIT_FEEDBACK_LABELS[guide.productFitFeedback]}
              </span>
            ) : null}
            {guide.productModelNote ? (
              <span className="text-on-surface-variant">{guide.productModelNote}</span>
            ) : null}
          </div>
        ) : null}

        {/* Fit notes / before measuring */}
        {(guide.fitNotes || guide.instructions) ? (
          <section className="grid gap-3 sm:grid-cols-2" aria-label="Fit guidance">
            {guide.fitNotes ? (
              <div className="rounded-2xl border border-border/60 bg-surface-container-low p-4">
                <h3 className="font-label-md text-sm font-semibold text-on-surface">Fit note</h3>
                <p className="mt-1.5 whitespace-pre-line font-body-sm text-sm leading-6 text-on-surface-variant">
                  {guide.fitNotes}
                </p>
              </div>
            ) : null}
            {guide.instructions ? (
              <div className="rounded-2xl border border-border/60 bg-surface-container-low p-4">
                <h3 className="font-label-md text-sm font-semibold text-on-surface">
                  Before measuring
                </h3>
                <p className="mt-1.5 whitespace-pre-line font-body-sm text-sm leading-6 text-on-surface-variant">
                  {guide.instructions}
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Multi-section switcher */}
        {guide.sections.length > 1 ? (
          <div
            className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]"
            role="tablist"
            aria-label="Guide sections"
            data-sheet-no-drag=""
          >
            {guide.sections.map((section, index) => {
              const active = section.id === activeSection.id;
              return (
                <button
                  key={section.id}
                  ref={(node) => {
                    if (node) tabRefs.current.set(section.id, node);
                    else tabRefs.current.delete(section.id);
                  }}
                  id={`${titleId}-tab-${section.id}`}
                  type="button"
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  aria-controls={`${titleId}-panel-${section.id}`}
                  onClick={() => setActiveSectionId(section.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={cx(
                    'min-h-10 shrink-0 cursor-pointer rounded-full px-4 text-xs font-semibold transition-colors press-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                    active
                      ? 'bg-primary text-white'
                      : 'bg-surface-container text-on-surface-variant hover:text-on-surface',
                  )}
                >
                  {section.title}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Active chart section */}
        <section
          id={guide.sections.length > 1 ? activePanelId : undefined}
          role={guide.sections.length > 1 ? 'tabpanel' : undefined}
          aria-labelledby={guide.sections.length > 1 ? activeTabId : `${titleId}-chart`}
        >
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3
                id={`${titleId}-chart`}
                className="font-headline-sm text-base font-semibold text-on-surface"
              >
                {guide.sections.length > 1
                  ? activeSection.title
                  : MEASUREMENT_BASIS_LABELS[guide.measurementBasis]}
              </h3>
              <p className="mt-0.5 font-body-sm text-xs text-on-surface-variant">
                {activeSection.note || 'Measurements marked ≈ are approximate.'}
              </p>
            </div>
            {canConvertActiveSection && displayUnit ? (
              <div
                className="inline-flex rounded-xl bg-surface-container p-1"
                role="group"
                aria-label="Measurement unit"
              >
                {(['inch', 'cm'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={displayUnit === unit}
                    className={cx(
                      'min-h-9 min-w-10 cursor-pointer select-none rounded-lg px-3 font-label-sm text-xs font-semibold press-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                      displayUnit === unit
                        ? 'bg-surface-container-lowest text-primary shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface',
                    )}
                    onClick={() => setDisplayUnit(unit)}
                  >
                    {unit === 'inch' ? 'in' : 'cm'}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div
            className="overflow-x-auto rounded-2xl border border-border/60 bg-surface-container-lowest [scrollbar-width:thin]"
            data-sheet-no-drag=""
          >
            <table className="w-full min-w-max border-collapse text-left font-body-sm text-sm">
              <thead className="bg-surface-container-low">
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 min-w-28 border-r border-border/60 bg-surface-container-low px-3 py-3 font-label-sm text-xs font-bold uppercase tracking-wider text-on-surface shadow-[4px_0_8px_-4px_rgba(0,0,0,0.08)]"
                  >
                    {activeSection.mode === 'FIXED' ? 'Item' : 'Size'}
                  </th>
                  {activeSection.columns.map((column) => (
                    <th
                      key={column.id}
                      scope="col"
                      className="min-w-28 px-3 py-3 font-label-sm text-xs font-bold text-on-surface"
                    >
                      {column.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {activeSection.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeSection.columns.length + 1}
                      className="px-4 py-6 text-center text-xs text-on-surface-variant"
                    >
                      No measurements published for this section.
                    </td>
                  </tr>
                ) : (
                  activeSection.rows.map((row) => {
                    const selected = selectedOptionValueId
                      ? row.productOptionValueId === selectedOptionValueId
                      : Boolean(normalizedSelected) &&
                        row.label.trim().toLocaleLowerCase() === normalizedSelected;
                    const state =
                      row.productOptionValueId && optionValueState
                        ? optionValueState(row.productOptionValueId)
                        : null;
                    const isOutOfStock = state === 'out-of-stock';
                    const isUnavailable = state === 'unavailable';
                    const isUncarried = row.matchStatus === 'UNCARRIED';
                    const isSelectable =
                      Boolean(row.productOptionValueId && onSelectSize) && !isUnavailable;

                    return (
                      <tr
                        key={row.id}
                        className={cx(
                          selected && 'bg-primary-fixed/35',
                          (isUncarried || isUnavailable) && 'opacity-55',
                        )}
                      >
                        <th
                          scope="row"
                          className={cx(
                            'sticky left-0 z-10 border-r border-border/60 px-3 py-3 font-label-md font-semibold shadow-[4px_0_8px_-4px_rgba(0,0,0,0.08)]',
                            selected
                              ? 'bg-primary-fixed text-primary'
                              : 'bg-surface-container-lowest text-on-surface',
                          )}
                        >
                          <div className="flex flex-col items-start gap-0.5">
                            {isSelectable ? (
                              <button
                                type="button"
                                aria-pressed={selected}
                                className={cx(
                                  'inline-flex min-h-9 min-w-11 cursor-pointer select-none items-center gap-1 rounded-lg px-2 text-left underline-offset-4 press-chip hover:bg-primary-fixed hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                                  isOutOfStock && 'line-through opacity-70',
                                )}
                                onClick={() => selectRow(row)}
                              >
                                {selected ? (
                                  <CheckIcon aria-hidden="true" size={13} className="shrink-0" />
                                ) : null}
                                <span>{row.label}</span>
                              </button>
                            ) : (
                              <span
                                className={cx(
                                  'inline-flex items-center gap-1 px-1',
                                  (isUncarried || isUnavailable) && 'line-through',
                                )}
                              >
                                {row.label}
                              </span>
                            )}
                            {isOutOfStock ? (
                              <span className="px-2 text-[10px] font-medium text-danger">
                                Out of stock
                              </span>
                            ) : isUnavailable ? (
                              <span className="px-1 text-[10px] font-normal text-on-surface-variant">
                                Not in this option
                              </span>
                            ) : isUncarried ? (
                              <span className="px-1 text-[10px] font-normal text-on-surface-variant">
                                Not offered
                              </span>
                            ) : null}
                          </div>
                        </th>
                        {activeSection.columns.map((column) => (
                          <td
                            key={column.id}
                            className={cx(
                              'px-3 py-3 text-body-md',
                              column.type === 'MEASURE'
                                ? 'tabular-nums text-on-surface'
                                : 'text-on-surface-variant',
                            )}
                          >
                            {formatCell(row.cells[column.id], column, guide.defaultUnit, displayUnit)}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {activeSection.rows.some((r) => r.matchStatus === 'MATCHED') ? (
            <p className="mt-2 font-body-sm text-xs text-on-surface-variant">
              Tap an available size in the first column to select it for this product.
            </p>
          ) : null}
        </section>

        {/* Diagram image */}
        {guide.diagramImageUrl && !diagramFailed ? (
          <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-container-low p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={guide.diagramImageUrl}
              alt={`How to measure guide for ${guide.name}`}
              onError={() => setDiagramFailed(true)}
              className="mx-auto max-h-72 w-auto rounded-lg object-contain"
            />
          </div>
        ) : null}

        {/* How to measure */}
        {instructionColumns.length > 0 ? (
          <section aria-labelledby={`${titleId}-measure`}>
            <h3
              id={`${titleId}-measure`}
              className="font-headline-sm text-base font-semibold text-on-surface"
            >
              How to measure
            </h3>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2">
              {instructionColumns.map((column) => (
                <div
                  key={column.id}
                  className="rounded-xl border border-border/60 bg-surface-container-low p-3.5"
                >
                  <dt className="font-label-md text-sm font-semibold text-on-surface">
                    {column.name}
                  </dt>
                  <dd className="mt-1 font-body-sm text-sm leading-6 text-on-surface-variant">
                    {column.howToMeasure}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
      </div>
    </BottomSheet>
  );
}

export { SizeGuideDialog as ProductSizeGuideDrawerModal };
