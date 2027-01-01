import type ExcelJS from "exceljs";
import type { Category } from "@/features/portal/model";
import { correctFormula, FRQ_NOMINAL, FRQ_VALUE, medianIfsAsArray } from "@/formula-engine/template-corrections";

/**
 * Puts right the formulas in the copy of a workbook that somebody downloads, so that Excel shows the
 * same results as the portal (owner decision 2026-12-31). The uploaded workbook in storage and the
 * official templates are only read, never written.
 */

const sheetKey = (name: string) => name.trim().toLowerCase().slice(0, 31);
const compact = (s: string) => s.replace(/[\s$]/g, "").toUpperCase();

function formulaOf(cell: ExcelJS.Cell): string {
  try {
    return String(cell.formula || "");
  } catch {
    return ""; // a shared formula whose first cell is missing
  }
}

function formulaCells(ws: ExcelJS.Worksheet): Array<{ cell: ExcelJS.Cell; formula: string }> {
  const out: Array<{ cell: ExcelJS.Cell; formula: string }> = [];
  ws.eachRow((row) =>
    row.eachCell((cell) => {
      const formula = formulaOf(cell);
      if (formula) out.push({ cell, formula });
    })
  );
  return out;
}

/** Formulas that share the text of this cell get their own text before this cell changes. */
function releaseSharedFormula(ws: ExcelJS.Worksheet, address: string) {
  for (const { cell, formula } of formulaCells(ws)) {
    const value = cell.value as { sharedFormula?: string } | null;
    if (value && typeof value === "object" && value.sharedFormula === address) cell.value = { formula };
  }
}

function setCell(ws: ExcelJS.Worksheet, address: string, value: ExcelJS.CellValue) {
  releaseSharedFormula(ws, address);
  ws.getCell(address).value = value;
}

/** "FRQ Faculty Base": the first rows get the layout that its own later row (and the headings) have. */
function correctFrqSheet(ws: ExcelJS.Worksheet) {
  const shifted = (row: number) =>
    compact(formulaOf(ws.getCell(`B${row}`))) === `IFERROR(A${row}/15,0)` &&
    compact(formulaOf(ws.getCell(`D${row}`))) === `MAX(B${row},C${row})`;
  if (!shifted(5)) return;
  const plain = JSON.stringify(ws.getCell("A5").style);
  const calculated = JSON.stringify(ws.getCell("B5").style);
  const atRow = (expression: string, row: number) => expression.replace(/([BD])5/g, `$1${row}`);
  for (let row = 5; row <= ws.rowCount; row++) {
    if (!shifted(row) && !formulaOf(ws.getCell(`E${row}`))) continue;
    if (shifted(row)) {
      for (const c of ["B", "D"]) setCell(ws, `${c}${row}`, null);
      for (const c of ["B", "D"]) ws.getCell(`${c}${row}`).style = JSON.parse(plain);
      for (const c of ["C", "E"]) ws.getCell(`${c}${row}`).style = JSON.parse(calculated);
    }
    setCell(ws, `C${row}`, { formula: atRow(FRQ_NOMINAL, row) });
    setCell(ws, `E${row}`, { formula: atRow(FRQ_VALUE, row) });
  }
}

/** Replaces the known wrong formulas. Call right after loading the workbook. */
export function correctWorkbookFormulas(workbook: ExcelJS.Workbook): void {
  for (const ws of workbook.worksheets) {
    correctFrqSheet(ws);
    for (const { cell, formula } of formulaCells(ws)) {
      const spec = { cell: cell.address, sheet: ws.name, expression: formula };
      const corrected = correctFormula(spec, ws.name);
      if (corrected !== spec) setCell(ws, cell.address, { formula: corrected.expression });
    }
  }
}

const OTHER_SHEET_RANGE =
  /('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)/g;
const sheetOf = (ref: string) => sheetKey(ref.startsWith("'") ? ref.slice(1, -1).replace(/''/g, "'") : ref);

/**
 * Totals that stop before the last row of the table they add up (SS PhD Data is read up to row 13 and
 * has rows up to 250) read it to the end, as the portal does. Left as written when the sheet is read
 * in sections, or when a formula below the range shows that the table ends there.
 */
export function extendShortRanges(workbook: ExcelJS.Workbook, categories: Category[]): void {
  const headerRows = new Map(categories.map((c) => [sheetKey(c.name), c.headerRow ?? 4]));
  const sheets = new Map(workbook.worksheets.map((ws) => [sheetKey(ws.name), ws]));
  const all = workbook.worksheets.map((ws) => ({ ws, cells: formulaCells(ws) }));
  const reads = new Map<string, { ranges: Set<string>; columns: Set<string> }>();
  for (const { ws, cells } of all) {
    for (const { formula } of cells) {
      for (const m of formula.matchAll(OTHER_SHEET_RANGE)) {
        const key = sheetOf(m[1]);
        if (key === sheetKey(ws.name)) continue;
        const entry = reads.get(key) || { ranges: new Set<string>(), columns: new Set<string>() };
        entry.ranges.add(`${m[3]}:${m[5]}`);
        entry.columns.add(m[2]).add(m[4]);
        reads.set(key, entry);
      }
    }
  }

  const lastRows = new Map<string, number>();
  for (const [key, { ranges, columns }] of reads) {
    const target = sheets.get(key);
    if (!target || ranges.size !== 1) continue;
    const [from, to] = [...ranges][0].split(":").map(Number);
    if (from !== (headerRows.get(key) ?? 4) + 1 || target.rowCount <= to) continue;
    const totalBelow = all
      .find((s) => s.ws === target)!
      .cells.some(({ cell, formula }) => {
        if (Number(cell.row) <= to || !columns.has(cell.address.replace(/\d+/g, ""))) return false;
        // a column calculated on every row is not a total
        return !new RegExp(`[A-Z]\\$?${cell.row}(?!\\d)`).test(formula);
      });
    if (!totalBelow) lastRows.set(key, target.rowCount);
  }
  if (lastRows.size === 0) return;

  for (const { ws, cells } of all) {
    for (const { cell, formula } of cells) {
      if (/COUNTA\s*\(|"<>"/i.test(formula)) continue; // would also count notes under the table
      const next = formula.replace(OTHER_SHEET_RANGE, (whole, ref: string, c1: string, r1: string, c2: string) => {
        const last = lastRows.get(sheetOf(ref));
        return last && sheetOf(ref) !== sheetKey(ws.name) ? `${ref}!${c1}${r1}:${c2}${last}` : whole;
      });
      if (next !== formula) setCell(ws, cell.address, { formula: next });
    }
  }
}

/** Excel has no MEDIANIFS and shows 0 for it: written in a form that Excel can calculate. */
export function writeMediansForExcel(workbook: ExcelJS.Workbook): void {
  for (const ws of workbook.worksheets) {
    for (const { cell, formula } of formulaCells(ws)) {
      const next = medianIfsAsArray(formula);
      if (next === formula) continue;
      const result = (cell.value as { result?: number }).result;
      setCell(ws, cell.address, {
        formula: next,
        shareType: "array",
        ref: cell.address,
        ...(result !== undefined ? { result } : {}),
      } as unknown as ExcelJS.CellValue);
    }
  }
}
