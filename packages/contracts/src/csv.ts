/** Encode a spreadsheet cell without allowing text to become a formula. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  // Spreadsheet applications can ignore leading C0 controls before a formula.
  // eslint-disable-next-line no-control-regex
  if (/^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
