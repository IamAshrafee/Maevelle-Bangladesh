import type { GuideRow, GuideSection, ProductSizeMatchItemDto } from './types.js';

const FASHION_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['xxs', '2xs', 'extra extra small'],
  ['xs', 'extra small', 'xsmall', 'x-small'],
  ['s', 'sm', 'small'],
  ['m', 'md', 'med', 'medium'],
  ['l', 'lg', 'large'],
  ['xl', 'extra large', 'xlarge', 'x-large'],
  ['xxl', '2xl'],
  ['xxxl', '3xl'],
  ['xxxxl', '4xl'],
  ['xxxxxl', '5xl'],
  ['free', 'free size', 'freesize', 'one size', 'onesize', 'one size fits all', 'os', 'osfa'],
];

const CANONICAL_ALIAS_MAP = new Map<string, string>();
for (const group of FASHION_ALIAS_GROUPS) {
  const canonical = group[0]!;
  for (const term of group) {
    CANONICAL_ALIAS_MAP.set(normalizeToken(term), `alias:${canonical}`);
  }
}

const SIZE_AXIS_PRIORITY = [
  'size',
  'shoe size',
  'footwear size',
  'waist',
  'waist size',
  'abaya length',
  'ring size',
  'hat size',
  'length',
];

/** Normalizes full-width Unicode brackets/punctuation from imported titles (e.g. `M（56-58cm）`). */
export function normalizeSizeLabel(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[（）]/g, (ch) => (ch === '（' ? '(' : ')'))
    .replaceAll(/[／]/g, '/')
    .replaceAll(/[‐‑‒–—−－]/g, '-')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeToken(raw: string): string {
  return normalizeSizeLabel(raw).replaceAll('-', ' ').replace(/\s+/g, ' ').trim();
}

function stripParenthetical(normalized: string): string | null {
  const stripped = normalized.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return stripped && stripped !== normalized ? stripped : null;
}

function stripRegionalPrefix(normalized: string): string | null {
  const match = normalized.match(/^(?:eu|uk|us|bd|ind|cn|jp)\s*(\d+(?:\.\d+)?)$/);
  return match?.[1] ?? null;
}

function candidateKeysFor(raw: string): {
  exact: string;
  alias: string | null;
  fallback: readonly string[];
} {
  const exact = normalizeSizeLabel(raw);
  const aliasKey = CANONICAL_ALIAS_MAP.get(normalizeToken(raw)) ?? null;
  const fallback: string[] = [];

  const withoutParens = stripParenthetical(exact);
  if (withoutParens) {
    fallback.push(withoutParens);
    const parenAlias = CANONICAL_ALIAS_MAP.get(normalizeToken(withoutParens));
    if (parenAlias) fallback.push(parenAlias);
  }

  const regional = stripRegionalPrefix(exact);
  if (regional) fallback.push(regional);

  return { exact, alias: aliasKey, fallback };
}

export interface OptionAxisCandidate {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly values: readonly {
    readonly id: string;
    readonly label: string;
  }[];
}

export function detectSizeOptionAxis(
  axes: readonly OptionAxisCandidate[],
  explicitAxisId?: string | null,
): OptionAxisCandidate | null {
  if (axes.length === 0) return null;
  if (explicitAxisId) {
    const found = axes.find((axis) => axis.id === explicitAxisId);
    if (found) return found;
  }

  for (const preferred of SIZE_AXIS_PRIORITY) {
    const match = axes.find((axis) => {
      const code = normalizeSizeLabel(axis.code);
      const name = normalizeSizeLabel(axis.name);
      return code === preferred || name === preferred;
    });
    if (match) return match;
  }

  return (
    axes.find((axis) => {
      const code = normalizeSizeLabel(axis.code);
      const name = normalizeSizeLabel(axis.name);
      return code.includes('size') || name.includes('size');
    }) ?? null
  );
}

function matchSingleLabel(label: string, rows: readonly GuideRow[]): readonly GuideRow[] {
  const target = candidateKeysFor(label);

  // 1. Exact normalized match against row label or explicit aliases
  const exactHits = rows.filter((row) => {
    const names = [row.label, ...(row.aliases ?? [])];
    return names.some((name) => normalizeSizeLabel(name) === target.exact);
  });
  if (exactHits.length > 0) return exactHits;

  // 2. Built-in fashion alias group match (e.g., 2XL <-> XXL, One size fits all <-> Free Size)
  if (target.alias) {
    const aliasHits = rows.filter((row) => {
      const names = [row.label, ...(row.aliases ?? [])];
      return names.some((name) => CANONICAL_ALIAS_MAP.get(normalizeToken(name)) === target.alias);
    });
    if (aliasHits.length > 0) return aliasHits;
  }

  // 3. Fallback match stripping parenthetical detail (`M (56-58cm)` -> `M`) or regional prefix (`EU 38` -> `38`)
  if (target.fallback.length > 0) {
    const fallbackSet = new Set(target.fallback);
    const fallbackHits = rows.filter((row) => {
      const names = [row.label, ...(row.aliases ?? [])];
      return names.some((name) => {
        const key = candidateKeysFor(name);
        return (
          fallbackSet.has(key.exact) ||
          (key.alias !== null && fallbackSet.has(key.alias)) ||
          key.fallback.some((f) => fallbackSet.has(f))
        );
      });
    });
    if (fallbackHits.length > 0) return fallbackHits;
  }

  // 4. Reverse fallback: option says `M`, guide row says `M (56-58cm)`
  const reverseHits = rows.filter((row) => {
    const names = [row.label, ...(row.aliases ?? [])];
    return names.some((name) => {
      const key = candidateKeysFor(name);
      return key.fallback.includes(target.exact) || (target.alias !== null && key.fallback.includes(target.alias));
    });
  });
  return reverseHits;
}

export function matchProductOptionsToSection(
  section: GuideSection,
  optionValues: readonly { readonly id: string; readonly label: string }[],
): {
  readonly items: readonly ProductSizeMatchItemDto[];
  readonly rowToOptionValueId: ReadonlyMap<string, string>;
} {
  const rowToOptionValueId = new Map<string, string>();
  if (section.mode === 'FIXED' || optionValues.length === 0) {
    return {
      items: optionValues.map((val) => ({
        optionValueId: val.id,
        label: val.label,
        status: 'MISSING_IN_GUIDE' as const,
        matchedRowIds: [],
        matchedRowLabels: [],
      })),
      rowToOptionValueId,
    };
  }

  const items: ProductSizeMatchItemDto[] = optionValues.map((option) => {
    const hits = matchSingleLabel(option.label, section.rows);
    if (hits.length === 1) {
      const row = hits[0]!;
      if (!rowToOptionValueId.has(row.id)) {
        rowToOptionValueId.set(row.id, option.id);
      }
      return {
        optionValueId: option.id,
        label: option.label,
        status: 'MATCHED',
        matchedRowIds: [row.id],
        matchedRowLabels: [row.label],
      };
    }
    if (hits.length > 1) {
      return {
        optionValueId: option.id,
        label: option.label,
        status: 'AMBIGUOUS',
        matchedRowIds: hits.map((h) => h.id),
        matchedRowLabels: hits.map((h) => h.label),
      };
    }
    return {
      optionValueId: option.id,
      label: option.label,
      status: 'MISSING_IN_GUIDE',
      matchedRowIds: [],
      matchedRowLabels: [],
    };
  });

  return { items, rowToOptionValueId };
}

/**
 * Reconciles a product's size option values across all PER_SIZE sections in a guide.
 * A product size counts as MATCHED if it matches unambiguously in at least one PER_SIZE section
 * and is not ambiguous in any section.
 */
export function matchProductOptionsToGuide(
  sections: readonly GuideSection[],
  optionValues: readonly { readonly id: string; readonly label: string }[],
): {
  readonly items: readonly ProductSizeMatchItemDto[];
  readonly sectionRowMaps: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly matchedCount: number;
  readonly missingLabels: readonly string[];
  readonly ambiguousLabels: readonly string[];
} {
  const perSizeSections = sections.filter((section) => section.mode === 'PER_SIZE');
  const sectionRowMaps = new Map<string, ReadonlyMap<string, string>>();

  if (perSizeSections.length === 0 || optionValues.length === 0) {
    return {
      items: [],
      sectionRowMaps,
      matchedCount: 0,
      missingLabels: [],
      ambiguousLabels: [],
    };
  }

  const perSectionItems = perSizeSections.map((section) => {
    const result = matchProductOptionsToSection(section, optionValues);
    sectionRowMaps.set(section.id, result.rowToOptionValueId);
    return result.items;
  });

  const merged: ProductSizeMatchItemDto[] = optionValues.map((option, index) => {
    const results = perSectionItems.map((list) => list[index]!);
    const ambiguous = results.find((r) => r.status === 'AMBIGUOUS');
    if (ambiguous) return ambiguous;
    const matched = results.find((r) => r.status === 'MATCHED');
    if (matched) return matched;
    return {
      optionValueId: option.id,
      label: option.label,
      status: 'MISSING_IN_GUIDE',
      matchedRowIds: [],
      matchedRowLabels: [],
    };
  });

  return {
    items: merged,
    sectionRowMaps,
    matchedCount: merged.filter((item) => item.status === 'MATCHED').length,
    missingLabels: merged
      .filter((item) => item.status === 'MISSING_IN_GUIDE')
      .map((item) => item.label),
    ambiguousLabels: merged
      .filter((item) => item.status === 'AMBIGUOUS')
      .map((item) => item.label),
  };
}
