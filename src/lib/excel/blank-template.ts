import type ExcelJS from "exceljs";

/**
 * Blank templates for Faculty and Coordinators (owner decision 2026-12-30): entering data is their
 * job, so nothing typed into the uploaded workbook may reach them. Headings, format, dropdowns and
 * formulas stay. When a cell could be either a label or data, it is cleared.
 */

/** Labels printed below the headings of an official sheet, by position and by column. */
interface KnownLabels {
  texts: Set<string>;
  cells: Map<string, string>;
}

const TOTAL_LABEL =
  /^(?:(?:grand|sub|overall|net|column)[\s-]*)?(?:totals?|average|avg\.?|mean|sum|count|median|minimum|maximum|percentage)(?:\s*[:(%-][^\d]{0,40})?$/i;
/** Printed numbers of the official sheets; every other number in them is data. */
const PRINTED_NUMBER_HEADING = /^(?:(?:sl|sr|s)\.?\s*no\b|marks available)/i;
/** Official sheets whose rows below the headings hold only data (e.g. 616 students, "File A-1"). */
const OFFICIAL_DATA_SHEETS = new Set(["frq faculty base"]);
const NOTE_LABEL = /^(?:method notes?|important|caution|notes?|instructions?)\s*(?:[:–-]|$)/i;
/** The label stays; a name or date typed after it does not. */
const SIGN_OFF_LABEL = /^(?:approved by|prepared by|verified by|date of certification|reporting period)\s*:?/i;

function isFormula(v: unknown): boolean {
  return Boolean(v && typeof v === "object" && ("formula" in v || "sharedFormula" in v));
}

function typedText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString();
  if (typeof v === "object") {
    const o = v as { richText?: Array<{ text?: string }>; text?: unknown; error?: unknown };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text || "").join("").trim();
    return o.text !== undefined ? typedText(o.text) : String(o.error ?? "").trim();
  }
  return String(v).trim();
}

function isNumberOrDate(v: unknown): boolean {
  return typeof v === "number" || v instanceof Date || (typeof v === "string" && /^[\s₹$]*-?[\d,]+(\.\d+)?\s*%?\s*$/.test(v));
}

const isMergedCopy = (cell: ExcelJS.Cell) => cell.isMerged && cell.master !== cell;

function formulaText(cell: ExcelJS.Cell): string {
  try {
    return String(cell.formula || "");
  } catch {
    return "";
  }
}

/** A formula such as =50000*3 or =HYPERLINK("…") holds typed data and refers to no cell. */
function isTypedFormula(expr: string): boolean {
  if (!/\d|"/.test(expr)) return false;
  const rest = expr.replace(/"(?:""|[^"])*"/g, "").replace(/[A-Z][A-Z0-9._]*\s*\(/gi, "(");
  return !/[A-Z[]/i.test(rest.replace(/\b(?:TRUE|FALSE)\b/gi, ""));
}

/** Calculates from other rows or sheets (a total or a summary line), not from its own row. */
function isTotalOrSummaryFormula(expr: string, row: number): boolean {
  if (isTypedFormula(expr)) return false;
  const local = expr
    .replace(/"(?:""|[^"])*"/g, "")
    .replace(/(?:'[^']+'|[A-Za-z0-9_.]+)!\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?/g, "")
    .replace(/\$/g, "");
  for (const m of local.matchAll(/\b[A-Z]{1,3}(\d+)(?::[A-Z]{1,3}(\d+))?\b/g)) {
    const a = Number(m[1]);
    const b = Number(m[2] ?? m[1]);
    if (row >= Math.min(a, b) && row <= Math.max(a, b)) return false;
  }
  return true;
}

const sheetKey = (name: string) => name.trim().toLowerCase().slice(0, 31);

function headingTexts(ws: ExcelJS.Worksheet, headerRow: number): Map<number, string> {
  const out = new Map<number, string>();
  ws.getRow(headerRow).eachCell((cell, col) => {
    const text = typedText(cell.value).toLowerCase();
    if (text) out.set(col, text);
  });
  return out;
}

/** Labels of the official sheet with the same name and headings, if the uploaded sheet is one of them. */
function knownLabelsFor(
  ws: ExcelJS.Worksheet,
  headerRow: number,
  officialWorkbooks: ExcelJS.Workbook[]
): KnownLabels | null {
  const own = headingTexts(ws, headerRow);
  for (const wb of officialWorkbooks) {
    const official = wb.worksheets.find((s) => sheetKey(s.name) === sheetKey(ws.name));
    if (!official) continue;
    const headings = headingTexts(official, headerRow);
    const same = [...headings].filter(([col, text]) => own.get(col) === text).length;
    if (headings.size === 0 || same / headings.size < 0.8) continue;
    const labels: KnownLabels = { texts: new Set(), cells: new Map() };
    official.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRow || OFFICIAL_DATA_SHEETS.has(sheetKey(ws.name))) return;
      row.eachCell((cell, col) => {
        const text = typedText(cell.value);
        if (!text || isMergedCopy(cell) || isFormula(cell.value)) return;
        if (!isNumberOrDate(cell.value)) labels.texts.add(`${col}|${text}`);
        else if (!PRINTED_NUMBER_HEADING.test(headings.get(col) || "")) return;
        labels.cells.set(cell.address, text);
      });
    });
    return labels;
  }
  return null;
}

/** Cells that feed the sheet's own dropdown lists; clearing them would empty the dropdowns. */
function dropdownSourceCells(ws: ExcelJS.Worksheet): Set<string> {
  const out = new Set<string>();
  const model = (ws as unknown as { dataValidations?: { model?: Record<string, { type?: string; formulae?: unknown[] }> } })
    .dataValidations?.model;
  const seen = new Set<string>();
  for (const rule of Object.values(model || {})) {
    const source = rule?.type === "list" ? String(rule.formulae?.[0] ?? "") : "";
    if (!source || seen.has(source)) continue;
    seen.add(source);
    const m = source.match(/^=?(?:'([^']+)'!|([^'!"]+)!)?\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)$/i);
    if (!m || (m[1] || m[2] ? sheetKey(m[1] || m[2]) !== sheetKey(ws.name) : false)) continue;
    const from = ws.getCell(`${m[3]}${m[4]}`);
    const to = ws.getCell(`${m[5]}${m[6]}`);
    for (let r = Number(from.row); r <= Math.min(Number(to.row), Number(from.row) + 2000); r++) {
      for (let c = Number(from.col); c <= Number(to.col); c++) out.add(ws.getRow(r).getCell(c).address);
    }
  }
  return out;
}

function clearCell(cell: ExcelJS.Cell) {
  cell.value = null;
  if (cell.note) (cell as unknown as { note?: unknown }).note = undefined;
}

/** Removes everything typed below the headings of one worksheet. */
export function blankWorksheet(
  ws: ExcelJS.Worksheet,
  options: {
    headerRow: number;
    /** Columns of the entry table; anything else is a side panel. */
    fieldColumns: Set<number>;
    view: string;
    officialWorkbooks: ExcelJS.Workbook[];
  }
): void {
  const { headerRow, fieldColumns, view } = options;
  const known = knownLabelsFor(ws, headerRow, options.officialWorkbooks);
  const dropdowns = dropdownSourceCells(ws);
  const firstColumn = Math.min(...fieldColumns);

  type Line = { row: number; cells: ExcelJS.Cell[]; totalCols: number[] };
  const lines: Line[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const line: Line = { row: rowNumber, cells: [], totalCols: [] };
    row.eachCell((cell, col) => {
      if (isMergedCopy(cell)) return;
      if (!isFormula(cell.value)) {
        if (cell.value !== null && cell.value !== undefined) line.cells.push(cell);
        return;
      }
      const expr = formulaText(cell);
      if (isTypedFormula(expr)) line.cells.push(cell);
      else if (isTotalOrSummaryFormula(expr, rowNumber)) line.totalCols.push(col);
    });
    if (line.cells.length || line.totalCols.length) lines.push(line);
  });

  // A summary form (label | formula) rather than a list of entries: its line labels are needed.
  const formLines = lines.filter((l) => l.totalCols.some((c) => fieldColumns.has(c))).length;
  const isForm = formLines >= 3 && formLines * 2 > lines.length;

  // Instructions stay readable, unless the sheet is really a list of entries under that name.
  const isGuidance =
    view === "guidance" &&
    !lines.some((l) => l.cells.length >= 3 && l.cells.some((c) => isNumberOrDate(c.value)));

  const keep = (cell: ExcelJS.Cell, line: Line): boolean => {
    const text = typedText(cell.value);
    const col = Number(cell.col);
    if (dropdowns.has(cell.address) && !fieldColumns.has(col)) return true;
    if (known) return known.cells.get(cell.address) === text || known.texts.has(`${col}|${text}`);
    if (isFormula(cell.value) || isNumberOrDate(cell.value)) return false;

    const typed = line.cells.filter((c) => typedText(c.value));
    const texts = typed.filter((c) => !isFormula(c.value) && !isNumberOrDate(c.value));
    if (isGuidance) return true;
    if (!fieldColumns.has(col)) return true; // wording of a side panel; its numbers are cleared above
    if (cell.isMerged && col === firstColumn) {
      const third = ws.getRow(line.row).getCell(col + 2);
      if (third.isMerged && third.master === cell) return true; // a note or section title across the sheet
    }
    const first = texts[0];
    if (first && NOTE_LABEL.test(typedText(first.value)) && typed.length <= 2) return true;
    if (line.totalCols.length && TOTAL_LABEL.test(text)) return true;
    if (!isForm) return false;
    return line.totalCols.length ? col < Math.min(...line.totalCols) : texts.length === 1;
  };

  for (const line of lines) {
    const remove = line.cells.filter((c) => !keep(c, line));
    for (const cell of remove) {
      const label = typedText(cell.value).match(SIGN_OFF_LABEL)?.[0];
      clearCell(cell);
      if (label) cell.value = label;
    }
  }
}

/** Empties a sheet that will be dropped, so no formula keeps a result calculated from its data. */
export function emptyWorksheet(ws: ExcelJS.Worksheet): void {
  ws.eachRow((row) =>
    row.eachCell((cell) => {
      if (isMergedCopy(cell)) return;
      if (!isFormula(cell.value) || isTypedFormula(formulaText(cell))) clearCell(cell);
    })
  );
}
