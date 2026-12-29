import type { GuideCellValue, SizeGuideContent, SizingUnit } from './types.js';

export const SIZING_UNITS: readonly SizingUnit[] = ['inch', 'cm', 'mm', 'm'];
export const MAX_GUIDE_SECTIONS = 10;
export const MAX_COLUMNS_PER_SECTION = 25;
export const MAX_ROWS_PER_SECTION = 60;

const DECIMAL_PATTERN = /^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,3})?$/;

export function isValidDecimalString(value: string): boolean {
  return DECIMAL_PATTERN.test(value.trim());
}

/**
 * Parses inline cell input for MEASURE columns:
 * - `"38"` / `"38.5"` -> `{ exact: "38.5" }`
 * - `"36-38"` / `"36–38"` -> `{ min: "36", max: "38" }`
 * - `"~38"` / `"~36-38"` -> adds `isApproximate: true`
 * - `""` -> `null` (clears cell)
 */
export function parseMeasureCellInput(raw: string): GuideCellValue | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isApproximate = trimmed.startsWith('~') || trimmed.startsWith('≈');
  const body = isApproximate ? trimmed.slice(1).trim() : trimmed;
  if (!body) throw new Error('Enter a number or min–max range after ~.');

  const rangeMatch = body.match(/^([0-9]+(?:\.[0-9]{1,3})?)\s*[-–—]\s*([0-9]+(?:\.[0-9]{1,3})?)$/);
  if (rangeMatch) {
    const min = rangeMatch[1]!;
    const max = rangeMatch[2]!;
    if (!isValidDecimalString(min) || !isValidDecimalString(max)) {
      throw new Error('Use non-negative numbers with at most 3 decimal places.');
    }
    if (Number(min) > Number(max)) {
      throw new Error('Minimum value cannot be greater than maximum value.');
    }
    return {
      min,
      max,
      ...(isApproximate ? { isApproximate: true } : {}),
    };
  }

  if (!isValidDecimalString(body)) {
    throw new Error('Enter a number (e.g. 38), a range (e.g. 36–38), or prefix with ~.');
  }

  return {
    exact: body,
    ...(isApproximate ? { isApproximate: true } : {}),
  };
}

export function formatCellValue(cell: GuideCellValue | undefined, displayUnit?: SizingUnit): string {
  if (!cell) return '—';
  if (cell.text !== undefined) return cell.text.trim() || '—';
  const approx = cell.isApproximate ? '≈' : '';
  const suffix = displayUnit ? ` ${displayUnit === 'inch' ? 'in' : displayUnit}` : '';
  if (cell.exact !== undefined) return `${approx}${cell.exact}${suffix}`;
  if (cell.min !== undefined && cell.max !== undefined) {
    return `${approx}${cell.min}–${cell.max}${suffix}`;
  }
  if (cell.min !== undefined) return `${approx}≥${cell.min}${suffix}`;
  if (cell.max !== undefined) return `${approx}≤${cell.max}${suffix}`;
  return '—';
}

export function validateSizeGuideContent(
  content: SizeGuideContent,
  options: { requirePublishable?: boolean } = {},
): readonly string[] {
  const errors: string[] = [];

  if (!Array.isArray(content.sections)) {
    return ['Guide sections must be a list.'];
  }
  if (content.sections.length > MAX_GUIDE_SECTIONS) {
    errors.push(`A guide can contain at most ${MAX_GUIDE_SECTIONS} sections.`);
  }
  if (options.requirePublishable && content.sections.length === 0) {
    errors.push('Add at least one chart section before publishing.');
  }

  const seenSectionIds = new Set<string>();
  for (let sIdx = 0; sIdx < content.sections.length; sIdx += 1) {
    const section = content.sections[sIdx]!;
    const sLabel = section.title.trim() || `Section ${sIdx + 1}`;
    if (!section.id.trim()) errors.push(`${sLabel} is missing an id.`);
    if (seenSectionIds.has(section.id)) errors.push(`Duplicate section id found for "${sLabel}".`);
    seenSectionIds.add(section.id);

    if (!section.title.trim()) errors.push(`Section ${sIdx + 1} needs a title.`);
    if (section.columns.length > MAX_COLUMNS_PER_SECTION) {
      errors.push(`"${sLabel}" can have at most ${MAX_COLUMNS_PER_SECTION} columns.`);
    }
    if (section.rows.length > MAX_ROWS_PER_SECTION) {
      errors.push(`"${sLabel}" can have at most ${MAX_ROWS_PER_SECTION} rows.`);
    }
    if (options.requirePublishable) {
      if (section.columns.length === 0) {
        errors.push(`"${sLabel}" needs at least one measurement column before publishing.`);
      }
      if (section.rows.length === 0) {
        errors.push(`"${sLabel}" needs at least one row before publishing.`);
      }
    }

    const colMap = new Map<string, (typeof section.columns)[number]>();
    for (let cIdx = 0; cIdx < section.columns.length; cIdx += 1) {
      const col = section.columns[cIdx]!;
      if (!col.name.trim()) errors.push(`Column ${cIdx + 1} in "${sLabel}" needs a name.`);
      if (colMap.has(col.id)) errors.push(`Duplicate column id in "${sLabel}".`);
      colMap.set(col.id, col);
      if (col.type === 'MEASURE' && col.unit && !SIZING_UNITS.includes(col.unit)) {
        errors.push(`Column "${col.name}" in "${sLabel}" has an unsupported unit.`);
      }
    }

    const seenRowIds = new Set<string>();
    let hasAnyValue = false;
    for (let rIdx = 0; rIdx < section.rows.length; rIdx += 1) {
      const row = section.rows[rIdx]!;
      if (!row.label.trim()) errors.push(`Row ${rIdx + 1} in "${sLabel}" needs a label.`);
      if (seenRowIds.has(row.id)) errors.push(`Duplicate row id in "${sLabel}".`);
      seenRowIds.add(row.id);

      for (const [colId, rawCell] of Object.entries(row.cells ?? {})) {
        const col = colMap.get(colId);
        if (!col) {
          errors.push(`Row "${row.label}" in "${sLabel}" references an unknown column.`);
          continue;
        }
        const cell = rawCell as GuideCellValue | undefined;
        if (!cell) continue;

        if (col.type === 'LABEL') {
          if (cell.text !== undefined && cell.text.trim().length > 0) hasAnyValue = true;
          if (cell.text && cell.text.length > 120) {
            errors.push(`"${row.label} / ${col.name}" text must be 120 characters or fewer.`);
          }
          continue;
        }

        const hasExact = cell.exact !== undefined;
        const hasRange = cell.min !== undefined || cell.max !== undefined;
        if (hasExact && hasRange) {
          errors.push(`"${row.label} / ${col.name}" cannot have both an exact value and a range.`);
        } else if (hasExact) {
          hasAnyValue = true;
          if (!isValidDecimalString(cell.exact!)) {
            errors.push(`"${row.label} / ${col.name}" must be a non-negative decimal number.`);
          }
        } else if (hasRange) {
          hasAnyValue = true;
          if (cell.min === undefined || cell.max === undefined) {
            errors.push(`"${row.label} / ${col.name}" range requires both min and max.`);
          } else if (!isValidDecimalString(cell.min) || !isValidDecimalString(cell.max)) {
            errors.push(`"${row.label} / ${col.name}" range must use non-negative decimal numbers.`);
          } else if (Number(cell.min) > Number(cell.max)) {
            errors.push(`"${row.label} / ${col.name}" min cannot exceed max.`);
          }
        }
      }
    }

    if (options.requirePublishable && section.rows.length > 0 && section.columns.length > 0 && !hasAnyValue) {
      errors.push(`"${sLabel}" has no entered measurements yet.`);
    }
  }

  return errors;
}

export function summarizeGuideCoverage(content: SizeGuideContent): string {
  if (content.sections.length === 0) return 'Empty guide';
  if (content.sections.length > 1) return `${content.sections.length} sections`;
  const section = content.sections[0]!;
  if (section.mode === 'FIXED') {
    return section.rows.length === 1 ? section.rows[0]!.label : `${section.rows.length} specs`;
  }
  if (section.rows.length === 0) return 'No sizes yet';
  if (section.rows.length === 1) return section.rows[0]!.label;
  return `${section.rows[0]!.label}–${section.rows[section.rows.length - 1]!.label}`;
}
