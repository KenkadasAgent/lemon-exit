// Flatten JSON:API resources into rows and serialize to RFC 4180 CSV.

export function flattenResource(item) {
  const row = { id: item.id };
  flattenInto(row, '', item.attributes || {});
  return row;
}

function flattenInto(row, prefix, value) {
  for (const [k, v] of Object.entries(value)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenInto(row, key, v);
    } else if (Array.isArray(v)) {
      row[key] = JSON.stringify(v);
    } else {
      row[key] = v;
    }
  }
}

export function toCsv(rows) {
  if (rows.length === 0) return '';
  const columns = [];
  const seen = new Set();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) {
        seen.add(k);
        columns.push(k);
      }
    }
  }
  const lines = [columns.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCell(row[c])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

function escapeCell(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'string' ? v : String(v);
  // Guard against spreadsheet formula injection when the CSV is opened in Excel/Sheets.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
