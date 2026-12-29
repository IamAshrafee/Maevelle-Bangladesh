import { describe, expect, it } from 'vitest';

import {
  canToggleInchCm,
  convertLengthValue,
  detectSizeOptionAxis,
  formatSizeGuideAsText,
  instantiateTemplateContent,
  matchProductOptionsToGuide,
  normalizeSizeLabel,
  parseMeasureCellInput,
  summarizeGuideCoverage,
  validateSizeGuideContent,
} from './index.js';

describe('@maevelle/contracts/sizing', () => {
  it('normalizes full-width brackets and matches imported fashion labels cleanly', () => {
    expect(normalizeSizeLabel('M（56-58cm）')).toBe('m(56-58cm)');

    const section = {
      id: 'sec-1',
      title: 'Size Chart',
      mode: 'PER_SIZE' as const,
      columns: [{ id: 'c1', name: 'Bust', type: 'MEASURE' as const, unit: 'inch' as const }],
      rows: [
        { id: 'r1', label: 'M', cells: { c1: { exact: '38' } } },
        { id: 'r2', label: 'XXL', cells: { c1: { exact: '44' } } },
        { id: 'r3', label: 'Free Size', cells: { c1: { min: '34', max: '42' } } },
        { id: 'r4', label: 'EU 38', cells: { c1: { exact: '24' } } },
      ],
    };

    const result = matchProductOptionsToGuide(
      [section],
      [
        { id: 'o1', label: 'M（56-58cm）' },
        { id: 'o2', label: '2XL' },
        { id: 'o3', label: 'One size fits all' },
        { id: 'o4', label: '38' },
        { id: 'o5', label: '3XL' },
      ],
    );

    expect(result.matchedCount).toBe(4);
    expect(result.missingLabels).toEqual(['3XL']);
    expect(result.ambiguousLabels).toEqual([]);
    expect(result.items[0]?.matchedRowIds).toEqual(['r1']);
    expect(result.items[1]?.matchedRowIds).toEqual(['r2']);
    expect(result.items[2]?.matchedRowIds).toEqual(['r3']);
    expect(result.items[3]?.matchedRowIds).toEqual(['r4']);
  });

  it('refuses to guess when a product option matches multiple rows ambiguously', () => {
    const section = {
      id: 'sec-1',
      title: 'Size Chart',
      mode: 'PER_SIZE' as const,
      columns: [{ id: 'c1', name: 'Bust', type: 'MEASURE' as const, unit: 'inch' as const }],
      rows: [
        { id: 'r1', label: 'M (Slim)', cells: { c1: { exact: '38' } } },
        { id: 'r2', label: 'M (Relaxed)', cells: { c1: { exact: '40' } } },
      ],
    };

    const result = matchProductOptionsToGuide([section], [{ id: 'o1', label: 'M' }]);
    expect(result.matchedCount).toBe(0);
    expect(result.ambiguousLabels).toEqual(['M']);
  });

  it('auto-detects preferred size axes and respects explicit override', () => {
    const axes = [
      { id: 'color', code: 'color', name: 'Color', values: [{ id: 'c1', label: 'Black' }] },
      { id: 'waist', code: 'waist', name: 'Waist', values: [{ id: 'w1', label: '30' }] },
      { id: 'size', code: 'size', name: 'Size', values: [{ id: 's1', label: 'M' }] },
    ];
    expect(detectSizeOptionAxis(axes)?.id).toBe('size');
    expect(detectSizeOptionAxis(axes, 'waist')?.id).toBe('waist');
  });

  it('converts length units accurately without float drift', () => {
    expect(convertLengthValue('10', 'inch', 'cm')).toBe('25.4');
    expect(convertLengthValue('25.4', 'cm', 'inch')).toBe('10');
    expect(convertLengthValue('16.5', 'mm', 'cm')).toBe('1.7');
    expect(convertLengthValue('2.5', 'm', 'cm')).toBe('250');

    expect(canToggleInchCm([{ id: 'c1', name: 'Diameter', type: 'MEASURE', unit: 'mm' }], 'mm')).toBe(
      false,
    );
    expect(canToggleInchCm([{ id: 'c1', name: 'Bust', type: 'MEASURE', unit: 'inch' }], 'inch')).toBe(
      true,
    );
  });

  it('parses inline cells and validates publishable content', () => {
    expect(parseMeasureCellInput('38')).toEqual({ exact: '38' });
    expect(parseMeasureCellInput('36–38')).toEqual({ min: '36', max: '38' });
    expect(parseMeasureCellInput('~40.5')).toEqual({ exact: '40.5', isApproximate: true });
    expect(parseMeasureCellInput('   ')).toBeNull();
    expect(() => parseMeasureCellInput('42-38')).toThrow();

    let seq = 0;
    const tpl = instantiateTemplateContent('three-piece-set', () => `id-${++seq}`);
    expect(tpl.content.sections).toHaveLength(3);
    expect(summarizeGuideCoverage(tpl.content)).toBe('3 sections');
    expect(validateSizeGuideContent(tpl.content, { requirePublishable: true }).length).toBeGreaterThan(0);

    const share = formatSizeGuideAsText({
      name: '3-Piece Lawn Set',
      measurementBasis: tpl.measurementBasis,
      defaultUnit: tpl.defaultUnit,
      fitNotes: 'True to size.',
      content: tpl.content,
    });
    expect(share).toContain('3-Piece Lawn Set (Garment measurements)');
    expect(share).toContain('[Kameez]');
    expect(share).toContain('[Dupatta / Orna]');
  });
});
