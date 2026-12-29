'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  canToggleInchCm,
  convertLengthValue,
  resolveDisplayUnit,
  unitShortLabel,
  type GuideCellValue,
  type GuideColumn,
  type MeasurementBasis,
  type SizeGuideContent,
  type SizingUnit,
} from '@maevelle/contracts/sizing';
import { Badge } from '@/components/ui/badge';

const BASIS_LABELS: Record<MeasurementBasis, string> = {
  GARMENT: 'Garment measurements',
  BODY: 'Body measurements',
  PRODUCT: 'Product dimensions',
};

function renderCellText(
  cell: GuideCellValue | undefined,
  column: GuideColumn,
  defaultUnit: SizingUnit,
  unitToggle: 'inch' | 'cm' | null,
): string {
  if (!cell) return '—';
  if (column.type === 'LABEL') return cell.text?.trim() || '—';

  const baseUnit = column.unit ?? defaultUnit;
  const targetUnit = resolveDisplayUnit(column, defaultUnit, unitToggle);
  const conv = (raw: string) =>
    targetUnit === baseUnit ? raw : convertLengthValue(raw, baseUnit, targetUnit);
  const approx = cell.isApproximate ? '≈' : '';
  const unitText = unitShortLabel(targetUnit);

  if (cell.exact !== undefined) return `${approx}${conv(cell.exact)} ${unitText}`;
  if (cell.min !== undefined && cell.max !== undefined) {
    return `${approx}${conv(cell.min)}–${conv(cell.max)} ${unitText}`;
  }
  if (cell.min !== undefined) return `${approx}≥${conv(cell.min)} ${unitText}`;
  if (cell.max !== undefined) return `${approx}≤${conv(cell.max)} ${unitText}`;
  return '—';
}

export function GuideCustomerPreviewV2({
  name,
  measurementBasis,
  defaultUnit,
  diagramImageUrl,
  fitNotes,
  instructions,
  content,
}: {
  readonly name: string;
  readonly measurementBasis: MeasurementBasis;
  readonly defaultUnit: SizingUnit;
  readonly diagramImageUrl?: string | null;
  readonly fitNotes?: string | null;
  readonly instructions?: string | null;
  readonly content: SizeGuideContent;
}) {
  const [activeSectionId, setActiveSectionId] = useState<string>(content.sections[0]?.id ?? '');
  const [diagramFailed, setDiagramFailed] = useState(false);

  useEffect(() => {
    setDiagramFailed(false);
  }, [diagramImageUrl]);

  const [unitToggle, setUnitToggle] = useState<'inch' | 'cm' | null>(
    defaultUnit === 'inch' || defaultUnit === 'cm' ? defaultUnit : 'inch',
  );

  const selectedSection =
    content.sections.find((s) => s.id === activeSectionId) ?? content.sections[0] ?? null;

  const showToggle = useMemo(
    () => (selectedSection ? canToggleInchCm(selectedSection.columns, defaultUnit) : false),
    [selectedSection, defaultUnit],
  );

  const instructionColumns = useMemo(
    () =>
      (selectedSection?.columns ?? []).filter((col) => col.howToMeasure?.trim()),
    [selectedSection],
  );

  return (
    <article className="overflow-hidden rounded-xl border border-border bg-card">
      <header className="space-y-3 border-b border-border p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-foreground">{name || 'Untitled guide'}</h2>
            <p className="text-xs text-muted-foreground">Customer-facing Storefront preview</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">{BASIS_LABELS[measurementBasis]}</Badge>
            {showToggle ? (
              <div
                className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5"
                role="group"
                aria-label="Measurement unit"
              >
                {(['inch', 'cm'] as const).map((unit) => {
                  const active = (unitToggle ?? 'inch') === unit;
                  return (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => setUnitToggle(unit)}
                      aria-pressed={active}
                      className={`min-h-8 rounded-md px-2.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-card text-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {unit === 'inch' ? 'in' : 'cm'}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        {(fitNotes?.trim() || instructions?.trim()) ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {fitNotes?.trim() ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs font-semibold text-foreground">Fit note</p>
                <p className="mt-1 whitespace-pre-line text-xs leading-5 text-muted-foreground">
                  {fitNotes}
                </p>
              </div>
            ) : null}
            {instructions?.trim() ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs font-semibold text-foreground">Before measuring</p>
                <p className="mt-1 whitespace-pre-line text-xs leading-5 text-muted-foreground">
                  {instructions}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      {content.sections.length > 1 ? (
        <div className="flex gap-1.5 overflow-x-auto border-b border-border bg-muted/20 px-4 py-2">
          {content.sections.map((section) => {
            const active = selectedSection?.id === section.id;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => setActiveSectionId(section.id)}
                className={`min-h-9 shrink-0 rounded-lg px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-card text-muted-foreground hover:text-foreground border border-border'
                }`}
              >
                {section.title}
              </button>
            );
          })}
        </div>
      ) : null}

      {!selectedSection || selectedSection.columns.length === 0 ? (
        <div className="p-8 text-center text-sm text-muted-foreground">
          Add columns and rows to preview this chart.
        </div>
      ) : (
        <div>
          {selectedSection.note?.trim() ? (
            <p className="border-b border-border bg-muted/10 px-4 py-2.5 text-xs text-muted-foreground">
              {selectedSection.note}
            </p>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="sticky left-0 z-10 border-r border-border bg-muted/90 px-4 py-3">
                    {selectedSection.mode === 'FIXED' ? 'Item' : 'Size'}
                  </th>
                  {selectedSection.columns.map((column) => (
                    <th key={column.id} className="px-4 py-3">
                      {column.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {selectedSection.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={selectedSection.columns.length + 1}
                      className="px-4 py-6 text-center text-xs text-muted-foreground"
                    >
                      No rows added yet.
                    </td>
                  </tr>
                ) : (
                  selectedSection.rows.map((row) => (
                    <tr key={row.id}>
                      <th className="sticky left-0 z-10 border-r border-border bg-card px-4 py-3 font-semibold text-foreground">
                        {row.label}
                      </th>
                      {selectedSection.columns.map((column) => (
                        <td
                          key={column.id}
                          className={`px-4 py-3 ${
                            column.type === 'MEASURE'
                              ? 'font-mono tabular-nums text-foreground'
                              : 'text-muted-foreground'
                          }`}
                        >
                          {renderCellText(row.cells[column.id], column, defaultUnit, unitToggle)}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {diagramImageUrl && !diagramFailed ? (
        <div className="border-t border-border bg-muted/10 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={diagramImageUrl}
            alt={`Measurement diagram for ${name}`}
            onError={() => setDiagramFailed(true)}
            className="mx-auto max-h-64 w-auto rounded-lg object-contain"
          />
        </div>
      ) : null}

      {instructionColumns.length > 0 ? (
        <footer className="space-y-2 border-t border-border bg-muted/20 p-4">
          <p className="text-xs font-semibold text-foreground">How to measure</p>
          <dl className="grid gap-2 sm:grid-cols-2">
            {instructionColumns.map((column) => (
              <div key={column.id} className="text-xs leading-5 text-muted-foreground">
                <dt className="inline font-semibold text-foreground">{column.name}: </dt>
                <dd className="inline">{column.howToMeasure}</dd>
              </div>
            ))}
          </dl>
        </footer>
      ) : null}
    </article>
  );
}
