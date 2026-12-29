import type { GuideColumn, SizingUnit } from './types.js';

/** Exact millimeter multipliers scaled by 1_000_000 to avoid floating-point drift. */
const UNIT_TO_MM_NUMERATOR: Record<SizingUnit, bigint> = {
  mm: 1_000_000n,
  cm: 10_000_000n,
  inch: 25_400_000n,
  m: 1_000_000_000n,
};

const SCALE = 1_000_000n;

function parseDecimalToScaled(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,3})?$/.test(trimmed)) return null;
  const [wholePart = '0', fracPart = ''] = trimmed.split('.');
  const paddedFrac = fracPart.padEnd(6, '0');
  return BigInt(wholePart) * SCALE + BigInt(paddedFrac);
}

function formatScaled(scaled: bigint, decimals: number): string {
  const factor = 10n ** BigInt(6 - decimals);
  const rounded = (scaled + factor / 2n) / factor;
  const div = 10n ** BigInt(decimals);
  const whole = rounded / div;
  const frac = rounded % div;
  if (decimals === 0 || frac === 0n) return whole.toString();
  const fracText = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
  return fracText ? `${whole.toString()}.${fracText}` : whole.toString();
}

export function convertLengthValue(value: string, from: SizingUnit, to: SizingUnit): string {
  if (from === to) return value.trim();
  const scaled = parseDecimalToScaled(value);
  if (scaled === null) return value;
  const mmScaled = (scaled * UNIT_TO_MM_NUMERATOR[from]) / SCALE;
  const targetScaled = (mmScaled * SCALE) / UNIT_TO_MM_NUMERATOR[to];
  const decimals = to === 'm' ? 2 : 1;
  return formatScaled(targetScaled, decimals);
}

/**
 * Toggle conversion is offered for apparel/footwear sections measured in inch or cm.
 * Sections exclusively using mm (rings) or m (fabric length) keep their natural unit.
 */
export function canToggleInchCm(columns: readonly GuideColumn[], defaultUnit: SizingUnit): boolean {
  const measureColumns = columns.filter((col) => col.type === 'MEASURE');
  if (measureColumns.length === 0) return false;
  return measureColumns.some((col) => {
    const unit = col.unit ?? defaultUnit;
    return unit === 'inch' || unit === 'cm';
  });
}

export function resolveDisplayUnit(
  column: GuideColumn,
  defaultUnit: SizingUnit,
  preferredToggle: 'inch' | 'cm' | null,
): SizingUnit {
  const baseUnit = column.unit ?? defaultUnit;
  if (preferredToggle && (baseUnit === 'inch' || baseUnit === 'cm')) {
    return preferredToggle;
  }
  return baseUnit;
}

export function unitShortLabel(unit: SizingUnit): string {
  if (unit === 'inch') return 'in';
  return unit;
}
