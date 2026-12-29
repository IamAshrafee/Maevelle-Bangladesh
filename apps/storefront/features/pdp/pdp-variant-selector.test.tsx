import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicSizeGuideV2Dto } from '@maevelle/contracts/sizing';

import { PdpVariantSelector } from '@/features/pdp/pdp-variant-selector';

describe('PdpVariantSelector guideAxisId', () => {
  it('places the Size & Fit Guide trigger next to the matched guide axis even when not named Size', () => {
    const html = renderToString(
      <PdpVariantSelector
        options={[
          {
            id: 'ax-color',
            code: 'color',
            name: 'Color',
            isVisual: true,
            values: [{ id: 'v-black', code: 'black', label: 'Black', colorHex: '#111111' }],
          },
          {
            id: 'ax-length',
            code: 'abaya_length',
            name: 'Abaya Length',
            isVisual: false,
            values: [
              { id: 'v-52', code: '52', label: '52' },
              { id: 'v-54', code: '54', label: '54' },
            ],
          },
        ]}
        selected={{ 'ax-color': 'v-black', 'ax-length': 'v-52' }}
        guideAxisId="ax-length"
        onChoose={() => {}}
        valuePossible={() => true}
        onFittingGuide={() => {}}
      />,
    );

    expect(html).toContain('pdp-size-guide-trigger');
    expect(html).toContain('Size &amp; Fit Guide');
    // Confirm the trigger sits inside the Abaya Length fieldset, not Color.
    const lengthLegendPos = html.indexOf('Abaya Length');
    const triggerPos = html.indexOf('pdp-size-guide-trigger');
    expect(lengthLegendPos).toBeGreaterThan(-1);
    expect(triggerPos).toBeGreaterThan(lengthLegendPos);
  });

  it('keeps Size & Fit Guide type contract compatible with PublicSizeGuideV2Dto', () => {
    const guide: PublicSizeGuideV2Dto = {
      id: 'g-1',
      name: 'Abaya Length Chart',
      versionNumber: 1,
      measurementBasis: 'GARMENT',
      defaultUnit: 'inch',
      diagramImageUrl: null,
      fitNotes: 'Relaxed fit.',
      instructions: null,
      productFitFeedback: 'TRUE_TO_SIZE',
      productModelNote: null,
      matchedOptionAxisId: 'ax-length',
      sections: [
        {
          id: 's-1',
          title: 'Abaya',
          mode: 'PER_SIZE',
          note: null,
          columns: [{ id: 'c-1', name: 'Length', type: 'MEASURE', unit: 'inch' }],
          rows: [
            {
              id: 'r-1',
              label: '52',
              productOptionValueId: 'v-52',
              matchStatus: 'MATCHED',
              cells: { 'c-1': { exact: '52' } },
            },
          ],
        },
      ],
    };

    expect(guide.matchedOptionAxisId).toBe('ax-length');
  });
});
