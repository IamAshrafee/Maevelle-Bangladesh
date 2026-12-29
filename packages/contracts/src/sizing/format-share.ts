import type { MeasurementBasis, SizeGuideContent, SizingUnit } from './types.js';
import { formatCellValue } from './validate.js';

const BASIS_TEXT: Record<MeasurementBasis, string> = {
  GARMENT: 'Garment measurements',
  BODY: 'Body measurements',
  PRODUCT: 'Product dimensions',
};

/**
 * Formats a guide cleanly as plain text for sharing in WhatsApp, Messenger, or Live Chat.
 */
export function formatSizeGuideAsText(input: {
  readonly name: string;
  readonly measurementBasis: MeasurementBasis;
  readonly defaultUnit: SizingUnit;
  readonly fitNotes?: string | null;
  readonly content: SizeGuideContent;
}): string {
  const lines: string[] = [
    `${input.name} (${BASIS_TEXT[input.measurementBasis]})`,
  ];

  if (input.fitNotes?.trim()) {
    lines.push(input.fitNotes.trim());
  }

  for (const section of input.content.sections) {
    lines.push('');
    if (input.content.sections.length > 1 || section.title.trim()) {
      lines.push(`[${section.title}]`);
    }
    if (section.note?.trim()) lines.push(section.note.trim());

    for (const row of section.rows) {
      const parts = section.columns.map((col) => {
        const unit = col.type === 'MEASURE' ? (col.unit ?? input.defaultUnit) : undefined;
        return `${col.name}: ${formatCellValue(row.cells[col.id], unit)}`;
      });
      lines.push(`• ${row.label} — ${parts.join(', ')}`);
    }
  }

  return lines.join('\n').trim();
}
