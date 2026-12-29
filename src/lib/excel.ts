import * as XLSX from 'xlsx';

const MAX_EXCEL_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeCellForExport(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const str = val.trim();
  if (!str) return '';
  // Allow clean phone numbers such as "+91 98311 45012"
  if (/^\+[\d\s\-()]+$/.test(str)) {
    return str;
  }
  // Neutralize spreadsheet formula injection characters
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function exportRowsToExcel(rows: Record<string, unknown>[], filename: string, sheetName = 'Sheet1'): void {
  const safeRows = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      if (UNSAFE_OBJECT_KEYS.has(k)) continue;
      out[k] = sanitizeCellForExport(v);
    }
    return out;
  });
  const worksheet = XLSX.utils.json_to_sheet(safeRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  const cleanName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  XLSX.writeFile(workbook, cleanName.endsWith('.xlsx') ? cleanName : `${cleanName}.xlsx`);
}

export async function readRowsFromExcel(file: File): Promise<Record<string, unknown>[]> {
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error('Excel file is too large (maximum 5 MB allowed).');
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: false, cellHTML: false });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const sheet = workbook.Sheets[firstSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return rawRows.map((row) => {
    const cleaned: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(row)) {
      const trimmedKey = k.trim();
      if (!trimmedKey || UNSAFE_OBJECT_KEYS.has(trimmedKey)) continue;
      cleaned[trimmedKey] = v;
    }
    return { ...cleaned };
  });
}
