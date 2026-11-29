/** Generic CSV reader: returns header names (lowercase) and rows keyed by header. Never evaluates cells. */
export function parseCsvRows(input: string): { headers: string[]; rows: Record<string, string>[] } {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: string[][] = [];
  let rec: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
      continue;
    }
    if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { rec.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      rec.push(cell); cell = '';
      if (rec.some((v) => v.trim() !== '')) records.push(rec);
      rec = [];
    } else cell += c;
  }
  rec.push(cell);
  if (rec.some((v) => v.trim() !== '')) records.push(rec);
  if (records.length < 2) return { headers: [], rows: [] };
  const headers = records[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const rows = records.slice(1).map((v) => Object.fromEntries(headers.map((h, i) => [h, (v[i] ?? '').trim()])));
  return { headers, rows };
}
