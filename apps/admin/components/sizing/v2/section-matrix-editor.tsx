'use client';

import {
  ArrowDown,
  ArrowUp,
  Columns3,
  Edit2,
  Plus,
  Trash2,
  Undo2,
} from 'lucide-react';
import { type ClipboardEvent, useEffect, useState } from 'react';
import {
  COMMON_COLUMN_SUGGESTIONS,
  QUICK_SIZE_PRESETS,
  parseMeasureCellInput,
  type GuideCellValue,
  type GuideColumn,
  type GuideColumnType,
  type GuideRow,
  type GuideSection,
  type SizingUnit,
} from '@maevelle/contracts/sizing';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { PagePanel } from '@/components/ui/page-shell';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { SizingHelpTooltip } from './sizing-help';

function cellToInput(cell: GuideCellValue | undefined, col: GuideColumn): string {
  if (!cell) return '';
  if (col.type === 'LABEL') return cell.text ?? '';
  const approx = cell.isApproximate ? '~' : '';
  if (cell.exact !== undefined) return `${approx}${cell.exact}`;
  if (cell.min !== undefined && cell.max !== undefined) return `${approx}${cell.min}-${cell.max}`;
  return '';
}

function parseCell(raw: string, col: GuideColumn): GuideCellValue | null {
  if (col.type === 'LABEL') {
    const trimmed = raw.trim();
    return trimmed ? { text: trimmed } : null;
  }
  // Strip trailing unit tokens copied from supplier sheets (e.g. `38"`, `38 in`, `96 cm`).
  const cleaned = raw
    .trim()
    .replace(/\s*(?:inches|inch|in|"|″|cm|mm|m)$/i, '')
    .trim();
  return parseMeasureCellInput(cleaned);
}

interface SectionMatrixEditorProps {
  readonly section: GuideSection;
  readonly defaultUnit: SizingUnit;
  readonly editable: boolean;
  readonly onChange: (next: GuideSection) => void;
  readonly onHasErrorsChange?: (hasErrors: boolean) => void;
}

export function SectionMatrixEditor({
  section,
  defaultUnit,
  editable,
  onChange,
  onHasErrorsChange,
}: SectionMatrixEditorProps) {
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<GuideColumnType>('MEASURE');
  const [newRowLabel, setNewRowLabel] = useState('');
  const [cellErrors, setCellErrors] = useState<Record<string, string>>({});
  const [editingCol, setEditingCol] = useState<GuideColumn | null>(null);
  const [editingRow, setEditingRow] = useState<GuideRow | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{ label: string; section: GuideSection } | null>(
    null,
  );

  useEffect(() => {
    onHasErrorsChange?.(Object.keys(cellErrors).length > 0);
  }, [cellErrors, onHasErrorsChange]);

  function addColumn(name: string, type: GuideColumnType, unit?: SizingUnit) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const col: GuideColumn = {
      id: crypto.randomUUID(),
      name: trimmed,
      type,
      ...(type === 'MEASURE' ? { unit: unit ?? defaultUnit } : {}),
    };
    onChange({ ...section, columns: [...section.columns, col] });
    setNewColName('');
  }

  function saveColumnEdit(updated: GuideColumn) {
    onChange({
      ...section,
      columns: section.columns.map((c) => (c.id === updated.id ? updated : c)),
    });
    setEditingCol(null);
  }

  function removeColumn(col: GuideColumn) {
    setUndoSnapshot({ label: `Removed column "${col.name}"`, section });
    setCellErrors((prev) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.endsWith(`:${col.id}`)) next[k] = v;
      }
      return next;
    });
    const nextRows = section.rows.map((row) => {
      const nextCells = { ...row.cells };
      delete nextCells[col.id];
      return { ...row, cells: nextCells };
    });
    onChange({
      ...section,
      columns: section.columns.filter((c) => c.id !== col.id),
      rows: nextRows,
    });
    setEditingCol(null);
  }

  function addRow(label: string) {
    const trimmed = label.trim();
    if (!trimmed) return;
    onChange({
      ...section,
      rows: [...section.rows, { id: crypto.randomUUID(), label: trimmed, cells: {} }],
    });
    setNewRowLabel('');
  }

  function applyQuickRows(values: readonly string[]) {
    const existing = new Set(section.rows.map((r) => r.label.trim().toLowerCase()));
    const toAdd = values
      .filter((v) => !existing.has(v.toLowerCase()))
      .map((label) => ({ id: crypto.randomUUID(), label, cells: {} }));
    if (toAdd.length === 0) return;
    onChange({ ...section, rows: [...section.rows, ...toAdd] });
  }

  function moveRow(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= section.rows.length) return;
    const next = [...section.rows];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    onChange({ ...section, rows: next });
  }

  function removeRow(row: GuideRow) {
    setUndoSnapshot({ label: `Removed row "${row.label}"`, section });
    setCellErrors((prev) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(`${row.id}:`)) next[k] = v;
      }
      return next;
    });
    onChange({ ...section, rows: section.rows.filter((r) => r.id !== row.id) });
    setEditingRow(null);
  }

  function updateCell(rowId: string, col: GuideColumn, raw: string) {
    const key = `${rowId}:${col.id}`;
    try {
      const parsed = parseCell(raw, col);
      setCellErrors((prev) => {
        if (!(key in prev)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      onChange({
        ...section,
        rows: section.rows.map((row) => {
          if (row.id !== rowId) return row;
          const nextCells = { ...row.cells };
          if (parsed === null) delete nextCells[col.id];
          else nextCells[col.id] = parsed;
          return { ...row, cells: nextCells };
        }),
      });
    } catch (err) {
      setCellErrors((prev) => ({
        ...prev,
        [key]: err instanceof Error ? err.message : 'Invalid value',
      }));
    }
  }

  function handlePaste(
    event: ClipboardEvent<HTMLInputElement>,
    startRow: number,
    startCol: number,
  ) {
    const text = event.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n') && !text.includes('\r')) return;
    event.preventDefault();

    const matrix = text
      .replace(/\r/g, '')
      .split('\n')
      .filter((line, i, arr) => line.length > 0 || i < arr.length - 1)
      .map((line) => line.split('\t'));

    const nextRows = section.rows.map((row) => ({ ...row, cells: { ...row.cells } }));
    const errors: Record<string, string> = { ...cellErrors };

    for (let rOff = 0; rOff < matrix.length; rOff += 1) {
      const row = nextRows[startRow + rOff];
      if (!row) break;
      const line = matrix[rOff]!;
      for (let cOff = 0; cOff < line.length; cOff += 1) {
        const col = section.columns[startCol + cOff];
        if (!col) break;
        const raw = line[cOff] ?? '';
        const key = `${row.id}:${col.id}`;
        try {
          const parsed = parseCell(raw, col);
          delete errors[key];
          if (parsed === null) delete row.cells[col.id];
          else row.cells[col.id] = parsed;
        } catch (err) {
          errors[key] = err instanceof Error ? err.message : 'Invalid pasted value';
        }
      }
    }

    setCellErrors(errors);
    onChange({ ...section, rows: nextRows });
  }

  return (
    <div className="space-y-4">
      {/* Section meta */}
      {editable ? (
        <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_14rem_1fr]">
          <div className="space-y-1">
            <Label htmlFor={`sec-title-${section.id}`} className="text-xs">
              Section title
            </Label>
            <Input
              id={`sec-title-${section.id}`}
              value={section.title}
              onChange={(event) => onChange({ ...section, title: event.target.value })}
              placeholder="e.g. Size Chart, Top, Skirt, Dupatta"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`sec-mode-${section.id}`} className="inline-flex items-center gap-1.5 text-xs">
              <span>Section type</span>
              <SizingHelpTooltip
                label="About section type"
                content="Use Per size for garments (S, M, L, 52, EU 38). Use Fixed / One spec for dimensions shared across all sizes, like a Dupatta (2.5 m × 1.0 m) or Pouch."
              />
            </Label>
            <NativeSelect
              id={`sec-mode-${section.id}`}
              value={section.mode}
              onChange={(event) =>
                onChange({ ...section, mode: event.target.value as GuideSection['mode'] })
              }
            >
              <option value="PER_SIZE">Per size (S, M, L…)</option>
              <option value="FIXED">Fixed / One spec</option>
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`sec-note-${section.id}`} className="text-xs">
              Section note <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id={`sec-note-${section.id}`}
              value={section.note ?? ''}
              onChange={(event) => onChange({ ...section, note: event.target.value })}
              placeholder="e.g. Elastic waistband stretches +3 in"
            />
          </div>
        </div>
      ) : section.note ? (
        <p className="text-sm text-muted-foreground">{section.note}</p>
      ) : null}

      {undoSnapshot ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
          <span>{undoSnapshot.label}.</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 text-xs"
            onClick={() => {
              onChange(undoSnapshot.section);
              setCellErrors({});
              setUndoSnapshot(null);
            }}
          >
            <Undo2 className="size-3" /> Undo
          </Button>
        </div>
      ) : null}

      {/* Add column + quick suggestions */}
      {editable ? (
        <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1">
              <Label htmlFor={`new-col-${section.id}`} className="inline-flex items-center gap-1.5 text-xs">
                <span>Add column</span>
                <SizingHelpTooltip
                  label="About column types"
                  content="Measurement columns (Bust, Waist, Length) accept numbers/ranges and auto-convert in ↔ cm. Text / Label columns hold UK/US equivalents or recommended height."
                />
              </Label>
              <Input
                id={`new-col-${section.id}`}
                value={newColName}
                onChange={(event) => setNewColName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addColumn(newColName, newColType);
                  }
                }}
                placeholder="Type any column name (e.g. Bust, Sleeve, UK, Dupatta Width)"
              />
            </div>
            <NativeSelect
              aria-label="Column type"
              value={newColType}
              onChange={(event) => setNewColType(event.target.value as GuideColumnType)}
              className="sm:w-44"
            >
              <option value="MEASURE">Measurement ({defaultUnit})</option>
              <option value="LABEL">Text / Label (UK, Height)</option>
            </NativeSelect>
            <Button
              type="button"
              variant="outline"
              disabled={!newColName.trim()}
              onClick={() => addColumn(newColName, newColType)}
            >
              <Plus className="size-4" /> Add Column
            </Button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {COMMON_COLUMN_SUGGESTIONS.filter(
              (sug) =>
                !section.columns.some(
                  (col) => col.name.trim().toLowerCase() === sug.name.toLowerCase(),
                ),
            ).map((sug) => (
              <button
                key={sug.name}
                type="button"
                onClick={() => addColumn(sug.name, sug.type, sug.unit)}
                className="min-h-8 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                + {sug.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Desktop Spreadsheet Matrix */}
      <div className="hidden sm:block">
        <PagePanel className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-left text-xs">
              <thead className="border-b border-border bg-muted/40 font-semibold text-muted-foreground">
                <tr>
                  <th className="sticky left-0 z-10 min-w-44 border-r border-border bg-muted px-3 py-2.5">
                    {section.mode === 'FIXED' ? 'Item / Part' : 'Size Label'}
                  </th>
                  {section.columns.map((col) => (
                    <th key={col.id} className="min-w-32 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0">
                          <span className="text-foreground">{col.name}</span>
                          <div className="font-mono text-[10px] font-normal text-muted-foreground">
                            {col.type === 'MEASURE' ? col.unit ?? defaultUnit : 'label'}
                          </div>
                        </div>
                        {editable ? (
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="size-6 text-muted-foreground"
                            aria-label={`Edit ${col.name} column`}
                            onClick={() => setEditingCol(col)}
                          >
                            <Columns3 className="size-3" />
                          </Button>
                        ) : null}
                      </div>
                    </th>
                  ))}
                  {editable ? <th className="px-3 py-2.5 text-right">Row</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {section.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={section.columns.length + (editable ? 2 : 1)}
                      className="p-8 text-center text-sm text-muted-foreground"
                    >
                      No rows yet. Add sizes below or use a quick preset.
                    </td>
                  </tr>
                ) : (
                  section.rows.map((row, rowIndex) => (
                    <tr key={row.id} className="hover:bg-muted/20">
                      <td className="sticky left-0 z-10 border-r border-border bg-card px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-sm font-semibold text-foreground">
                              {row.label}
                            </span>
                            {row.aliases && row.aliases.length > 0 ? (
                              <p className="truncate text-[10px] text-muted-foreground">
                                Also matches: {row.aliases.join(', ')}
                              </p>
                            ) : null}
                          </div>
                          {editable ? (
                            <div className="flex items-center gap-0.5">
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                disabled={rowIndex === 0}
                                className="size-6"
                                onClick={() => moveRow(rowIndex, -1)}
                                aria-label={`Move ${row.label} up`}
                              >
                                <ArrowUp className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                disabled={rowIndex === section.rows.length - 1}
                                className="size-6"
                                onClick={() => moveRow(rowIndex, 1)}
                                aria-label={`Move ${row.label} down`}
                              >
                                <ArrowDown className="size-3" />
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      </td>

                      {section.columns.map((col, colIndex) => {
                        const key = `${row.id}:${col.id}`;
                        const err = cellErrors[key];
                        const display = cellToInput(row.cells[col.id], col);

                        return (
                          <td key={col.id} className="px-2 py-1.5">
                            {editable ? (
                              <div>
                                <Input
                                  data-sec={section.id}
                                  data-row={rowIndex}
                                  data-col={colIndex}
                                  defaultValue={display}
                                  key={`${key}:${display}`}
                                  placeholder={col.type === 'MEASURE' ? '38 or 36-38' : 'e.g. UK 8'}
                                  aria-label={`${row.label} ${col.name}`}
                                  onPaste={(event) => handlePaste(event, rowIndex, colIndex)}
                                  onBlur={(event) => {
                                    if (event.target.value !== display) {
                                      updateCell(row.id, col, event.target.value);
                                    }
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter') {
                                      event.preventDefault();
                                      updateCell(row.id, col, event.currentTarget.value);
                                      document
                                        .querySelector<HTMLInputElement>(
                                          `[data-sec="${section.id}"][data-row="${rowIndex + 1}"][data-col="${colIndex}"]`,
                                        )
                                        ?.focus();
                                    }
                                  }}
                                  className={`h-8 text-xs ${
                                    col.type === 'MEASURE' ? 'font-mono tabular-nums' : ''
                                  } ${err ? 'border-destructive' : 'border-transparent hover:border-border'}`}
                                />
                                {err ? <p className="mt-0.5 text-[10px] text-destructive">{err}</p> : null}
                              </div>
                            ) : (
                              <span
                                className={
                                  col.type === 'MEASURE'
                                    ? 'px-2 font-mono tabular-nums text-foreground'
                                    : 'px-2 text-muted-foreground'
                                }
                              >
                                {display || '—'}
                              </span>
                            )}
                          </td>
                        );
                      })}

                      {editable ? (
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-0.5">
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              className="size-7"
                              aria-label={`Edit ${row.label} row`}
                              onClick={() => setEditingRow(row)}
                            >
                              <Edit2 className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              className="size-7 text-muted-foreground hover:text-destructive"
                              aria-label={`Delete ${row.label} row`}
                              onClick={() => removeRow(row)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {editable ? (
            <div className="border-t border-border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
              Examples: <span className="font-mono text-foreground">38</span> (exact) ·{' '}
              <span className="font-mono text-foreground">36-38</span> (range) ·{' '}
              <span className="font-mono text-foreground">~38</span> (approx ≈) ·{' '}
              <span className="font-mono text-foreground">38&quot;</span> (units auto-cleaned).
              Paste blocks directly from Excel or Google Sheets. Press Enter to move down.
            </div>
          ) : null}
        </PagePanel>
      </div>

      {/* Mobile Row-Card Stack (opens full-height sheet per row!) */}
      <div className="space-y-2.5 sm:hidden">
        {section.rows.length === 0 ? (
          <PagePanel className="p-6 text-center text-sm text-muted-foreground">
            No rows yet. Add sizes below or use a quick preset.
          </PagePanel>
        ) : (
          section.rows.map((row) => (
            <button
              key={row.id}
              type="button"
              disabled={!editable}
              onClick={() => setEditingRow(row)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/40"
            >
              <div className="min-w-0">
                <p className="font-mono text-base font-semibold text-foreground">{row.label}</p>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {section.columns
                    .map((col) => `${col.name}: ${cellToInput(row.cells[col.id], col) || '—'}`)
                    .join(' · ')}
                </p>
              </div>
              {editable ? <Edit2 className="size-4 shrink-0 text-muted-foreground" /> : null}
            </button>
          ))
        )}
      </div>

      {/* Add row + quick size presets */}
      {editable ? (
        <div className="space-y-2.5 rounded-xl border border-border bg-card p-4">
          <div className="flex gap-2">
            <Input
              value={newRowLabel}
              onChange={(event) => setNewRowLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  addRow(newRowLabel);
                }
              }}
              placeholder={section.mode === 'FIXED' ? 'Add row (e.g. Standard)' : 'Add size label (e.g. S, M, L, EU 38)'}
              aria-label="New row label"
            />
            <Button type="button" disabled={!newRowLabel.trim()} onClick={() => addRow(newRowLabel)}>
              <Plus className="size-4" /> Add Row
            </Button>
          </div>
          {section.mode === 'PER_SIZE' ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">Quick add sizes:</span>
              {QUICK_SIZE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyQuickRows(preset.values)}
                  className="inline-flex min-h-8 items-center rounded-full border border-border bg-card px-2.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  + {preset.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Column edit sheet */}
      <Sheet open={Boolean(editingCol)} onOpenChange={(open) => !open && setEditingCol(null)}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle>Edit column</SheetTitle>
            <SheetDescription>Configure name, type, unit, and measuring tip.</SheetDescription>
          </SheetHeader>
          {editingCol ? (
            <ColumnEditorForm
              key={editingCol.id}
              column={editingCol}
              defaultUnit={defaultUnit}
              onSave={saveColumnEdit}
              onDelete={() => removeColumn(editingCol)}
              onCancel={() => setEditingCol(null)}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      {/* Row edit sheet (used on both Desktop aliases and Mobile value entry!) */}
      <Sheet open={Boolean(editingRow)} onOpenChange={(open) => !open && setEditingRow(null)}>
        <SheetContent side="right" className="gap-0 p-0 max-sm:h-dvh max-sm:max-h-dvh sm:max-w-md">
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle>Edit row: {editingRow?.label}</SheetTitle>
            <SheetDescription>
              Update the label, optional aliases, and every measurement for this row.
            </SheetDescription>
          </SheetHeader>
          {editingRow ? (
            <RowEditorForm
              key={editingRow.id}
              row={editingRow}
              columns={section.columns}
              defaultUnit={defaultUnit}
              onSave={(updated) => {
                onChange({
                  ...section,
                  rows: section.rows.map((r) => (r.id === updated.id ? updated : r)),
                });
                setEditingRow(null);
              }}
              onDelete={() => removeRow(editingRow)}
              onCancel={() => setEditingRow(null)}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ColumnEditorForm({
  column,
  defaultUnit,
  onSave,
  onDelete,
  onCancel,
}: {
  column: GuideColumn;
  defaultUnit: SizingUnit;
  onSave: (col: GuideColumn) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(column.name);
  const [type, setType] = useState<GuideColumnType>(column.type);
  const [unit, setUnit] = useState<SizingUnit>(column.unit ?? defaultUnit);
  const [howToMeasure, setHowToMeasure] = useState(column.howToMeasure ?? '');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="space-y-4 px-5 py-4">
        <div className="space-y-1.5">
          <Label htmlFor="col-edit-name">Column name</Label>
          <Input id="col-edit-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="col-edit-type">Column type</Label>
          <NativeSelect
            id="col-edit-type"
            value={type}
            onChange={(e) => setType(e.target.value as GuideColumnType)}
          >
            <option value="MEASURE">Measurement (numeric / range, unit-convertible)</option>
            <option value="LABEL">Text / Label (UK, US, Height range)</option>
          </NativeSelect>
        </div>
        {type === 'MEASURE' ? (
          <div className="space-y-1.5">
            <Label htmlFor="col-edit-unit">Unit</Label>
            <NativeSelect
              id="col-edit-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value as SizingUnit)}
            >
              <option value="inch">Inches (inch)</option>
              <option value="cm">Centimeters (cm)</option>
              <option value="mm">Millimeters (mm)</option>
              <option value="m">Meters (m)</option>
            </NativeSelect>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="col-edit-tip">
            How to measure <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id="col-edit-tip"
            rows={3}
            value={howToMeasure}
            onChange={(e) => setHowToMeasure(e.target.value)}
            placeholder="Shown to shoppers inside the Size & Fit Guide."
          />
        </div>
      </SheetBody>
      <SheetFooter className="border-t border-border px-5 py-3 sm:flex-row sm:justify-between">
        <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onDelete}>
          <Trash2 className="size-3.5" /> Remove column
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!name.trim()}
            onClick={() =>
              onSave({
                id: column.id,
                name: name.trim(),
                type,
                ...(type === 'MEASURE' ? { unit } : {}),
                ...(howToMeasure.trim() ? { howToMeasure: howToMeasure.trim() } : {}),
              })
            }
          >
            Save
          </Button>
        </div>
      </SheetFooter>
    </div>
  );
}

function RowEditorForm({
  row,
  columns,
  defaultUnit,
  onSave,
  onDelete,
  onCancel,
}: {
  row: GuideRow;
  columns: readonly GuideColumn[];
  defaultUnit: SizingUnit;
  onSave: (row: GuideRow) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState(row.label);
  const [aliasesText, setAliasesText] = useState((row.aliases ?? []).join(', '));
  const [draftValues, setDraftValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(columns.map((col) => [col.id, cellToInput(row.cells[col.id], col)])),
  );
  const [error, setError] = useState('');

  function submit() {
    if (!label.trim()) {
      setError('Row label is required.');
      return;
    }
    const nextCells: Record<string, GuideCellValue> = {};
    for (const col of columns) {
      try {
        const parsed = parseCell(draftValues[col.id] ?? '', col);
        if (parsed) nextCells[col.id] = parsed;
      } catch (err) {
        setError(`${col.name}: ${err instanceof Error ? err.message : 'Invalid value'}`);
        return;
      }
    }
    const aliases = aliasesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    onSave({
      id: row.id,
      label: label.trim(),
      ...(aliases.length > 0 ? { aliases } : {}),
      cells: nextCells,
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="space-y-4 px-5 py-4">
        {error ? (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="row-edit-label">Size / row label</Label>
          <Input id="row-edit-label" value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="row-edit-aliases" className="inline-flex items-center gap-1.5">
            <span>
              Extra match names <span className="font-normal text-muted-foreground">(optional, comma-separated)</span>
            </span>
            <SizingHelpTooltip
              label="About extra match names"
              content="Common variants like S/Small, 2XL/XXL, and Free Size/One Size already match automatically. Use this for custom labels like 'Med, 38'."
            />
          </Label>
          <Input
            id="row-edit-aliases"
            value={aliasesText}
            onChange={(e) => setAliasesText(e.target.value)}
            placeholder="e.g. Med, 38"
          />
        </div>
        <div className="space-y-3 border-t border-border pt-3">
          {columns.map((col) => (
            <div key={col.id} className="space-y-1">
              <Label htmlFor={`row-cell-${col.id}`} className="text-xs">
                {col.name}{' '}
                <span className="font-mono font-normal text-muted-foreground">
                  {col.type === 'MEASURE' ? `(${col.unit ?? defaultUnit})` : '(text)'}
                </span>
              </Label>
              <Input
                id={`row-cell-${col.id}`}
                value={draftValues[col.id] ?? ''}
                onChange={(e) =>
                  setDraftValues((prev) => ({ ...prev, [col.id]: e.target.value }))
                }
                placeholder={col.type === 'MEASURE' ? 'e.g. 38 or 36-38' : 'e.g. UK 8'}
                className={col.type === 'MEASURE' ? 'font-mono tabular-nums' : ''}
              />
            </div>
          ))}
        </div>
      </SheetBody>
      <SheetFooter className="border-t border-border px-5 py-3 sm:flex-row sm:justify-between">
        <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onDelete}>
          <Trash2 className="size-3.5" /> Remove row
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={submit}>
            Save row
          </Button>
        </div>
      </SheetFooter>
    </div>
  );
}
