import type {
  GuideColumnType,
  GuideSectionMode,
  MeasurementBasis,
  SizeGuideContent,
  SizingUnit,
} from './types.js';

export type TemplateGroup =
  | 'Clothing'
  | 'Ethnic & Multi-Piece'
  | 'Headwear & Scarves'
  | 'Jewelry & Accessories'
  | 'Footwear'
  | 'Custom';

export interface GuideTemplateColumnSpec {
  readonly name: string;
  readonly type: GuideColumnType;
  readonly unit?: SizingUnit;
  readonly howToMeasure?: string;
}

export interface GuideTemplateSectionSpec {
  readonly title: string;
  readonly mode: GuideSectionMode;
  readonly note?: string;
  readonly columns: readonly GuideTemplateColumnSpec[];
  readonly rowLabels: readonly string[];
}

export interface SizingGuideTemplate {
  readonly id: string;
  readonly group: TemplateGroup;
  readonly name: string;
  readonly description: string;
  readonly measurementBasis: MeasurementBasis;
  readonly defaultUnit: SizingUnit;
  readonly sections: readonly GuideTemplateSectionSpec[];
}

/**
 * Starter structures only — they never invent supplier or Product measurements.
 */
export const SIZING_GUIDE_TEMPLATES: readonly SizingGuideTemplate[] = [
  {
    id: 'womens-shirts-tops',
    group: 'Clothing',
    name: "Women's Shirts & Tops",
    description: 'Alpha sizes (XS–XXL) with Bust, Waist, Shoulder, Length, and Sleeve.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Size Chart',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Bust', type: 'MEASURE', unit: 'inch', howToMeasure: 'Measure around the fullest part of the chest/bust.' },
          { name: 'Waist', type: 'MEASURE', unit: 'inch', howToMeasure: 'Measure across the narrowest point of the waist.' },
          { name: 'Shoulder', type: 'MEASURE', unit: 'inch', howToMeasure: 'Measure straight across from shoulder seam to seam.' },
          { name: 'Length', type: 'MEASURE', unit: 'inch', howToMeasure: 'Measure from highest shoulder point to bottom hem.' },
          { name: 'Sleeve', type: 'MEASURE', unit: 'inch', howToMeasure: 'Measure from shoulder seam to cuff edge.' },
        ],
        rowLabels: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
      },
    ],
  },
  {
    id: 'dresses',
    group: 'Clothing',
    name: "Women's Dresses",
    description: 'Bust, Waist, Hip, and Dress Length across XS–XXL.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Size Chart',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Bust', type: 'MEASURE', unit: 'inch' },
          { name: 'Waist', type: 'MEASURE', unit: 'inch' },
          { name: 'Hip', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
          { name: 'Shoulder', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
      },
    ],
  },
  {
    id: 'bottoms-leggings',
    group: 'Clothing',
    name: 'Bottoms, Palazzo & Leggings',
    description: 'Stretch range sizes (S/M–XL/2XL) or edit labels for numeric waist sizes.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Size Chart',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Waist', type: 'MEASURE', unit: 'inch' },
          { name: 'Hip', type: 'MEASURE', unit: 'inch' },
          { name: 'Thigh', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['S/M', 'M/L', 'L/XL', 'XL/2XL'],
      },
    ],
  },
  {
    id: 'one-size-apparel',
    group: 'Clothing',
    name: 'One-Size / Free-Size Apparel',
    description: 'Single-row garment measurements for free-size tops, ponchos, and knits.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Garment Measurements',
        mode: 'FIXED',
        note: 'Add a recommended body size range in Fit Notes (e.g. best fits XS–L).',
        columns: [
          { name: 'Bust', type: 'MEASURE', unit: 'inch' },
          { name: 'Shoulder', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
          { name: 'Fits Best', type: 'LABEL' },
        ],
        rowLabels: ['One Size'],
      },
    ],
  },
  {
    id: 'womens-kurti',
    group: 'Ethnic & Multi-Piece',
    name: "Women's Kurti / Kamiz",
    description: 'Bust, Waist, Hip, Length, and Shoulder across S–XXL.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Kurti / Kamiz',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Bust', type: 'MEASURE', unit: 'inch' },
          { name: 'Waist', type: 'MEASURE', unit: 'inch' },
          { name: 'Hip', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
          { name: 'Shoulder', type: 'MEASURE', unit: 'inch' },
          { name: 'Sleeve', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['S', 'M', 'L', 'XL', 'XXL'],
      },
    ],
  },
  {
    id: 'two-piece-set',
    group: 'Ethnic & Multi-Piece',
    name: 'Two-Piece / Co-ord Set',
    description: 'Separate Top and Bottom/Skirt sections in one clean guide.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Top',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Bust', type: 'MEASURE', unit: 'inch' },
          { name: 'Shoulder', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
          { name: 'Sleeve', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['S', 'M', 'L', 'XL'],
      },
      {
        title: 'Bottom / Skirt',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Waist', type: 'MEASURE', unit: 'inch' },
          { name: 'Hip', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['S', 'M', 'L', 'XL'],
      },
    ],
  },
  {
    id: 'three-piece-set',
    group: 'Ethnic & Multi-Piece',
    name: '3-Piece Set (Kameez + Salwar + Dupatta)',
    description: 'Multi-section guide with per-size Kameez & Salwar plus fixed Dupatta specs.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Kameez',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Bust', type: 'MEASURE', unit: 'inch' },
          { name: 'Waist', type: 'MEASURE', unit: 'inch' },
          { name: 'Hip', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
          { name: 'Shoulder', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['S', 'M', 'L', 'XL', 'XXL'],
      },
      {
        title: 'Salwar / Trouser',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Waist', type: 'MEASURE', unit: 'inch' },
          { name: 'Hip', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['S', 'M', 'L', 'XL', 'XXL'],
      },
      {
        title: 'Dupatta / Orna',
        mode: 'FIXED',
        columns: [
          { name: 'Length', type: 'MEASURE', unit: 'm' },
          { name: 'Width', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['Standard'],
      },
    ],
  },
  {
    id: 'abaya-kaftan',
    group: 'Ethnic & Multi-Piece',
    name: 'Abayas & Kaftans',
    description: 'Length-first sizing (50–60) with a recommended height label column.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Abaya Length Chart',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
          { name: 'Bust', type: 'MEASURE', unit: 'inch' },
          { name: 'Sleeve', type: 'MEASURE', unit: 'inch' },
          { name: 'Recommended Height', type: 'LABEL' },
        ],
        rowLabels: ['50', '52', '54', '56', '58', '60'],
      },
    ],
  },
  {
    id: 'unstitched-saree',
    group: 'Ethnic & Multi-Piece',
    name: 'Unstitched Suit / Saree Specs',
    description: 'Component fabric lengths, max bust supported, and blouse piece info.',
    measurementBasis: 'PRODUCT',
    defaultUnit: 'm',
    sections: [
      {
        title: 'Fabric & Dimensions',
        mode: 'FIXED',
        columns: [
          { name: 'Length / Meterage', type: 'MEASURE', unit: 'm' },
          { name: 'Width', type: 'MEASURE', unit: 'inch' },
          { name: 'Note', type: 'LABEL' },
        ],
        rowLabels: ['Top / Saree', 'Bottom / Petticoat', 'Dupatta / Blouse Piece'],
      },
    ],
  },
  {
    id: 'hats-headwear',
    group: 'Headwear & Scarves',
    name: 'Hats & Headwear',
    description: 'Head circumference, brim width, and crown height.',
    measurementBasis: 'BODY',
    defaultUnit: 'cm',
    sections: [
      {
        title: 'Headwear Fit',
        mode: 'FIXED',
        columns: [
          { name: 'Head Circumference', type: 'MEASURE', unit: 'cm', howToMeasure: 'Measure around your head just above your eyebrows and ears.' },
          { name: 'Brim Width', type: 'MEASURE', unit: 'cm' },
          { name: 'Crown Height', type: 'MEASURE', unit: 'cm' },
        ],
        rowLabels: ['One Size'],
      },
    ],
  },
  {
    id: 'hijab-scarf',
    group: 'Headwear & Scarves',
    name: 'Hijabs, Scarves & Shawls',
    description: 'Simple length and width dimensions.',
    measurementBasis: 'PRODUCT',
    defaultUnit: 'cm',
    sections: [
      {
        title: 'Dimensions',
        mode: 'FIXED',
        columns: [
          { name: 'Length', type: 'MEASURE', unit: 'cm' },
          { name: 'Width', type: 'MEASURE', unit: 'cm' },
          { name: 'Coverage Note', type: 'LABEL' },
        ],
        rowLabels: ['Standard'],
      },
    ],
  },
  {
    id: 'waist-chains-belts',
    group: 'Jewelry & Accessories',
    name: 'Waist Chains & Belts',
    description: 'Total length, adjustable extender range, and recommended waist fit.',
    measurementBasis: 'PRODUCT',
    defaultUnit: 'cm',
    sections: [
      {
        title: 'Fit & Length',
        mode: 'FIXED',
        columns: [
          { name: 'Total Length', type: 'MEASURE', unit: 'cm' },
          { name: 'Adjustable Range', type: 'MEASURE', unit: 'cm' },
          { name: 'Fits Waist', type: 'LABEL' },
        ],
        rowLabels: ['Standard'],
      },
    ],
  },
  {
    id: 'bracelets-necklaces',
    group: 'Jewelry & Accessories',
    name: 'Bracelets & Necklaces',
    description: 'Chain length, extender, inner diameter, and open/adjustable note.',
    measurementBasis: 'PRODUCT',
    defaultUnit: 'cm',
    sections: [
      {
        title: 'Jewelry Fit',
        mode: 'FIXED',
        columns: [
          { name: 'Length / Circumference', type: 'MEASURE', unit: 'cm' },
          { name: 'Extender', type: 'MEASURE', unit: 'cm' },
          { name: 'Fit Note', type: 'LABEL' },
        ],
        rowLabels: ['Standard'],
      },
    ],
  },
  {
    id: 'rings',
    group: 'Jewelry & Accessories',
    name: 'Rings (mm)',
    description: 'Ring sizes with inner diameter and circumference in millimeters.',
    measurementBasis: 'PRODUCT',
    defaultUnit: 'mm',
    sections: [
      {
        title: 'Ring Size Chart',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Inner Diameter', type: 'MEASURE', unit: 'mm', howToMeasure: 'Measure straight across the inside of a ring that fits you well.' },
          { name: 'Inner Circumference', type: 'MEASURE', unit: 'mm' },
          { name: 'US Equivalent', type: 'LABEL' },
        ],
        rowLabels: ['6', '7', '8', '9'],
      },
    ],
  },
  {
    id: 'footwear-eu',
    group: 'Footwear',
    name: "Women's Footwear (EU)",
    description: 'EU sizes 35–42 with UK/US equivalents and Foot Length in cm.',
    measurementBasis: 'BODY',
    defaultUnit: 'cm',
    sections: [
      {
        title: 'Shoe Size Chart',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Foot Length', type: 'MEASURE', unit: 'cm', howToMeasure: 'Stand on paper and measure from heel to longest toe.' },
          { name: 'UK', type: 'LABEL' },
          { name: 'US', type: 'LABEL' },
        ],
        rowLabels: ['EU 35', 'EU 36', 'EU 37', 'EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42'],
      },
    ],
  },
  {
    id: 'blank',
    group: 'Custom',
    name: 'Blank Custom Guide',
    description: 'Start from an empty chart and add your own sections, columns, and rows.',
    measurementBasis: 'GARMENT',
    defaultUnit: 'inch',
    sections: [
      {
        title: 'Size Chart',
        mode: 'PER_SIZE',
        columns: [
          { name: 'Bust', type: 'MEASURE', unit: 'inch' },
          { name: 'Length', type: 'MEASURE', unit: 'inch' },
        ],
        rowLabels: ['S', 'M', 'L'],
      },
    ],
  },
];

export const COMMON_COLUMN_SUGGESTIONS: readonly GuideTemplateColumnSpec[] = [
  { name: 'Bust', type: 'MEASURE' },
  { name: 'Chest', type: 'MEASURE' },
  { name: 'Waist', type: 'MEASURE' },
  { name: 'Hip', type: 'MEASURE' },
  { name: 'Shoulder', type: 'MEASURE' },
  { name: 'Length', type: 'MEASURE' },
  { name: 'Sleeve', type: 'MEASURE' },
  { name: 'Thigh', type: 'MEASURE' },
  { name: 'Rise', type: 'MEASURE' },
  { name: 'Inseam', type: 'MEASURE' },
  { name: 'Width', type: 'MEASURE' },
  { name: 'Foot Length', type: 'MEASURE', unit: 'cm' },
  { name: 'Head Circumference', type: 'MEASURE', unit: 'cm' },
  { name: 'Inner Diameter', type: 'MEASURE', unit: 'mm' },
  { name: 'Recommended Height', type: 'LABEL' },
  { name: 'UK', type: 'LABEL' },
  { name: 'US', type: 'LABEL' },
  { name: 'EU', type: 'LABEL' },
];

export const QUICK_SIZE_PRESETS: readonly { label: string; values: readonly string[] }[] = [
  { label: 'S–L', values: ['S', 'M', 'L'] },
  { label: 'XS–XXL', values: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] },
  { label: 'S/M–XL/2XL', values: ['S/M', 'M/L', 'L/XL', 'XL/2XL'] },
  { label: '36–46', values: ['36', '38', '40', '42', '44', '46'] },
  { label: 'Abaya 50–60', values: ['50', '52', '54', '56', '58', '60'] },
  { label: 'EU 35–42', values: ['EU 35', 'EU 36', 'EU 37', 'EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42'] },
  { label: 'One Size', values: ['One Size'] },
];

export function instantiateTemplateContent(
  templateId: string,
  createId: () => string = () => crypto.randomUUID(),
): {
  measurementBasis: MeasurementBasis;
  defaultUnit: SizingUnit;
  content: SizeGuideContent;
} {
  const template =
    SIZING_GUIDE_TEMPLATES.find((item) => item.id === templateId) ??
    SIZING_GUIDE_TEMPLATES[SIZING_GUIDE_TEMPLATES.length - 1]!;

  return {
    measurementBasis: template.measurementBasis,
    defaultUnit: template.defaultUnit,
    content: {
      sections: template.sections.map((section) => {
        const columns = section.columns.map((col) => ({
          id: createId(),
          name: col.name,
          type: col.type,
          ...(col.type === 'MEASURE' ? { unit: col.unit ?? template.defaultUnit } : {}),
          ...(col.howToMeasure ? { howToMeasure: col.howToMeasure } : {}),
        }));
        const rows = section.rowLabels.map((label) => ({
          id: createId(),
          label,
          cells: {},
        }));
        return {
          id: createId(),
          title: section.title,
          mode: section.mode,
          ...(section.note ? { note: section.note } : {}),
          columns,
          rows,
        };
      }),
    },
  };
}
