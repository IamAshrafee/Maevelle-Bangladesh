'use client';

import type { PublicSizeGuideDto, SizingSubjectTypeDto } from '@maevelle/contracts';
import type { RefObject } from 'react';
import { useEffect, useId, useMemo, useState } from 'react';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';

type ConvertibleUnit = 'cm' | 'inch';

const MEASUREMENT_BASIS_LABELS: Record<SizingSubjectTypeDto, string> = {
  BODY: 'Body measurements',
  GARMENT: 'Garment measurements',
  PRODUCT: 'Product measurements',
};

export function convertGuideMeasurement(
  value: string,
  from: ConvertibleUnit,
  to: ConvertibleUnit,
): string {
  if (from === to) return value;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return value;
  const converted = from === 'inch' ? parsed * 2.54 : parsed / 2.54;
  return converted.toFixed(Number.isInteger(converted) ? 0 : 2).replace(/\.00$/, '');
}

function formatValue(
  value: PublicSizeGuideDto['rows'][number]['values'][number],
  displayUnit: ConvertibleUnit | null,
): string {
  const targetUnit =
    displayUnit && (value.unit === 'cm' || value.unit === 'inch') ? displayUnit : value.unit;
  const convert = (raw: string) =>
    displayUnit && (value.unit === 'cm' || value.unit === 'inch')
      ? convertGuideMeasurement(raw, value.unit, displayUnit)
      : raw;
  const marker = value.isApproximate ? '≈' : '';

  if (value.exact !== undefined) return `${marker}${convert(value.exact)} ${targetUnit}`;
  if (value.min !== undefined && value.max !== undefined) {
    return `${marker}${convert(value.min)}–${convert(value.max)} ${targetUnit}`;
  }
  return '—';
}

function basisLabel(basis: SizingSubjectTypeDto): string {
  return MEASUREMENT_BASIS_LABELS[basis];
}

export interface SizeGuideDialogProps {
  readonly guide?: PublicSizeGuideDto | null;
  readonly productTitle: string;
  readonly selectedSizeLabel?: string | undefined;
  readonly onSelectSize?: (label: string, productOptionValueId: string) => void;
  readonly isOpen?: boolean;
  readonly onClose?: () => void;
  /** Kept optional for backwards compatibility; BottomSheet manages modality internally. */
  readonly dialogRef?: RefObject<HTMLDialogElement | null>;
}

/** Customer fit guidance rendered inside the unified gestural BottomSheet / desktop modal. */
export function SizeGuideDialog({
  guide,
  productTitle,
  selectedSizeLabel,
  onSelectSize,
  isOpen = false,
  onClose,
}: SizeGuideDialogProps) {
  const titleId = useId();
  const [displayUnit, setDisplayUnit] = useState<ConvertibleUnit | null>(null);

  const canConvertUnits = useMemo(() => {
    if (!guide || guide.rows.length === 0) return false;
    const units = guide.rows.flatMap((row) => row.values.map((value) => value.unit));
    return units.length > 0 && units.every((unit) => unit === 'cm' || unit === 'inch');
  }, [guide]);

  useEffect(() => {
    if (!guide || !canConvertUnits) {
      setDisplayUnit(null);
      return;
    }
    setDisplayUnit(guide.rows[0]?.values[0]?.unit === 'inch' ? 'inch' : 'cm');
  }, [canConvertUnits, guide]);

  if (!guide) return null;

  const instructionColumns = guide.columns.filter((column) => column.instructions);
  const selectedRow = guide.rows.find(
    (row) => row.label.trim().toLocaleLowerCase() === selectedSizeLabel?.trim().toLocaleLowerCase(),
  );

  function selectRow(row: PublicSizeGuideDto['rows'][number]) {
    if (!row.isSelectable || !row.productOptionValueId || !onSelectSize) return;
    onSelectSize(row.label, row.productOptionValueId);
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
            Done
          </Button>
        </div>
      }
      headingId={titleId}
      isOpen={isOpen}
      onClose={() => onClose?.()}
      size="xl"
      subtitle={`${basisLabel(guide.measurementBasis)} for ${productTitle}`}
      title={guide.name}
    >
      <div className="space-y-6">
        {(guide.fitNotes || guide.instructions) && (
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
        )}

        <section aria-labelledby={`${titleId}-chart`}>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3
                id={`${titleId}-chart`}
                className="font-headline-sm text-base font-semibold text-on-surface"
              >
                {basisLabel(guide.measurementBasis)}
              </h3>
              <p className="mt-0.5 font-body-sm text-xs text-on-surface-variant">
                Measurements marked ≈ are approximate.
              </p>
            </div>
            {canConvertUnits && displayUnit ? (
              <div
                className="inline-flex rounded-xl bg-surface-container p-1"
                aria-label="Measurement unit"
              >
                {(['inch', 'cm'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={displayUnit === unit}
                    className={cx(
                      'min-h-9 cursor-pointer select-none rounded-lg px-3 font-label-sm text-xs font-semibold press-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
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
                    className="sticky left-0 z-10 min-w-24 border-r border-border/60 bg-surface-container-low px-3 py-3 font-label-sm text-xs font-bold uppercase tracking-wider text-on-surface"
                  >
                    Size
                  </th>
                  {guide.columns.map((column) => (
                    <th
                      key={column.id}
                      scope="col"
                      className="min-w-32 px-3 py-3 font-label-sm text-xs font-bold text-on-surface"
                    >
                      {column.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {guide.rows.map((row) => {
                  const selected = row.id === selectedRow?.id;
                  return (
                    <tr key={row.id} className={selected ? 'bg-primary-fixed/35' : undefined}>
                      <th
                        scope="row"
                        className={cx(
                          'sticky left-0 z-10 border-r border-border/60 px-3 py-3 font-label-md font-semibold',
                          selected
                            ? 'bg-primary-fixed text-primary'
                            : 'bg-surface-container-lowest text-on-surface',
                        )}
                      >
                        {row.isSelectable && row.productOptionValueId && onSelectSize ? (
                          <button
                            type="button"
                            aria-pressed={selected}
                            className="min-h-9 min-w-11 cursor-pointer select-none rounded-lg px-2 text-left underline-offset-4 press-chip hover:bg-primary-fixed hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                            onClick={() => selectRow(row)}
                          >
                            {row.label}
                          </button>
                        ) : (
                          row.label
                        )}
                      </th>
                      {guide.columns.map((column) => {
                        const value = row.values.find(
                          (candidate) => candidate.columnId === column.id,
                        );
                        return (
                          <td
                            key={column.id}
                            className="px-3 py-3 text-body-md tabular-nums text-on-surface-variant"
                          >
                            {value ? formatValue(value, displayUnit) : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {guide.rows.some((row) => row.isSelectable) ? (
            <p className="mt-2 font-body-sm text-xs text-on-surface-variant">
              Choose a linked size in the first column to apply it to this Product.
            </p>
          ) : null}
        </section>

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
                    {column.instructions}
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
