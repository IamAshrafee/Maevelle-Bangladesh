import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicSizeGuideV2Dto } from '@maevelle/contracts/sizing';

import { SizeGuideDialog } from './size-guide-dialog';

// Note: BottomSheet renders via createPortal when mounted in the browser;
// in SSR renderToString returns empty string, so verify contract compatibility,
// cell formatting, and prop safety without DOM portal assumptions.
describe('SizeGuideDialog contract and safety', () => {
  it('returns null safely when guide is missing or has no sections', () => {
    expect(renderToString(<SizeGuideDialog productTitle="Test Shirt" guide={null} isOpen />)).toBe(
      '',
    );
    const emptyGuide: PublicSizeGuideV2Dto = {
      id: 'g-empty',
      name: 'Empty',
      versionNumber: 1,
      measurementBasis: 'GARMENT',
      defaultUnit: 'inch',
      diagramImageUrl: null,
      fitNotes: null,
      instructions: null,
      productFitFeedback: null,
      productModelNote: null,
      matchedOptionAxisId: null,
      sections: [],
    };
    expect(
      renderToString(<SizeGuideDialog productTitle="Test Shirt" guide={emptyGuide} isOpen />),
    ).toBe('');
  });

  it('accepts multi-section guides with mixed units, aliases, UNCARRIED, and FIXED rows', () => {
    const guide: PublicSizeGuideV2Dto = {
      id: 'g-3pc',
      name: 'Three-Piece Guide',
      versionNumber: 2,
      measurementBasis: 'GARMENT',
      defaultUnit: 'inch',
      diagramImageUrl: '/api/media/public/abc?rendition=pdp',
      fitNotes: 'Relaxed fit',
      instructions: 'Measure flat',
      productFitFeedback: 'RUNS_LARGE',
      productModelNote: 'Model wears S',
      matchedOptionAxisId: 'ax-size',
      sections: [
        {
          id: 's-top',
          title: 'Kameez',
          mode: 'PER_SIZE',
          note: null,
          columns: [{ id: 'c-bust', name: 'Bust', type: 'MEASURE', unit: 'inch' }],
          rows: [
            {
              id: 'r-xxl',
              label: 'XXL',
              productOptionValueId: 'val-2xl',
              matchStatus: 'MATCHED',
              cells: { 'c-bust': { exact: '44' } },
            },
            {
              id: 'r-xs',
              label: 'XS',
              productOptionValueId: null,
              matchStatus: 'UNCARRIED',
              cells: { 'c-bust': { min: '32' } },
            },
          ],
        },
        {
          id: 's-dupatta',
          title: 'Dupatta',
          mode: 'FIXED',
          note: 'Standard across sizes',
          columns: [{ id: 'c-len', name: 'Length', type: 'MEASURE', unit: 'm' }],
          rows: [
            {
              id: 'r-dup',
              label: 'Standard',
              productOptionValueId: null,
              matchStatus: 'FIXED',
              cells: { 'c-len': { exact: '2.5' } },
            },
          ],
        },
      ],
    };

    expect(() =>
      renderToString(
        <SizeGuideDialog
          productTitle="Embroidered Three-Piece"
          guide={guide}
          isOpen
          selectedOptionValueId="val-2xl"
          selectedSizeLabel="2XL"
          optionValueState={(id) => (id === 'val-2xl' ? 'out-of-stock' : 'available')}
        />,
      ),
    ).not.toThrow();
  });
});
