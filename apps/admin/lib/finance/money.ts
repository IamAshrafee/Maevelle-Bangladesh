/** Exact NUMERIC(20,4) arithmetic for previews; the server owns money decisions. */
export function financeUnits(value: string): bigint {
  if (!/^-?\d+(?:\.\d{1,4})?$/.test(value))
    throw new Error('Enter an amount with up to four decimal places.');
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? value.slice(1) : value).split('.');
  return (negative ? -1n : 1n) * (BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0')));
}

export function financeAmount(units: bigint): string {
  const absolute = units < 0n ? -units : units;
  return `${units < 0n ? '-' : ''}${absolute / 10000n}.${String(absolute % 10000n).padStart(4, '0')}`;
}
