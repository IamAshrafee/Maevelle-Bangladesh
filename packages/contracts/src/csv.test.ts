import { describe, expect, it } from 'vitest';
import { csvCell } from './csv.js';
describe('CSV cells', () => {
  it('escapes delimiters and neutralizes spreadsheet formulas', () => {
    expect(csvCell('A,"B"')).toBe('"A,""B"""');
    expect(csvCell('  =1+1')).toBe('"\'  =1+1"');
    expect(csvCell('+880123')).toBe('"\'+880123"');
    expect(csvCell('CUS-BCDF')).toBe('"CUS-BCDF"');
  });
});
