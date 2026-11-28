export function statementCsv(source: string) {
  const records: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false;
  function finish() {
    row.push(cell.trim());
    cell = '';
    closed = false;
  }
  function newline() {
    finish();
    if (row.length !== 1 || row[0] !== '') records.push(row);
    row = [];
  }
  const csv = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',') finish();
    else if (c === '\n') newline();
    else if (c === '"' && !cell && !closed) quoted = true;
    else if (closed || c === '"') throw new Error('Invalid quoted CSV field.');
    else cell += c;
  }
  if (quoted) throw new Error('Unclosed quoted CSV field.');
  newline();
  const header = records.shift();
  if (header?.map((v) => v.toLowerCase()).join(',') !== 'date,reference,amount')
    throw new Error('Use CSV columns date,reference,amount in that order.');
  if (records.length > 5000) throw new Error('One statement import supports up to 5,000 lines.');
  return records.map((r, i) => {
    if (r.length !== 3) throw new Error(`Line ${i + 2} needs exactly three columns.`);
    return { date: r[0]!, reference: r[1]!, amount: r[2]! };
  });
}
