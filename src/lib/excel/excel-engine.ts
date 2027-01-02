import ExcelJS from "exceljs";
import { countDatesInText } from "@/features/portal/model";
import * as XLSX from "xlsx";
import * as officecrypto from "officecrypto-tool";
import crypto from "crypto";
import { sheetsReadByFormula } from "@/features/portal/calculation-sheets";
import { blankWorksheet } from "@/lib/excel/blank-template";
import { correctWorkbookFormulas, extendShortRanges, writeMediansForExcel } from "@/lib/excel/template-formulas";
import { type EvaluatedFormulaResult, isOfficialScoreRow, SafeExcelEvaluator } from "@/formula-engine/excel-evaluator";
import {
  categories,
  categoryById,
  Category,
  Field,
  FormulaSpec,
  matchesAuthorizedDepartment,
  modules,
  PortalModule,
} from "@/features/portal/model";

export class ExcelClientValidationError extends Error {
  readonly status = 422;
  constructor(message: string) {
    super(message);
    this.name = "ExcelClientValidationError";
  }
}

export interface ImportPreviewRow {
  sheet: string;
  rowIndex: number;
  department: string;
  status: "valid" | "rejected";
  values: Record<string, string | number>;
}

export interface ImportValidationResult {
  isValid: boolean;
  workbookCode: string;
  categoryId: string;
  sheetName: string;
  matchedTemplate: string;
  sheetCount: number;
  addedCount: number;
  modifiedCount: number;
  rejectedCount: number;
  errors: Array<{ sheet: string; coordinate: string; message: string }>;
  previewRows: ImportPreviewRow[];
}

export interface SheetImportSummary {
  categoryId: string;
  sheetName: string;
  scope: string;
  status: "valid" | "error" | "skipped_readonly" | "skipped_scope";
  note?: string;
  addedCount: number;
  rejectedCount: number;
  errors: Array<{ sheet: string; coordinate: string; message: string }>;
  previewRows: ImportPreviewRow[];
}

export interface FullWorkbookValidationResult {
  isValid: boolean;
  workbookCode: string;
  sheetCount: number;
  addedCount: number;
  rejectedCount: number;
  errors: Array<{ sheet: string; coordinate: string; message: string }>;
  sheetResults: SheetImportSummary[];
}

function columnLettersToIndex(letters: string): number {
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index;
}

function indexToColumnLetters(index: number): string {
  let num = index;
  let letters = "";
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters || "A";
}

function extractTextFromValue(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw).trim();
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const adjusted = new Date(raw.getTime() + 12 * 3600 * 1000);
    return adjusted.toISOString().slice(0, 10);
  }
  if (typeof raw === "object") {
    if ("result" in raw && (raw as { result?: unknown }).result !== undefined) {
      return extractTextFromValue((raw as { result?: unknown }).result);
    }
    if ("richText" in raw && Array.isArray((raw as { richText?: unknown[] }).richText)) {
      return (raw as { richText: Array<{ text?: unknown }> }).richText
        .map((r) => extractTextFromValue(r?.text))
        .join("")
        .trim();
    }
    if ("text" in raw && (raw as { text?: unknown }).text !== undefined) {
      return extractTextFromValue((raw as { text?: unknown }).text);
    }
    if ("hyperlink" in raw && typeof (raw as { hyperlink?: unknown }).hyperlink === "string") {
      return String((raw as { hyperlink: string }).hyperlink).trim();
    }
    if ("error" in raw && typeof (raw as { error?: unknown }).error === "string") {
      // A formula showing an Excel error (#DIV/0!, #REF!) keeps that text, as Excel shows it.
      return String((raw as { error: string }).error).trim();
    }
    if ("formula" in raw || "sharedFormula" in raw || "error" in raw) {
      return "";
    }
  }
  return "";
}

function extractRawCellText(cellVal: ExcelJS.Cell): string {
  const fromVal = extractTextFromValue(cellVal.value);
  if (fromVal) return fromVal;
  try {
    const rawText = (cellVal as { text?: unknown }).text;
    // ExcelJS turns an object result into "[object Object]"; never save that as data.
    if (typeof rawText === "string") return rawText.trim() === "[object Object]" ? "" : rawText.trim();
    if (rawText !== null && rawText !== undefined && typeof rawText === "object") {
      return extractTextFromValue(rawText);
    }
  } catch {
    // Ignore ExcelJS .text getter errors on rich-text hyperlinks or uncached formula cells
  }
  return "";
}

/**
 * Plain numbers saved as text (e.g. "0", "0.001", "-0.25") are written back to Excel as real numbers,
 * so template formulas such as SUM include them and Excel shows no "number stored as text" mark.
 * Leading zeros ("007"), long digit strings (phone, Aadhaar, IDs: 10+ digits), and text-formatted
 * cells ("@") stay text exactly as entered.
 */
const PLAIN_NUMBER_TEXT = /^-?(?:0|[1-9]\d{0,8})(?:\.\d+)?$|^-?\d(?:\.\d+)?e[-+]?\d{1,3}$/i;

export function toExcelCellValue(
  val: string | number,
  cell?: Pick<ExcelJS.Cell, "numFmt">
): string | number | Date {
  if (typeof val !== "string") return val;
  if (cell?.numFmt === "@") return val;
  // a date in a column the template formats as a date (field typed as text because of mixed values)
  if (cell && ISO_DATE_TEXT.test(val) && isDateNumFmt(cell.numFmt)) {
    const asDate = toExcelDateCellValue(val, cell as { numFmt?: string });
    if (asDate instanceof Date) return asDate;
  }
  const trimmed = val.trim();
  if (trimmed !== val || !PLAIN_NUMBER_TEXT.test(trimmed)) return val;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : val;
}

const ISO_DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

function isDateNumFmt(fmt: unknown): boolean {
  if (typeof fmt !== "string" || !fmt || fmt === "@" || /^general$/i.test(fmt)) return false;
  const stripped = fmt.replace(/"[^"]*"|\[[^\]]*\]|\./g, "");
  return /[dy]/i.test(stripped) || /m{3,}/i.test(stripped) || /(^|[^h:])m{1,2}[-/.\s]/i.test(stripped);
}

/**
 * Saved dates ("2023-05-15") go back to Excel as real dates, not text. The template cell's own date
 * format is kept; a cell without a date format shows dd-mm-yyyy (e.g. 15-05-2023).
 */
export function toExcelDateCellValue(
  val: string | number,
  cell?: { numFmt?: string }
): string | number | Date {
  if (typeof val !== "string") return val;
  const m = val.match(ISO_DATE_TEXT);
  if (!m) return val;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return val;
  if (cell && cell.numFmt !== "@" && !isDateNumFmt(cell.numFmt)) {
    // cells loaded from a workbook can share one style object; give this cell its own copy
    const styled = cell as { numFmt?: string; style?: Partial<ExcelJS.Style> };
    if (styled.style) styled.style = { ...styled.style, numFmt: "dd-mm-yyyy" };
    else styled.numFmt = "dd-mm-yyyy";
  }
  if (cell?.numFmt === "@") return val;
  return dt;
}

const EMPTY_PLACEHOLDERS = new Set([
  "-",
  "--",
  "---",
  "na",
  "n/a",
  "nil",
  "none",
  "null",
  "active",
  "present",
  "continuing",
  "not applicable",
]);

function isFooterOrNoteRow(row: ExcelJS.Row, isSummarySheet = false): boolean {
  const c1 = extractRawCellText(row.getCell(1));
  const c2 = extractRawCellText(row.getCell(2));
  const c3 = extractRawCellText(row.getCell(3));
  const c4 = extractRawCellText(row.getCell(4));
  const c5 = extractRawCellText(row.getCell(5));
  // Merged horizontal note/footer cells across columns (e.g. Quality QP row 13, FRU Data rows 9-11 & 17)
  if (
    (c1 && c1 === c2 && c1 === c3 && (row.getCell(1).isMerged || c1.length > 15)) ||
    (c3 && c3 === c4 && c3 === c5 && c3.length > 20)
  ) {
    return true;
  }
  const lower = c1.toLowerCase();
  if (
    lower.startsWith("method note") ||
    lower.startsWith("important") ||
    lower.startsWith("caution") ||
    lower.startsWith("note:") ||
    lower.startsWith("approved by") ||
    lower.startsWith("date of certification") ||
    lower.startsWith("reporting period")
  ) {
    return true;
  }
  if (!isSummarySheet) {
    return (
      lower.startsWith("bc –") ||
      lower.startsWith("bc -") ||
      lower.startsWith("bo –") ||
      lower.startsWith("bo -") ||
      lower.startsWith("fru score") ||
      lower.startsWith("fru =") ||
      lower.startsWith("f(bc)") ||
      lower.startsWith("f(bo)")
    );
  }
  return false;
}

const DATE_STATUS_PLACEHOLDER_RE =
  /^(pending|not\s*available|not\s*applicable.*|relieved|retiered|retired|resigned|working|in\s*service|ongoing|in\s*progress|awaiting|awaited|under\s*review|under\s*process|to\s*be\s*updated|tbd|yet\s*to.*)$/i;

function isOle2CompoundBinary(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  );
}

function resolveSharedMasterRow(
  ws: ExcelJS.Worksheet,
  rawVal: unknown,
  fallbackRow: number
): number {
  if (
    rawVal &&
    typeof rawVal === "object" &&
    "sharedFormula" in rawVal &&
    typeof (rawVal as { sharedFormula?: unknown }).sharedFormula === "string"
  ) {
    return Number(ws.getCell((rawVal as { sharedFormula: string }).sharedFormula).row) || fallbackRow;
  }
  return fallbackRow;
}

function resolveCellFormulaExpr(ws: ExcelJS.Worksheet, rawVal: unknown): string {
  if (!rawVal || typeof rawVal !== "object") return "";
  if ("formula" in rawVal && typeof (rawVal as { formula?: unknown }).formula === "string") {
    return (rawVal as { formula: string }).formula.trim();
  }
  if (
    "sharedFormula" in rawVal &&
    typeof (rawVal as { sharedFormula?: unknown }).sharedFormula === "string"
  ) {
    const masterVal = ws.getCell((rawVal as { sharedFormula: string }).sharedFormula).value;
    if (masterVal && typeof masterVal === "object" && "formula" in masterVal && typeof masterVal.formula === "string") {
      return masterVal.formula.trim();
    }
  }
  return "";
}

function translateSharedFormulaExpr(
  masterExpr: string,
  masterRow: number,
  masterCol: number,
  targetRow: number,
  targetCol: number
): string {
  const dRow = targetRow - masterRow;
  const dCol = targetCol - masterCol;
  if (dRow === 0 && dCol === 0) return masterExpr;
  return masterExpr.replace(
    /"(?:""|[^"])*"|'[^']*'!|(\$?)([A-Z]{1,3})(\$?)(\d+)\b/g,
    (full, dollarCol, colLetters, dollarRow, rowDigits) => {
      if (!colLetters) return full;
      const colIdx = columnLettersToIndex(colLetters);
      const rowNum = Number(rowDigits);
      const nextCol = dollarCol ? colLetters : indexToColumnLetters(Math.max(1, colIdx + dCol));
      const nextRow = dollarRow ? rowDigits : String(Math.max(1, rowNum + dRow));
      return `${dollarCol}${nextCol}${dollarRow}${nextRow}`;
    }
  );
}

function resolveFormulaForCell(
  ws: ExcelJS.Worksheet,
  rawVal: unknown,
  rowNum: number,
  colNum: number
): string {
  if (!rawVal || typeof rawVal !== "object") return "";
  if ("formula" in rawVal && typeof (rawVal as { formula?: unknown }).formula === "string") {
    return (rawVal as { formula: string }).formula.trim();
  }
  if (
    "sharedFormula" in rawVal &&
    typeof (rawVal as { sharedFormula?: unknown }).sharedFormula === "string"
  ) {
    const masterCell = ws.getCell((rawVal as { sharedFormula: string }).sharedFormula);
    const masterVal = masterCell.value;
    if (
      masterVal &&
      typeof masterVal === "object" &&
      "formula" in masterVal &&
      typeof masterVal.formula === "string"
    ) {
      return translateSharedFormulaExpr(
        masterVal.formula.trim(),
        Number(masterCell.row) || rowNum,
        Number(masterCell.col) || colNum,
        rowNum,
        colNum
      );
    }
  }
  return "";
}

function rowHasProtectedFooterOrRollup(
  ws: ExcelJS.Worksheet,
  row: ExcelJS.Row,
  fieldColIndices: Set<number>
): boolean {
  if (isFooterOrNoteRow(row)) return true;
  let hasRollupFormula = false;
  row.eachCell((cell, colNumber) => {
    if (!fieldColIndices.has(colNumber)) return;
    const v = cell.value;
    if (v && typeof v === "object" && ("formula" in v || "sharedFormula" in v)) {
      const expr = resolveCellFormulaExpr(ws, v);
      if (expr && hasMultiRowRangeRef(expr)) {
        hasRollupFormula = true;
      }
    }
  });
  return hasRollupFormula;
}

interface TemplateTotalRow {
  /** column index -> fixed label text in that template row */
  labels: Map<number, string>;
  /** columns holding formulas (their saved values are calculated, so they are not compared) */
  formulaCols: Set<number>;
  used: boolean;
}

/** Template rows below the data area that hold a multi-row rollup formula, with their fixed labels. */
function collectTemplateTotalRows(
  ws: ExcelJS.Worksheet,
  dataStartRow: number,
  fieldColIndices: Set<number>
): TemplateTotalRow[] {
  const out: TemplateTotalRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber < dataStartRow) return;
    if (isFooterOrNoteRow(row)) return;
    if (!rowHasProtectedFooterOrRollup(ws, row, fieldColIndices)) return;
    const labels = new Map<number, string>();
    const formulaCols = new Set<number>();
    row.eachCell((cell, colNumber) => {
      if (!fieldColIndices.has(colNumber)) return;
      const v = cell.value;
      if (v && typeof v === "object" && ("formula" in v || "sharedFormula" in v)) {
        formulaCols.add(colNumber);
        return;
      }
      const text = extractRawCellText(cell);
      if (text) labels.set(colNumber, text);
    });
    if (labels.size > 0) out.push({ labels, formulaCols, used: false });
  });
  return out;
}

/**
 * A merged block inside the data rows (e.g. B177:B178 left in an uploaded template) makes two
 * records share one cell, so the second overwrites the first. Such blocks are split before the
 * rows are filled; header, footer and note merges outside the data columns are kept.
 */
function unmergeDataAreaMerges(ws: ExcelJS.Worksheet, dataStartRow: number, fieldColIndices: Set<number>) {
  const merges = (ws as unknown as { _merges?: Record<string, { model: { top: number; left: number; bottom: number; right: number }; range: string }> })._merges;
  if (!merges) return;
  for (const m of Object.values(merges)) {
    const { top, left, bottom, right } = m.model;
    if (top < dataStartRow || (bottom === top && right === left)) continue;
    let touchesField = false;
    for (let c = left; c <= right; c++) if (fieldColIndices.has(c)) touchesField = true;
    if (!touchesField) continue;
    if (rowHasProtectedFooterOrRollup(ws, ws.getRow(top), fieldColIndices)) continue;
    ws.unMergeCells(m.range);
  }
}

/**
 * True (and marks the template row as used) when a saved record is exactly a template total line:
 * same labels, nothing typed in columns that are empty in the template row.
 */
function matchAndConsumeTemplateTotalRow(
  totals: TemplateTotalRow[],
  recValues: Record<string, string | number>,
  matchRepeatedCopies = false
): boolean {
  if (totals.length === 0) return false;
  const filled = new Map<number, string>();
  for (const [key, val] of Object.entries(recValues)) {
    if (key.startsWith("__")) continue;
    const text = val === undefined || val === null ? "" : String(val).trim();
    if (text) filled.set(columnLettersToIndex(key), text);
  }
  for (const t of totals) {
    if (t.used && !matchRepeatedCopies) continue;
    let ok = true;
    for (const [col, label] of t.labels) {
      if (filled.get(col) !== label) { ok = false; break; }
    }
    if (!ok) continue;
    for (const col of filled.keys()) {
      if (!t.labels.has(col) && !t.formulaCols.has(col)) { ok = false; break; }
    }
    if (ok) {
      t.used = true;
      return true;
    }
  }
  return false;
}

type WorkbookScalar = string | number | boolean | null;

function extractPlainScalarForFormula(v: unknown): WorkbookScalar {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "string") return v.trim() === "" ? null : v;
  if (typeof v === "object" && "error" in v) return null;
  const txt = extractTextFromValue(v);
  return txt ? txt : null;
}

function sheetNamesReadBy(ws: ExcelJS.Worksheet): string[] {
  const names = new Set<string>();
  ws.eachRow((row) =>
    row.eachCell((cell) => {
      let formula = "";
      try {
        formula = cell.formula || "";
      } catch {
        // a shared formula whose master is missing
      }
      if (formula) sheetsReadByFormula(formula).forEach((n) => names.add(n));
    })
  );
  return [...names];
}

function recalculateWorkbookFormulas(workbook: ExcelJS.Workbook): void {
  const wsByName = new Map<string, ExcelJS.Worksheet>();
  for (const ws of workbook.worksheets) {
    const lower = ws.name.trim().toLowerCase();
    wsByName.set(lower, ws);
    if (lower.length > 31 && !wsByName.has(lower.slice(0, 31))) {
      wsByName.set(lower.slice(0, 31), ws);
    }
  }

  const cache = new Map<string, WorkbookScalar>();
  const visiting = new Set<string>();

  const resolveCellValue = (
    targetWs: ExcelJS.Worksheet,
    colNum: number,
    rowNum: number
  ): WorkbookScalar => {
    if (rowNum < 1 || colNum < 1) return null;
    const key = `${targetWs.id}::${colNum}::${rowNum}`;
    if (cache.has(key)) return cache.get(key) ?? null;

    const rawVal = targetWs.getRow(rowNum).getCell(colNum).value;
    const isFormula = Boolean(
      rawVal && typeof rawVal === "object" && ("formula" in rawVal || "sharedFormula" in rawVal)
    );
    if (!isFormula) {
      const scalar = extractPlainScalarForFormula(rawVal);
      cache.set(key, scalar);
      return scalar;
    }

    if (visiting.has(key)) {
      return extractPlainScalarForFormula((rawVal as { result?: unknown }).result);
    }

    visiting.add(key);
    let computed: WorkbookScalar = null;
    try {
      const expr = resolveFormulaForCell(targetWs, rawVal, rowNum, colNum);
      if (expr) {
        computed = SafeExcelEvaluator.evaluateFormulaWithContext(expr, {
          getCell: (sheet, col, r) => {
            const refWs = sheet ? wsByName.get(sheet.trim().toLowerCase()) : targetWs;
            if (!refWs) return null;
            return resolveCellValue(refWs, columnLettersToIndex(col), r);
          },
          getRange: (sheet, c1, r1, c2, r2) => {
            const refWs = sheet ? wsByName.get(sheet.trim().toLowerCase()) : targetWs;
            if (!refWs) return [];
            const colStart = Math.min(columnLettersToIndex(c1), columnLettersToIndex(c2));
            const colEnd = Math.max(columnLettersToIndex(c1), columnLettersToIndex(c2));
            const minR = Math.max(1, Math.min(r1, r2));
            const maxR = Math.min(Math.max(r1, r2), refWs.rowCount);
            if (maxR < minR) return [];
            const out: WorkbookScalar[] = [];
            for (let r = minR; r <= maxR; r++) {
              for (let c = colStart; c <= colEnd; c++) {
                out.push(resolveCellValue(refWs, c, r));
              }
            }
            return out;
          },
        });
      }
    } catch {
      computed = null;
    } finally {
      visiting.delete(key);
    }

    cache.set(key, computed);
    return computed;
  };

  for (const ws of workbook.worksheets) {
    ws.eachRow((row, rowNum) => {
      row.eachCell((cell, colNum) => {
        const cv = cell.value;
        if (!cv || typeof cv !== "object" || (!("formula" in cv) && !("sharedFormula" in cv))) {
          return;
        }
        const computed = resolveCellValue(ws, colNum, rowNum);
        const cleanedComputed =
          typeof computed === "number" && Number.isFinite(computed)
            ? Math.round(computed * 1e12) / 1e12
            : computed;
        const clone = { ...(cv as unknown as Record<string, unknown>) };
        if (cleanedComputed !== null && cleanedComputed !== undefined) {
          clone.result = cleanedComputed;
        } else {
          delete clone.result;
        }
        cell.value = clone as unknown as ExcelJS.CellValue;
      });
    });
  }

  workbook.calcProperties = {
    ...(workbook.calcProperties || {}),
    fullCalcOnLoad: true,
  };
}

function isPureCrossSheetCellRef(expr: string): boolean {
  const clean = expr.trim().replace(/^=/, "");
  return /^(?:'[^']+'|[A-Za-z0-9_]+)!\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?$/i.test(clean);
}

function hasMultiRowRangeRef(expr: string): boolean {
  const clean = expr.replace(/\$/g, "");
  const re = /\b[A-Z]{1,3}(\d+):[A-Z]{1,3}(\d+)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    if (m[1] !== m[2]) return true;
  }
  return false;
}

function isRowTemplateFormulaExpr(expr: string, rowIdx: number): boolean {
  const clean = expr.trim().replace(/^=/, "").replace(/\$/g, "");
  if (!clean) return false;
  if (clean.includes("!") || hasMultiRowRangeRef(clean)) return false;
  const rowRefs = Array.from(clean.matchAll(/\b[A-Z]{1,3}(\d+)\b/g), (m) => Number(m[1]));
  return rowRefs.some((r) => r === rowIdx);
}

async function normalizeToSupportedXlsxBuffer(buf: Buffer): Promise<Buffer> {
  const isPkZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
  if (isPkZip && !isOle2CompoundBinary(buf)) {
    return buf;
  }

  // 1. Try unlocking standard/default-password Office OpenXML encryption ("VelvetSweatshop" or blank)
  let isOleEncrypted = false;
  try {
    isOleEncrypted = officecrypto.isEncrypted(buf);
  } catch {
    isOleEncrypted = false;
  }

  if (isOleEncrypted) {
    for (const pwd of ["VelvetSweatshop", ""]) {
      try {
        const decrypted = await officecrypto.decrypt(buf, { password: pwd });
        if (decrypted.length >= 4 && decrypted[0] === 0x50 && decrypted[1] === 0x4b) {
          return Buffer.from(decrypted);
        }
      } catch {
        // try next fallback
      }
    }
  }

  // 2. Try reading legacy binary BIFF5/BIFF8 .xls, XML SpreadsheetML, HTML table exports, or CSV via SheetJS
  for (const readOpts of [
    { type: "buffer" as const, cellDates: true, cellFormula: true, cellNF: true },
    { type: "buffer" as const, cellDates: true, cellFormula: true, password: "VelvetSweatshop" },
    { type: "buffer" as const, cellDates: true, cellFormula: true, password: "" },
  ]) {
    try {
      const parsedWb = XLSX.read(buf, readOpts);
      if (parsedWb.SheetNames && parsedWb.SheetNames.length > 0) {
        const converted = Buffer.from(
          XLSX.write(parsedWb, { type: "buffer", bookType: "xlsx" })
        );
        if (converted.length >= 4 && converted[0] === 0x50 && converted[1] === 0x4b) {
          return converted;
        }
      }
    } catch {
      // try next fallback
    }
  }

  if (isOle2CompoundBinary(buf) || isOleEncrypted) {
    throw new ExcelClientValidationError(
      "This workbook is password-protected / DRM-encrypted or protected with a custom key. Remove password protection in Excel or Save As an unencrypted Excel Workbook (.xlsx), and upload again."
    );
  }
  throw new ExcelClientValidationError(
    "This file is not a valid readable Excel (.xlsx / .xls) workbook."
  );
}

async function loadValidatedWorkbook(buf: Buffer, sizeLimitMsg: string): Promise<ExcelJS.Workbook> {
  if (buf.length > 10 * 1024 * 1024) {
    throw new ExcelClientValidationError(sizeLimitMsg);
  }
  const normalizedBuf = await normalizeToSupportedXlsxBuffer(buf);
  const workbook = new ExcelJS.Workbook();
  try {
    // @ts-expect-error - ArrayBuffer/Buffer compatibility in ExcelJS
    await workbook.xlsx.load(normalizedBuf);
  } catch (err) {
    // Last-resort SheetJS -> ExcelJS normalization if ExcelJS choked on quirky third-party XML
    try {
      const reparsed = XLSX.read(normalizedBuf, { type: "buffer", cellDates: true, cellFormula: true });
      if (reparsed.SheetNames.length > 0) {
        const cleanBuf = Buffer.from(XLSX.write(reparsed, { type: "buffer", bookType: "xlsx" }));
        // @ts-expect-error - ArrayBuffer/Buffer compatibility in ExcelJS
        await workbook.xlsx.load(cleanBuf);
        return workbook;
      }
    } catch {
      // fall through to clean 422 message
    }
    const raw = err instanceof Error ? err.message : "";
    throw new ExcelClientValidationError(
      `Unable to read workbook XML structure${raw ? ` (${raw})` : ""}. Ensure the file is a valid Excel workbook and try again.`
    );
  }
  return workbook;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function buildValidatedIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function normalizeDateCell(
  cellVal: ExcelJS.Cell,
  allowTextOnlyVerifier = false
): { ok: boolean; value: string; raw: string } {
  const rawVal = cellVal.value;
  if (rawVal instanceof Date && !Number.isNaN(rawVal.getTime())) {
    const adjusted = new Date(rawVal.getTime() + 12 * 3600 * 1000);
    return { ok: true, value: adjusted.toISOString().slice(0, 10), raw: rawVal.toISOString() };
  }
  if (
    rawVal &&
    typeof rawVal === "object" &&
    "result" in rawVal &&
    rawVal.result instanceof Date &&
    !Number.isNaN(rawVal.result.getTime())
  ) {
    const adjusted = new Date(rawVal.result.getTime() + 12 * 3600 * 1000);
    return {
      ok: true,
      value: adjusted.toISOString().slice(0, 10),
      raw: rawVal.result.toISOString(),
    };
  }

  if (typeof rawVal === "number" && Number.isFinite(rawVal) && rawVal > 1000 && rawVal < 100000) {
    const utcMs = Math.round((rawVal - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      return { ok: true, value: dt.toISOString().slice(0, 10), raw: String(rawVal) };
    }
  }

  const raw = extractRawCellText(cellVal);
  if (
    !raw ||
    EMPTY_PLACEHOLDERS.has(raw.toLowerCase()) ||
    DATE_STATUS_PLACEHOLDER_RE.test(raw)
  ) {
    return { ok: true, value: "", raw };
  }

  // A cell holding more than one date ("15/2/2025, 06/09/2025") is kept exactly as typed;
  // reading only the first date would silently drop the others.
  if (countDatesInText(raw) > 1) {
    return { ok: true, value: raw, raw };
  }

  const isoMatch = raw.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (isoMatch) {
    const iso = buildValidatedIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (iso) return { ok: true, value: iso, raw };
  }

  const dmyMatch = raw.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    let yr = Number(dmyMatch[3]);
    if (yr < 100) yr += yr >= 50 ? 1900 : 2000;
    const day = b > 12 ? b : a;
    const month = b > 12 ? a : b;
    const iso = buildValidatedIsoDate(yr, month, day);
    if (iso) return { ok: true, value: iso, raw };
  }

  const dMonY = raw.match(/\b(\d{1,2})[\s,-]+([A-Za-z]{3,9})[\s,-]+(\d{2,4})\b/);
  if (dMonY && MONTH_MAP[dMonY[2].toLowerCase()]) {
    let yr = Number(dMonY[3]);
    if (yr < 100) yr += yr >= 50 ? 1900 : 2000;
    const iso = buildValidatedIsoDate(yr, MONTH_MAP[dMonY[2].toLowerCase()], Number(dMonY[1]));
    if (iso) return { ok: true, value: iso, raw };
  }
  const monDY = raw.match(/\b([A-Za-z]{3,9})[\s,-]+(\d{1,2})[\s,.-]+(\d{2,4})\b/);
  if (monDY && MONTH_MAP[monDY[1].toLowerCase()]) {
    let yr = Number(monDY[3]);
    if (yr < 100) yr += yr >= 50 ? 1900 : 2000;
    const iso = buildValidatedIsoDate(yr, MONTH_MAP[monDY[1].toLowerCase()], Number(monDY[2]));
    if (iso) return { ok: true, value: iso, raw };
  }

  if (allowTextOnlyVerifier && !/\d/.test(raw)) {
    return { ok: true, value: "", raw };
  }

  return { ok: false, value: raw, raw };
}

function normalizeOptionValue(raw: string, options: string[]): string | null {
  const trimmed = raw.trim();
  if (!trimmed || EMPTY_PLACEHOLDERS.has(trimmed.toLowerCase())) return "";
  const lower = trimmed.toLowerCase();
  const exact = options.find((opt) => opt.toLowerCase() === lower);
  if (exact) return exact;

  const hasYes = options.includes("Yes");
  const hasNo = options.includes("No");
  if (hasYes && (lower === "y" || lower === "true" || lower === "1" || lower.startsWith("yes"))) {
    return "Yes";
  }
  if (hasNo && (lower === "n" || lower === "false" || lower === "0" || lower.startsWith("no"))) {
    return "No";
  }
  return null;
}

function parseSingleNumberToken(
  token: string,
  isSalaryField: boolean,
  allowNegative = false
): number | null {
  const cleaned = token
    .replace(/[₹$]/g, "")
    .replace(/\b(rs\.?|inr)\b/gi, "")
    .replace(/,/g, "")
    .trim();
  if (!cleaned) return null;

  const lpaMatch = cleaned.match(/^([\d.]+)\s*(lpa|lac|lacs|lakh|lakhs|ctc)$/i);
  if (lpaMatch) {
    const val = Number(lpaMatch[1]);
    if (!Number.isFinite(val) || (!allowNegative && val < 0)) return null;
    if (lpaMatch[2].toLowerCase() === "ctc") {
      return val < 100 ? Math.round(val * 100000) : val;
    }
    return Math.round(val * 100000);
  }

  const kMatch = cleaned.match(/^([\d.]+)\s*k$/i);
  if (kMatch) {
    const val = Number(kMatch[1]);
    if (!Number.isFinite(val) || (!allowNegative && val < 0)) return null;
    return Math.round(val * 1000);
  }

  const numOnly = cleaned.replace(/\s*(yrs?|years?)\s*$/i, "").trim();
  const num = Number(numOnly);
  if (!Number.isFinite(num) || (!allowNegative && num < 0)) return null;
  if (isSalaryField && num > 0 && num < 100) {
    // Handles values like "8.3" entered in lakhs in GMS Median Salary
    return Math.round(num * 100000);
  }
  return num;
}

function normalizeNumberValue(
  raw: string,
  isSalaryField = false,
  allowNegative = false
): { ok: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (!trimmed || EMPTY_PLACEHOLDERS.has(trimmed.toLowerCase())) {
    return { ok: true, value: null };
  }

  if (isSalaryField) {
    // Handle parenthesized range/amount like "Based on Performance (3.5 - 4 LPA)"
    const parenMatch = trimmed.match(/\(([^)]*\d[^)]*)\)/);
    if (parenMatch) {
      const inner = normalizeNumberValue(parenMatch[1], true, allowNegative);
      if (inner.ok && inner.value !== null) {
        return inner;
      }
    }
    if (/^(based on performance|performance based|variable|tbd|to be decided|negotiable|as per norms|confidential|not disclosed)$/i.test(trimmed)) {
      return { ok: true, value: null };
    }
  }

  // Handle range expressions like "5k-15K" or "4.5-6.5 lpa"
  const rangeMatch = trimmed.match(/^(.+?)\s*[-–]\s*(.+)$/);
  if (rangeMatch && !trimmed.startsWith("-")) {
    const suffixMatch = rangeMatch[2].match(/(lpa|lac|lacs|lakh|lakhs|k)$/i);
    let leftToken = rangeMatch[1].trim();
    if (suffixMatch && !/(lpa|lac|lacs|lakh|lakhs|k)$/i.test(leftToken)) {
      leftToken = `${leftToken} ${suffixMatch[1]}`;
    }
    const leftVal = parseSingleNumberToken(leftToken, isSalaryField, allowNegative);
    const rightVal = parseSingleNumberToken(rangeMatch[2].trim(), isSalaryField, allowNegative);
    if (leftVal !== null && rightVal !== null) {
      return { ok: true, value: Math.round((leftVal + rightVal) / 2) };
    }
  }

  const parsed = parseSingleNumberToken(trimmed, isSalaryField, allowNegative);
  if (parsed === null) return { ok: false, value: null };
  return { ok: true, value: parsed };
}

function isSerialColumnLabel(label: string): boolean {
  return /^(sl\.?\s*no\.?|sr\.?\s*no\.?|s\.?\s*no\.?)$/i.test(label.trim());
}

function isPlainNumber(v: unknown): boolean {
  return String(v ?? "").trim() !== "" && Number.isFinite(Number(v));
}

/** The f(BC) / f(BO) line under the FRU table once its official value is filled in: the FRU score needs it. */
function holdsOfficialScore(row: ExcelJS.Row, category: Category): boolean {
  const columns = category.fields.map((f) => columnLettersToIndex(f.key));
  return (
    isOfficialScoreRow(extractRawCellText(row.getCell(columns[0]))) &&
    columns.slice(1).some((c) => {
      const cell = row.getCell(c);
      return !cell.formula && isPlainNumber(extractRawCellText(cell));
    })
  );
}

/** Writes a saved f(BC) / f(BO) value on its own template line instead of among the data rows. */
function writeOfficialScore(
  ws: ExcelJS.Worksheet,
  dataStartRow: number,
  fields: Field[],
  recValues: Record<string, string | number>,
  written: Set<number>
): void {
  const labelCol = columnLettersToIndex(fields[0].key);
  const code = (v: unknown) => String(v ?? "").trim().slice(0, 5).toLowerCase();
  for (let r = dataStartRow; r <= ws.rowCount; r++) {
    if (code(extractRawCellText(ws.getRow(r).getCell(labelCol))) !== code(recValues[fields[0].key])) continue;
    if (written.has(r)) return; // college-wide export: one official value for the institution
    written.add(r);
    for (const field of fields.slice(1)) {
      const val = recValues[field.key];
      const cell = ws.getRow(r).getCell(columnLettersToIndex(field.key));
      // A column that mixes numbers and formulas is saved as text ("0.8").
      if (isPlainNumber(val) && !cell.formula) cell.value = Number(val);
    }
    return;
  }
}

function validateWorksheetRows(
  targetSheet: ExcelJS.Worksheet,
  category: Category | undefined,
  authorizedDepartmentCode: string | null,
  authorizedDepartmentName?: string | null
): {
  addedCount: number;
  rejectedCount: number;
  errors: Array<{ sheet: string; coordinate: string; message: string }>;
  previewRows: ImportPreviewRow[];
} {
  let addedCount = 0;
  let rejectedCount = 0;
  const errors: Array<{ sheet: string; coordinate: string; message: string }> = [];
  const previewRows: ImportPreviewRow[] = [];
  const capacityLimit = category?.capacity || 1000;
  let parsedRows = 0;

  const isSummaryCategory = Boolean(
    category &&
      (category.view === "mixed" || /dashboard|summary|denominator/i.test(category.name))
  );

  targetSheet.eachRow((row, rowNumber) => {
    const headerRowThreshold = category?.headerRow ?? (category ? 4 : 3);
    if (rowNumber <= headerRowThreshold) return;
    if (
      category &&
      isFooterOrNoteRow(row, isSummaryCategory) &&
      !holdsOfficialScore(row, category)
    ) {
      return;
    }

    const rowValues: Record<string, string | number> = {};
    let hasAnySubstantiveValue = false;

    if (category) {
      const isCustomCategory = Boolean(category.isCustom);
      for (const field of category.fields) {
        if (field.computed) continue;
        const colIdx = columnLettersToIndex(field.key);
        const cellVal = row.getCell(colIdx);
        // A misplaced template formula is not something a person typed.
        if (field.overFormula && cellVal.type === ExcelJS.ValueType.Formula) continue;
        const isSerial = isSerialColumnLabel(field.label);

        if (field.type === "date") {
          const parsedDate = normalizeDateCell(
            cellVal,
            field.label.toLowerCase().includes("verifier")
          );
          if (!parsedDate.ok) {
            if (isCustomCategory) {
              const fallbackText = extractRawCellText(cellVal);
              if (fallbackText) {
                if (!isSerial) hasAnySubstantiveValue = true;
                rowValues[field.key] = fallbackText;
              }
              continue;
            }
            rejectedCount++;
            errors.push({
              sheet: targetSheet.name,
              coordinate: `${field.key}${rowNumber}`,
              message: `Invalid date "${parsedDate.raw}" for "${field.label}". Expected YYYY-MM-DD or DD/MM/YYYY.`,
            });
            return;
          }
          if (parsedDate.value !== "") {
            if (!isSerial) hasAnySubstantiveValue = true;
            rowValues[field.key] = parsedDate.value;
          } else if (isCustomCategory && parsedDate.raw) {
            // Keep status words typed in a date column ("Continuing", "Present", "-", "NA") as written.
            // They do not by themselves make an otherwise empty row a record.
            rowValues[field.key] = parsedDate.raw;
          }
          continue;
        }

        const rawText = extractRawCellText(cellVal);
        if (rawText === "") continue;

        if (field.type === "number") {
          const isSalary = /salary|ctc/i.test(field.label);
          const numRes = normalizeNumberValue(rawText, isSalary, isCustomCategory);
          if (!numRes.ok) {
            if (isCustomCategory) {
              if (!isSerial) hasAnySubstantiveValue = true;
              rowValues[field.key] = rawText;
              continue;
            }
            rejectedCount++;
            errors.push({
              sheet: targetSheet.name,
              coordinate: `${field.key}${rowNumber}`,
              message: `Invalid numeric value "${rawText}" for "${field.label}".`,
            });
            return;
          }
          if (numRes.value !== null) {
            if (!isSerial) hasAnySubstantiveValue = true;
            rowValues[field.key] = numRes.value;
          }
          continue;
        }

        if (field.options.length > 0) {
          const matchedOpt = normalizeOptionValue(rawText, field.options);
          if (matchedOpt === null) {
            if (isCustomCategory) {
              if (!isSerial) hasAnySubstantiveValue = true;
              rowValues[field.key] = rawText;
              continue;
            }
            rejectedCount++;
            errors.push({
              sheet: targetSheet.name,
              coordinate: `${field.key}${rowNumber}`,
              message: `Value "${rawText}" is not in allowed dropdown options (${field.options.join(", ")}) for "${field.label}".`,
            });
            return;
          }
          if (matchedOpt !== "") {
            if (!isSerial) hasAnySubstantiveValue = true;
            rowValues[field.key] = matchedOpt;
          }
          continue;
        }

        if (!isSerial) hasAnySubstantiveValue = true;
        rowValues[field.key] = rawText;
      }
    } else {
      const text = extractRawCellText(row.getCell(3));
      if (text) hasAnySubstantiveValue = true;
    }

    // Skip unused pre-numbered blank template rows (where only Sl. No. is present)
    if (!hasAnySubstantiveValue) return;
    parsedRows++;

    if (parsedRows > capacityLimit) {
      rejectedCount++;
      errors.push({
        sheet: targetSheet.name,
        coordinate: `A${rowNumber}`,
        message: `Row count exceeds protected template capacity (${capacityLimit} rows). Capacity expansion requires versioned template approval.`,
      });
      return;
    }

    const deptField = category?.fields.find((f) => f.department);
    const rawRowDept = deptField
      ? extractRawCellText(row.getCell(columnLettersToIndex(deptField.key)))
      : !category
      ? extractRawCellText(row.getCell(2))
      : "";
    let rowDept = rawRowDept || authorizedDepartmentCode || "INSTITUTIONAL";

    let isAuthorizedMatch =
      !authorizedDepartmentCode ||
      Boolean(category?.isCustom) ||
      rowDept === "" ||
      rowDept === "INSTITUTIONAL" ||
      matchesAuthorizedDepartment(rowDept, authorizedDepartmentCode, authorizedDepartmentName);

    // SS PhD Data: Research Centre "MRF" rows list the department in Column E (Research Programme / Discipline)
    if (
      !isAuthorizedMatch &&
      (category?.id === "tlr-ss-phd-data" ||
        /ss\s*phd\s*data/i.test(category?.name || targetSheet.name)) &&
      authorizedDepartmentCode &&
      /^(mrf|mitm|research\s*centre|mit\s*mysore)$/i.test(rawRowDept)
    ) {
      const disciplineText = extractRawCellText(row.getCell(5));
      if (
        disciplineText &&
        matchesAuthorizedDepartment(
          disciplineText,
          authorizedDepartmentCode,
          authorizedDepartmentName
        )
      ) {
        isAuthorizedMatch = true;
      }
    }

    if (!isAuthorizedMatch) {
      rejectedCount++;
      errors.push({
        sheet: targetSheet.name,
        coordinate: `${deptField?.key || "B"}${rowNumber}`,
        message: `Cross-department record detected (${rowDept}). User is restricted to ${authorizedDepartmentCode}.`,
      });
      previewRows.push({
        sheet: targetSheet.name,
        rowIndex: rowNumber,
        department: rowDept,
        status: "rejected",
        values: rowValues,
      });
    } else {
      if (authorizedDepartmentCode && deptField && rawRowDept) {
        rowDept = authorizedDepartmentCode;
        if (!category?.isCustom) {
          rowValues[deptField.key] = authorizedDepartmentCode;
        }
      }
      addedCount++;
      previewRows.push({
        sheet: targetSheet.name,
        rowIndex: rowNumber,
        department: rowDept,
        status: "valid",
        values: rowValues,
      });
    }
  });

  return { addedCount, rejectedCount, errors, previewRows };
}

const HEADER_KEYWORD_RE =
  /\b(sl\.?\s*no|sr\.?\s*no|s\.?\s*no|usn|student|faculty|scholar|department|dept|programme|program|level|name|designation|appointment|academic\s*year|year|semester|gender|origin|state|country|date|employer|salary|ctc|intake|enrolled|placed|higher\s*studies|publication|patent|title|doi|author|citation|funding|consultancy|facility|stakeholder|contact|verified|verification|remarks|evidence|reference|document|component|indicator|subject|total|avg|result|ia|ext|tuition|reimbursement)\b/i;

const DATA_VALUE_PENALTY_RE =
  /^(?:\d[A-Z]{2}\d{2}[A-Z]{2}\d{2,3}|man|woman|male|female|indian|foreign|regular|contract|yes|no|pending|relieved|available|ug|pg)$/i;

const NON_NUMERIC_HEADER_RE =
  /\b(id|code|usn|year|ay|period|programme|program|name|title|doi|url|link|email|phone|mobile|contact|basis|source|reference|ref|document|evidence|proof|remark|remarks|status|level|type|mode|category|designation|qualification|discipline|employer|organisation|organization|agency|client|location|address|state|country|gender|origin|band|role|verifier|verified|compiler|authority|university|jurisdiction|aadhaar|aadhar|pan)\b/i;

const EXPLICIT_NUMERIC_HEADER_RE =
  /^(count|total|approved\s*intake|total\s*enrolled|annual\s*salary|ctc|amount|expenditure|capital|operational|years\s*of\s*experience|marks|score|weightage)\b/i;

const ENTITY_OR_META_COLUMN_RE =
  /^(sl\.?\s*no\.?|sr\.?\s*no\.?|s\.?\s*no\.?|usn|student\s*name|faculty\s*name|scholar\s*name|name|department|programme|program)$/i;

function detectWorksheetHeaderStructure(ws: ExcelJS.Worksheet): {
  headerRow: number;
  columnLabels: Map<number, string>;
  maxCol: number;
} {
  let bestHeaderRow = 1;
  let bestScore = -1000;
  const maxScanRow = Math.min(12, Math.max(1, ws.rowCount));

  for (let r = 1; r <= maxScanRow; r++) {
    const row = ws.getRow(r);
    const seenLabels = new Set<string>();
    let distinctTextCols = 0;
    let keywordBonus = 0;
    let styleBonus = 0;
    let dataPenalty = 0;
    const maxC = Math.min(50, Math.max(row.cellCount, ws.columnCount || 0));

    for (let c = 1; c <= maxC; c++) {
      const cell = row.getCell(c);
      if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
        continue;
      }
      const val = cell.value;
      const text = extractRawCellText(cell);
      if (!text) continue;
      if (val && typeof val === "object" && ("formula" in val || "sharedFormula" in val)) {
        dataPenalty += 15;
      }
      if (DATA_VALUE_PENALTY_RE.test(text)) {
        dataPenalty += 20;
      } else if (c === 1 && /^\d+$/.test(text) && Number(text) <= 50) {
        dataPenalty += 25;
      }
      if (HEADER_KEYWORD_RE.test(text)) {
        keywordBonus += 8;
      }
      if (cell.font?.bold) {
        styleBonus += 1;
      }
      const norm = text.toLowerCase();
      if (seenLabels.has(norm)) continue;
      seenLabels.add(norm);
      if (typeof val === "string" || (val && typeof val === "object" && "richText" in val)) {
        if (text.length <= 80) distinctTextCols++;
      }
    }

    const distinctCols = seenLabels.size;
    const baseScore = distinctCols >= 2 ? distinctTextCols * 3 + distinctCols : distinctCols;
    const score = baseScore + keywordBonus + styleBonus - dataPenalty;
    if (distinctCols > 0 && score > bestScore) {
      bestScore = score;
      bestHeaderRow = r;
    }
  }

  let topHeaderRow = bestHeaderRow;
  let effectiveHeaderRow = bestHeaderRow;
  const maxCol = Math.min(
    50,
    Math.max(1, ws.getRow(bestHeaderRow).cellCount, ws.columnCount || 1)
  );
  const columnLabels = new Map<number, string>();

  const isSubHeaderPair = (parentIdx: number, subIdx: number): boolean => {
    if (parentIdx < 1 || subIdx > ws.rowCount) return false;
    const pRow = ws.getRow(parentIdx);
    const sRow = ws.getRow(subIdx);
    let hasUsnOrSerialData = false;
    let subTokenCount = 0;
    let totalSubNonEmpty = 0;
    let duplicateTopHeaders = 0;
    const topRawCounts = new Map<string, number>();

    for (let c = 1; c <= maxCol; c++) {
      const topTxt = extractRawCellText(pRow.getCell(c));
      if (topTxt) {
        const k = topTxt.toLowerCase();
        topRawCounts.set(k, (topRawCounts.get(k) || 0) + 1);
      }
    }
    for (const cnt of topRawCounts.values()) {
      if (cnt >= 2) duplicateTopHeaders++;
    }

    for (let c = 1; c <= maxCol; c++) {
      const txt = extractRawCellText(sRow.getCell(c));
      if (!txt) continue;
      totalSubNonEmpty++;
      if (/^\d[A-Z]{2}\d{2}[A-Z]{2}\d{2,3}$/i.test(txt) || (c === 1 && /^\d+$/.test(txt))) {
        hasUsnOrSerialData = true;
      }
      if (txt.length <= 16 && /^[A-Za-z0-9./# -]+$/.test(txt) && !/^\d+$/.test(txt)) {
        subTokenCount++;
      }
    }

    return (
      !hasUsnOrSerialData &&
      duplicateTopHeaders >= 1 &&
      totalSubNonEmpty >= 3 &&
      subTokenCount >= Math.ceil(totalSubNonEmpty * 0.7)
    );
  };

  if (bestHeaderRow > 1 && isSubHeaderPair(bestHeaderRow - 1, bestHeaderRow)) {
    topHeaderRow = bestHeaderRow - 1;
    effectiveHeaderRow = bestHeaderRow;
  } else if (bestHeaderRow < ws.rowCount && isSubHeaderPair(bestHeaderRow, bestHeaderRow + 1)) {
    topHeaderRow = bestHeaderRow;
    effectiveHeaderRow = bestHeaderRow + 1;
  }

  const headerRowObj = ws.getRow(topHeaderRow);
  for (let c = 1; c <= maxCol; c++) {
    const topLabel = extractRawCellText(headerRowObj.getCell(c));
    if (effectiveHeaderRow > topHeaderRow) {
      const subLabel = extractRawCellText(ws.getRow(effectiveHeaderRow).getCell(c));
      if (topLabel && subLabel && topLabel.toLowerCase() !== subLabel.toLowerCase()) {
        columnLabels.set(c, `${topLabel} (${subLabel})`);
      } else {
        columnLabels.set(c, subLabel || topLabel);
      }
    } else {
      columnLabels.set(c, topLabel);
    }
  }

  return { headerRow: effectiveHeaderRow, columnLabels, maxCol };
}

function isFloatingRightSidebarBlock(
  ws: ExcelJS.Worksheet,
  startCol: number,
  maxCol: number,
  headerRow: number,
  columnLabels: Map<number, string>,
  mainTableDataRows: number
): boolean {
  let populatedCols = 0;
  let calcOrBlankHeaders = 0;
  let hasFormulaInRight = false;
  let maxRightRows = 0;
  const scanEnd = Math.min(ws.rowCount, headerRow + 300);

  for (let c = startCol; c <= maxCol; c++) {
    const lbl = (columnLabels.get(c) || "").trim();
    let colNonEmpty = 0;
    for (let r = headerRow + 1; r <= scanEnd; r++) {
      const cell = ws.getRow(r).getCell(c);
      const sv = cell.value;
      if (sv && typeof sv === "object" && ("formula" in sv || "sharedFormula" in sv)) {
        hasFormulaInRight = true;
      }
      if (extractRawCellText(cell)) colNonEmpty++;
    }
    if (lbl || colNonEmpty > 0) {
      populatedCols++;
      maxRightRows = Math.max(maxRightRows, colNonEmpty);
      if (!lbl || /calculation|calculations|summary|legend|status/i.test(lbl)) {
        calcOrBlankHeaders++;
      }
    }
  }

  if (populatedCols === 0) return false;
  if (calcOrBlankHeaders === populatedCols && (hasFormulaInRight || mainTableDataRows > maxRightRows + 5)) {
    return true;
  }
  const firstLabel = (columnLabels.get(startCol) || "").trim();
  if (/calculations?|summary|legend/i.test(firstLabel) && hasFormulaInRight) {
    return true;
  }
  return false;
}

export class ExcelEngine {
  /**
   * Staged validation of uploaded Excel file against exact source category schema from catalog.json
   */
  static async validateImport(
    buffer: Buffer | ArrayBuffer,
    expectedWorkbookCode: string,
    authorizedDepartmentCode: string | null,
    categoryId?: string,
    authorizedDepartmentName?: string | null,
    customCategories?: Category[]
  ): Promise<ImportValidationResult> {
    const buf = buffer instanceof ArrayBuffer ? Buffer.from(buffer) : Buffer.from(buffer);
    const workbook = await loadValidatedWorkbook(
      buf,
      "Uploaded workbook exceeds maximum 10 MiB boundary."
    );

    const sheetCount = workbook.worksheets.length;
    const pool = customCategories && customCategories.length > 0 ? customCategories : categories;
    const category: Category | undefined = categoryId
      ? pool.find((c) => c.id === categoryId) || categoryById(categoryId)
      : undefined;
    const targetSheet =
      (category
        ? workbook.worksheets.find(
            (w) => w.name.trim().toLowerCase() === category.name.trim().toLowerCase()
          )
        : undefined) ||
      workbook.worksheets.find((w) => !w.name.toLowerCase().includes("read me")) ||
      workbook.worksheets[0];

    if (!targetSheet) {
      return {
        isValid: false,
        workbookCode: expectedWorkbookCode,
        categoryId: categoryId || expectedWorkbookCode,
        sheetName: "Unknown",
        matchedTemplate: `NIRF_${expectedWorkbookCode}`,
        sheetCount,
        addedCount: 0,
        modifiedCount: 0,
        rejectedCount: 1,
        errors: [
          {
            sheet: "Workbook",
            coordinate: "A1",
            message: "No valid worksheet found in uploaded file.",
          },
        ],
        previewRows: [],
      };
    }

    const preErrors: Array<{ sheet: string; coordinate: string; message: string }> = [];
    if (
      category &&
      !workbook.worksheets.some(
        (w) => w.name.trim().toLowerCase() === category.name.trim().toLowerCase()
      ) &&
      categoryId &&
      sheetCount > 1
    ) {
      preErrors.push({
        sheet: category.name,
        coordinate: "A1",
        message: `Expected worksheet "${category.name}" was not found in the uploaded workbook.`,
      });
    }

    const rowValidation = validateWorksheetRows(
      targetSheet,
      category,
      authorizedDepartmentCode,
      authorizedDepartmentName
    );
    const errors = [...preErrors, ...rowValidation.errors];

    return {
      isValid: errors.length === 0,
      workbookCode: expectedWorkbookCode,
      categoryId: category?.id || expectedWorkbookCode,
      sheetName: targetSheet.name,
      matchedTemplate: `NIRF_${expectedWorkbookCode}_Original`,
      sheetCount,
      addedCount: rowValidation.addedCount,
      modifiedCount: 0,
      rejectedCount: rowValidation.rejectedCount,
      errors,
      previewRows: rowValidation.previewRows,
    };
  }

  /**
   * Whole-workbook multi-sheet validation across every worksheet in a consolidated workbook (.xlsx).
   */
  static async validateFullWorkbook(
    buffer: Buffer | ArrayBuffer,
    expectedWorkbookCode: string,
    role: string,
    authorizedDepartmentCode: string | null,
    authorizedDepartmentName?: string | null,
    assignedCategoryIds: string[] = [],
    customCategories?: Category[]
  ): Promise<FullWorkbookValidationResult> {
    const buf = buffer instanceof ArrayBuffer ? Buffer.from(buffer) : Buffer.from(buffer);
    const workbook = await loadValidatedWorkbook(
      buf,
      "Uploaded workbook exceeds maximum 10 MiB boundary."
    );

    const sheetResults: SheetImportSummary[] = [];
    const allErrors: Array<{ sheet: string; coordinate: string; message: string }> = [];
    let totalAdded = 0;
    let totalRejected = 0;

    const pool = customCategories && customCategories.length > 0 ? customCategories : categories;
    const moduleCats = pool.filter((c) => c.module === expectedWorkbookCode);

    for (const ws of workbook.worksheets) {
      const wLower = ws.name.trim().toLowerCase();
      const cat = moduleCats.find((c) => {
        const cLower = c.name.trim().toLowerCase();
        return cLower === wLower || cLower.slice(0, 31) === wLower;
      });
      if (!cat) {
        sheetResults.push({
          categoryId: "",
          sheetName: ws.name,
          scope: "unknown",
          status: "skipped_readonly",
          note: `Unrecognized worksheet "${ws.name}" for ${expectedWorkbookCode} (skipped).`,
          addedCount: 0,
          rejectedCount: 0,
          errors: [],
          previewRows: [],
        });
        continue;
      }

      if (cat.view === "guidance" || cat.view === "analytics") {
        sheetResults.push({
          categoryId: cat.id,
          sheetName: cat.name,
          scope: cat.scope,
          status: "skipped_readonly",
          note: `${cat.view === "guidance" ? "Guidance" : "Analytics/Formula"} sheet (auto-calculated in portal).`,
          addedCount: 0,
          rejectedCount: 0,
          errors: [],
          previewRows: [],
        });
        continue;
      }

      const isAuthorizedSheet =
        role === "super_admin" ||
        (cat.scope === "verified-department-and-category-assignment" &&
          (role === "department_admin" ||
            ((role === "coordinator" || role === "faculty") &&
              assignedCategoryIds.includes(cat.id))));

      if (!isAuthorizedSheet) {
        sheetResults.push({
          categoryId: cat.id,
          sheetName: cat.name,
          scope: cat.scope,
          status: "skipped_scope",
          note:
            cat.scope === "verified-department-and-category-assignment"
              ? "Not assigned to your coordinator account (skipped)."
              : "Institutional scope — editable by Super Admin only (skipped).",
          addedCount: 0,
          rejectedCount: 0,
          errors: [],
          previewRows: [],
        });
        continue;
      }

      const res = validateWorksheetRows(
        ws,
        cat,
        role === "super_admin" ? null : authorizedDepartmentCode,
        authorizedDepartmentName
      );
      totalAdded += res.addedCount;
      totalRejected += res.rejectedCount;
      allErrors.push(...res.errors);

      sheetResults.push({
        categoryId: cat.id,
        sheetName: cat.name,
        scope: cat.scope,
        status: res.errors.length > 0 ? "error" : "valid",
        note:
          res.addedCount === 0 && res.errors.length === 0
            ? "No non-empty records entered on this sheet."
            : undefined,
        addedCount: res.addedCount,
        rejectedCount: res.rejectedCount,
        errors: res.errors,
        previewRows: res.previewRows,
      });
    }

    return {
      isValid: allErrors.length === 0,
      workbookCode: expectedWorkbookCode,
      sheetCount: workbook.worksheets.length,
      addedCount: totalAdded,
      rejectedCount: totalRejected,
      errors: allErrors,
      sheetResults,
    };
  }

  /**
   * Exact-Template Export preserving original OOXML styles, worksheets, and formula strings.
   * For scoped exports where package-wide leakage scrubbing cannot be guaranteed across shared strings/caches,
   * fail closed rather than risking cross-department data leakage.
   */
  static async exportScopedWorkbook(
    templateBuffer: Buffer | ArrayBuffer,
    authorizedDepartmentCode?: string,
    options?: { allowDepartmentScrubForUnitTest?: boolean }
  ): Promise<Buffer> {
    if (authorizedDepartmentCode && !options?.allowDepartmentScrubForUnitTest) {
      throw new Error(
        "Restricted department export is blocked until full package-wide OOXML leakage proof is verified in Phase 8."
      );
    }

    const workbook = await loadValidatedWorkbook(
      templateBuffer instanceof ArrayBuffer ? Buffer.from(templateBuffer) : Buffer.from(templateBuffer),
      "Template workbook exceeds maximum 10 MiB limit."
    );

    if (authorizedDepartmentCode) {
      workbook.eachSheet((worksheet) => {
        if (worksheet.name.toLowerCase().includes("read me")) return;

        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber <= 3) return;
          const deptVal = extractRawCellText(row.getCell(2));
          if (deptVal && deptVal !== authorizedDepartmentCode) {
            row.eachCell((cell) => {
              cell.value = null;
            });
          }
        });
      });
    }

    const exported = await workbook.xlsx.writeBuffer();
    return Buffer.from(exported);
  }

  static async ensureCleanXlsxBuffer(buffer: Buffer | ArrayBuffer): Promise<Buffer> {
    const buf = buffer instanceof ArrayBuffer ? Buffer.from(buffer) : Buffer.from(buffer);
    return normalizeToSupportedXlsxBuffer(buf);
  }

  /**
   * Exports from the official clean template buffer (preserving all original OOXML styles,
   * dropdown validations, guidance sheets, and live Excel formulas) and populates strictly
   * RLS-authorized records into input cells without overwriting formulas.
   */
  static async exportFromOfficialTemplate(
    templateBuffer: Buffer | ArrayBuffer,
    moduleCode: string,
    scopedRecordsByCategory: Record<string, Array<Record<string, string | number>>> = {},
    customCategories?: Category[],
    options?: {
      restrictToProvidedCategories?: boolean;
      clearExistingDataRows?: boolean;
      /** College-wide export: every department's saved copy of a template total line is dropped. */
      dropRepeatedTemplateTotals?: boolean;
      /** College-wide export: headings of columns to add after the template's own (per worksheet id). */
      extraColumns?: Record<string, string[]>;
      /** Data export: every formula becomes the plain value the portal calculated, as on the screen. */
      calculatedValues?: EvaluatedFormulaResult[];
    }
  ): Promise<Buffer> {
    const workbook = await loadValidatedWorkbook(
      templateBuffer instanceof ArrayBuffer ? Buffer.from(templateBuffer) : Buffer.from(templateBuffer),
      "Template workbook exceeds maximum 10 MiB limit."
    );

    correctWorkbookFormulas(workbook);
    const pool = customCategories && customCategories.length > 0 ? customCategories : categories;
    const modCategories = pool.filter((c) => c.module === moduleCode);

    if (options?.clearExistingDataRows) {
      const catBySheetName = new Map<string, Category>();
      for (const c of modCategories) {
        const lower = c.name.trim().toLowerCase();
        catBySheetName.set(lower, c);
        catBySheetName.set(lower.slice(0, 31), c);
      }
      for (const ws of workbook.worksheets) {
        const catMeta = catBySheetName.get(ws.name.trim().toLowerCase());
        const isSummaryOrGuidance =
          !catMeta ||
          catMeta.view === "guidance" ||
          catMeta.view === "analytics" ||
          catMeta.view === "mixed" ||
          ((catMeta.formulaSpecs?.length ?? 0) > 0 && /dashboard|summary|denominator/i.test(ws.name));
        if (isSummaryOrGuidance) continue;

        const fieldColIndices = new Set(catMeta.fields.map((f) => columnLettersToIndex(f.key)));
        const dataStartRow = (catMeta.headerRow ?? 4) + 1;
        let footerSectionStarted = false;

        ws.eachRow((row, rowNumber) => {
          if (rowNumber < dataStartRow || footerSectionStarted) return;
          if (rowHasProtectedFooterOrRollup(ws, row, fieldColIndices)) {
            footerSectionStarted = true;
            return;
          }
          row.eachCell((cell, colNumber) => {
            if (!fieldColIndices.has(colNumber)) return;
            if (
              cell.value &&
              typeof cell.value === "object" &&
              ("formula" in cell.value || "sharedFormula" in cell.value)
            ) {
              return;
            }
            cell.value = null;
          });
        });
      }
    }

    for (const cat of modCategories) {
      if (cat.view === "guidance" || cat.view === "analytics") continue;
      const rows = scopedRecordsByCategory[cat.id] || [];
      if (rows.length === 0) continue;

      const catLower = cat.name.trim().toLowerCase();
      const ws = workbook.worksheets.find((w) => {
        const wsLower = w.name.trim().toLowerCase();
        return wsLower === catLower || wsLower === catLower.slice(0, 31);
      });
      if (!ws) continue;

      const fieldColIndices = new Set(cat.fields.map((f) => columnLettersToIndex(f.key)));
      const dataStartRow = (cat.headerRow ?? 4) + 1;
      const isSummaryLike =
        cat.view === "mixed" ||
        ((cat.formulaSpecs?.length ?? 0) > 0 && /dashboard|summary|denominator/i.test(ws.name));

      if (isSummaryLike) {
        let fallbackRowIdx = dataStartRow;
        for (const recValues of rows) {
          const sr = Number((recValues as Record<string, unknown>).__sourceRow);
          const targetRowNum =
            Number.isFinite(sr) && sr >= dataStartRow ? Math.trunc(sr) : fallbackRowIdx++;
          if (targetRowNum >= fallbackRowIdx) fallbackRowIdx = targetRowNum + 1;
          const targetRow = ws.getRow(targetRowNum);
          for (const field of cat.fields) {
            if (field.computed) continue;
            const cell = targetRow.getCell(columnLettersToIndex(field.key));
            if (
              cell.value &&
              typeof cell.value === "object" &&
              ("formula" in cell.value || "sharedFormula" in cell.value)
            ) {
              continue;
            }
            const val = recValues[field.key];
            if (val !== undefined && val !== "") {
              cell.value =
                field.type === "date" ? toExcelDateCellValue(val, cell) : toExcelCellValue(val, cell);
            }
          }
        }
        continue;
      }

      unmergeDataAreaMerges(ws, dataStartRow, fieldColIndices);
      const templateTotalRows = collectTemplateTotalRows(ws, dataStartRow, fieldColIndices);

      // Consolidated export: extra columns (a department's own column, Department) go after the
      // last used column so nothing in the template is overwritten.
      const extraLabels = options?.extraColumns?.[cat.id] || [];
      // "Last used" means a cell with content or a merge; formatting alone (which a template may
      // carry far to the right) does not count, so the added columns sit next to the data.
      let lastUsedCol = Math.max(...[...fieldColIndices]);
      if (extraLabels.length) {
        ws.eachRow({ includeEmpty: false }, (row) => {
          row.eachCell({ includeEmpty: false }, (cell, col) => {
            if (col > lastUsedCol && cell.value !== null && cell.value !== undefined && cell.value !== "") {
              lastUsedCol = col;
            }
          });
        });
        const merges = (ws as unknown as { _merges?: Record<string, { model?: { right?: number } }> })._merges || {};
        for (const m of Object.values(merges)) {
          if ((m.model?.right ?? 0) > lastUsedCol) lastUsedCol = m.model!.right!;
        }
      }
      const extraStartCol = lastUsedCol + 1;
      if (extraLabels.length) {
        const headerRowNum = cat.headerRow ?? 4;
        const headerRow = ws.getRow(headerRowNum);
        const styleSource = headerRow.getCell(Math.max(...[...fieldColIndices]));
        extraLabels.forEach((label, i) => {
          const cell = headerRow.getCell(extraStartCol + i);
          cell.value = label;
          if (styleSource.style) cell.style = JSON.parse(JSON.stringify(styleSource.style));
          ws.getColumn(extraStartCol + i).width = Math.min(40, Math.max(14, label.length + 4));
        });
      }

      let rowIdx = dataStartRow;
      const officialScoreRows = new Set<number>();
      for (const recValues of rows) {
        if (isOfficialScoreRow(recValues[cat.fields[0]?.key])) {
          writeOfficialScore(ws, dataStartRow, cat.fields, recValues, officialScoreRows);
          continue;
        }
        // A saved copy of a template total line (e.g. "Three-year total CC" =SUM(B5:B7)) is already
        // in the template with its live formula; writing it again would show the line twice.
        if (matchAndConsumeTemplateTotalRow(templateTotalRows, recValues, options?.dropRepeatedTemplateTotals)) continue;
        while (rowIdx <= ws.rowCount && rowHasProtectedFooterOrRollup(ws, ws.getRow(rowIdx), fieldColIndices)) {
          rowIdx++;
        }
        const targetRow = ws.getRow(rowIdx++);
        for (const field of cat.fields) {
          if (field.overFormula) {
            // The template's formula in this column is misplaced: the row gets the right one, or its value.
            const spec = cat.formulaSpecs?.find((s) => s.fieldKey === field.key);
            const value = SafeExcelEvaluator.rowColumnValue(spec, recValues, field.key);
            const live =
              spec &&
              !options?.calculatedValues &&
              value === SafeExcelEvaluator.evaluateRowFormula(spec.expression, recValues, spec.rowIndex);
            targetRow.getCell(columnLettersToIndex(field.key)).value = live
              ? { formula: spec.expression.replace(/([A-Z])5\b/g, `$1${targetRow.number}`) }
              : value;
            continue;
          }
          if (options?.calculatedValues) {
            const spec = cat.formulaSpecs?.find((s) => s.fieldKey === field.key);
            if (spec || field.computed) {
              const saved = recValues[field.key];
              const value =
                saved !== undefined && saved !== ""
                  ? saved
                  : spec
                  ? SafeExcelEvaluator.evaluateRowFormula(spec.expression, recValues, spec.rowIndex)
                  : null;
              targetRow.getCell(columnLettersToIndex(field.key)).value = value;
              continue;
            }
          }
          if (field.computed) continue;
          const cell = targetRow.getCell(columnLettersToIndex(field.key));
          if (
            cell.value &&
            typeof cell.value === "object" &&
            ("formula" in cell.value || "sharedFormula" in cell.value)
          ) {
            continue;
          }
          const val = recValues[field.key];
          if (val !== undefined && val !== "") {
            cell.value =
              field.type === "date" ? toExcelDateCellValue(val, cell) : toExcelCellValue(val, cell);
          }
        }
        extraLabels.forEach((_, i) => {
          const val = recValues[`__extra${i}`];
          if (val === undefined || val === "") return;
          const cell = targetRow.getCell(extraStartCol + i);
          cell.value = toExcelCellValue(val, cell);
        });
      }
    }

    // Official scores stand in fixed boxes. A value that was typed into the uploaded workbook itself is
    // taken out of the copy, because the portal does not count it either.
    if (options?.clearExistingDataRows || options?.calculatedValues) {
      const sheetsByName = new Map(workbook.worksheets.map((w) => [w.name.trim().toLowerCase().slice(0, 31), w]));
      for (const { input, value } of SafeExcelEvaluator.officialValues(modCategories, scopedRecordsByCategory)) {
        const cell = sheetsByName.get(input.sheet.trim().toLowerCase().slice(0, 31))?.getCell(input.cell);
        if (cell && !cell.formula) cell.value = value;
      }
    }

    if (options?.calculatedValues) {
      const sheetKey = (name: string) => name.trim().toLowerCase().slice(0, 31);
      const values = new Map(
        options.calculatedValues
          .filter((r) => r.status === "CALCULATED")
          .map((r) => [`${sheetKey(r.sheet)}!${r.cell}`, r.value])
      );
      for (const ws of workbook.worksheets) {
        const formulaCells: ExcelJS.Cell[] = [];
        ws.eachRow((row) =>
          row.eachCell((cell) => {
            if (cell.type === ExcelJS.ValueType.Formula) formulaCells.push(cell);
          })
        );
        for (const cell of formulaCells) cell.value = values.get(`${sheetKey(ws.name)}!${cell.address}`) ?? null;
      }
      workbook.definedNames.model = []; // plain values need none, and some name a removed sheet
    }

    extendShortRanges(workbook, modCategories);
    recalculateWorkbookFormulas(workbook);
    writeMediansForExcel(workbook);

    if (options?.restrictToProvidedCategories && modCategories.length > 0) {
      const allowedNames = new Set<string>();
      for (const c of modCategories) {
        const lower = c.name.trim().toLowerCase();
        allowedNames.add(lower);
        allowedNames.add(lower.slice(0, 31));
      }
      const toRemove = workbook.worksheets.filter(
        (ws) => !allowedNames.has(ws.name.trim().toLowerCase())
      );
      if (toRemove.length < workbook.worksheets.length) {
        for (const ws of toRemove) {
          workbook.removeWorksheet(ws.id);
        }
        if (options.calculatedValues) {
          workbook.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: "visible" }];
        }
      }
    }

    const exported = await workbook.xlsx.writeBuffer();
    return Buffer.from(exported);
  }

  /**
   * One worksheet of an uploaded workbook as an empty template: headings, format, dropdowns and
   * formulas, with nothing that was typed into it. Throws when the worksheet is missing, so the
   * caller falls back to a generated template instead of sending the whole workbook.
   */
  static async exportBlankTemplate(
    templateBuffer: Buffer | ArrayBuffer,
    templateCategories: Category[],
    officialTemplates: Buffer[] = []
  ): Promise<Buffer> {
    const workbook = await loadValidatedWorkbook(
      templateBuffer instanceof ArrayBuffer ? Buffer.from(templateBuffer) : Buffer.from(templateBuffer),
      "Template workbook exceeds maximum 10 MiB limit."
    );
    correctWorkbookFormulas(workbook);
    extendShortRanges(workbook, templateCategories);
    const officialWorkbooks: ExcelJS.Workbook[] = [];
    for (const buffer of officialTemplates) {
      officialWorkbooks.push(await loadValidatedWorkbook(buffer, "Official template is too large."));
    }

    const sheetKey = (name: string) => name.trim().toLowerCase().slice(0, 31);
    const byName = new Map(templateCategories.map((c) => [sheetKey(c.name), c]));
    const wanted = workbook.worksheets.filter((ws) => byName.has(sheetKey(ws.name)));
    if (wanted.length === 0) throw new Error("The worksheet is not in the uploaded workbook.");

    for (const ws of workbook.worksheets) {
      const cat = byName.get(sheetKey(ws.name));
      if (!cat) {
        continue; // removed below
      }
      blankWorksheet(ws, {
        headerRow: cat.headerRow ?? 4,
        fieldColumns: new Set(cat.fields.map((f) => columnLettersToIndex(f.key))),
        view: cat.view,
        officialWorkbooks,
      });
    }
    // Formulas of a dashboard read other worksheets; without them Excel shows #REF!. Each one is
    // replaced by a new, completely empty hidden sheet with the same name, so nothing of it is sent.
    const readNames = new Set(wanted.flatMap((ws) => sheetNamesReadBy(ws)).map(sheetKey));
    const linked = workbook.worksheets
      .filter((w) => !wanted.includes(w) && readNames.has(sheetKey(w.name)))
      .map((w) => w.name);
    for (const ws of workbook.worksheets.filter((w) => !wanted.includes(w))) workbook.removeWorksheet(ws.id);
    for (const name of linked) workbook.addWorksheet(name, { state: "hidden" });
    recalculateWorkbookFormulas(workbook);
    writeMediansForExcel(workbook);
    workbook.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: "visible" }];
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  /**
   * The calculated sheets with plain values, for Faculty: same layout as the uploaded workbook, the
   * same numbers as on the screen, and nothing from the data sheets behind them.
   */
  static async exportResultsWorkbook(
    templateBuffer: Buffer | null,
    resultSheets: Category[],
    results: EvaluatedFormulaResult[],
    recordsByCategory: Record<string, Array<Record<string, string | number>>> = {}
  ): Promise<Buffer> {
    const sheetKey = (name: string) => name.trim().toLowerCase().slice(0, 31);
    const byName = new Map(resultSheets.map((c) => [sheetKey(c.name), c]));
    if (templateBuffer) {
      const workbook = await loadValidatedWorkbook(templateBuffer, "Template workbook exceeds maximum 10 MiB limit.");
      const wanted = workbook.worksheets.filter((ws) => byName.has(sheetKey(ws.name)));
      if (wanted.length > 0) {
        for (const ws of wanted) {
          const cat = byName.get(sheetKey(ws.name))!;
          const values = new Map(results.filter((r) => r.categoryId === cat.id).map((r) => [r.cell, r]));
          const formulaCells: ExcelJS.Cell[] = [];
          ws.eachRow((row) =>
            row.eachCell((cell) => {
              if (cell.type === ExcelJS.ValueType.Formula) formulaCells.push(cell);
            })
          );
          blankWorksheet(ws, {
            headerRow: cat.headerRow ?? 4,
            fieldColumns: new Set(cat.fields.map((f) => columnLettersToIndex(f.key))),
            view: cat.view,
            officialWorkbooks: [workbook],
          });
          for (const cell of formulaCells) cell.value = values.get(cell.address)?.value ?? null;
          // Values typed into the sheet's own boxes, such as official NIRF scores.
          const written = new Set(formulaCells.map((c) => c.address));
          for (const record of recordsByCategory[cat.id] || []) {
            if (typeof record.__sourceRow !== "number") continue;
            for (const field of cat.fields) {
              const value = record[field.key];
              const cell = ws.getCell(`${field.key}${record.__sourceRow}`);
              if (value === undefined || value === "" || written.has(cell.address)) continue;
              cell.value = value;
            }
          }
        }
        for (const ws of workbook.worksheets.filter((w) => !wanted.includes(w))) workbook.removeWorksheet(ws.id);
        workbook.definedNames.model = []; // names of the removed sheets; plain values need none
        for (const ws of wanted) ws.state = "visible";
        workbook.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: "visible" }];
        return Buffer.from(await workbook.xlsx.writeBuffer());
      }
    }
    const workbook = new ExcelJS.Workbook();
    for (const cat of resultSheets) {
      const ws = workbook.addWorksheet(cat.name.slice(0, 31));
      ws.addRow(["Result", "Value"]).font = { bold: true };
      for (const r of results.filter((x) => x.categoryId === cat.id)) {
        ws.addRow([r.label, r.status === "CALCULATED" ? r.value : null]);
      }
      ws.getColumn(1).width = 60;
      ws.getColumn(2).width = 20;
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  /**
   * Fallback generator if clean template file is absent.
   */
  static async generateCleanTemplateWorkbook(
    moduleCode: string,
    scopedRecordsByCategory: Record<string, Array<Record<string, string | number>>> = {},
    authorizedDepartmentCode?: string | null,
    customModules?: PortalModule[],
    customCategories?: Category[]
  ): Promise<Buffer> {
    const modPool = customModules && customModules.length > 0 ? customModules : modules;
    const catPool = customCategories && customCategories.length > 0 ? customCategories : categories;
    const mod = modPool.find((m) => m.code === moduleCode);
    const modCategories = catPool.filter((c) => c.module === moduleCode);
    if (!mod || modCategories.length === 0) {
      throw new Error(`Unknown workbook module: ${moduleCode}`);
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "MIT Mysore NIRF Portal";
    workbook.created = new Date();

    for (const cat of modCategories) {
      const sheetName = cat.name.slice(0, 31);
      const ws = workbook.addWorksheet(sheetName);

      ws.addRow([`NIRF ${mod.code} — ${mod.name} | Sheet: ${cat.name}`]);
      ws.addRow([
        `Scope: ${cat.scope} | View: ${cat.view} | Capacity: ${cat.capacity} rows${
          authorizedDepartmentCode ? ` | Authorized Department: ${authorizedDepartmentCode}` : ""
        }`,
      ]);
      ws.addRow(["Enter values starting at Row 5. Do not rename column headers in Row 4."]);

      ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF064E3B" } };
      ws.getRow(2).font = { italic: true, size: 10, color: { argb: "FF475569" } };
      ws.getRow(3).font = { italic: true, size: 9, color: { argb: "FF64748B" } };

      const headerRow = ws.getRow(4);
      for (const field of cat.fields) {
        const colIdx = columnLettersToIndex(field.key);
        const cell = headerRow.getCell(colIdx);
        cell.value = field.label;
        cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: field.computed ? "FF334155" : "FF065F46" },
        };
        cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
        ws.getColumn(colIdx).width = Math.min(42, Math.max(16, field.label.length + 4));
      }
      headerRow.height = 28;
      ws.views = [{ state: "frozen", ySplit: 4 }];

      const rows = scopedRecordsByCategory[cat.id] || [];
      let nextRowIndex = 5;
      for (const recValues of rows) {
        const dataRow = ws.getRow(nextRowIndex++);
        for (const field of cat.fields) {
          if (field.computed) continue;
          const val = recValues[field.key];
          if (val !== undefined && val !== "") {
            const outCell = dataRow.getCell(columnLettersToIndex(field.key));
            outCell.value =
              field.type === "date" ? toExcelDateCellValue(val, outCell) : toExcelCellValue(val);
          }
        }
      }

      const validationEndRow = Math.max(nextRowIndex + 25, Math.min(cat.capacity + 4, 100));
      for (const field of cat.fields) {
        if (field.options && field.options.length > 0 && !field.computed) {
          const colIdx = columnLettersToIndex(field.key);
          const formulaList = `"${field.options.join(",")}"`;
          for (let r = 5; r <= validationEndRow; r++) {
            ws.getCell(r, colIdx).dataValidation = {
              type: "list",
              allowBlank: true,
              formulae: [formulaList],
            };
          }
        }
      }
    }

    const exported = await workbook.xlsx.writeBuffer();
    return Buffer.from(exported);
  }

  /**
   * Parses any uploaded .xlsx workbook into a dynamic PortalModule and its Category schemas
   * so Admin-uploaded Excel files automatically generate dashboards, forms, and imports/exports.
   */
  static async parseUploadedExcelModule(
    buffer: Buffer | ArrayBuffer,
    options: {
      moduleCode: string;
      moduleName: string;
      description?: string;
      weight?: number;
      scope?: "verified-department-and-category-assignment" | "institutional";
      filename: string;
    }
  ): Promise<{
    module: PortalModule;
    categories: Category[];
    sheetSummaries: Array<{
      categoryId: string;
      name: string;
      headerRow: number;
      fieldCount: number;
      sampleRows: number;
    }>;
  }> {
    const buf = buffer instanceof ArrayBuffer ? Buffer.from(buffer) : buffer;
    const workbook = await loadValidatedWorkbook(
      buf,
      "Uploaded Excel file exceeds maximum 10 MiB limit."
    );

    if (workbook.worksheets.length === 0) {
      throw new ExcelClientValidationError("The uploaded Excel workbook contains no worksheets.");
    }

    const cleanCode = options.moduleCode
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "")
      .slice(0, 16);
    if (!cleanCode) {
      throw new ExcelClientValidationError("Enter a valid module code (letters/numbers).");
    }

    const scope = options.scope || "verified-department-and-category-assignment";
    const parsedCategories: Category[] = [];
    const sheetSummaries: Array<{
      categoryId: string;
      name: string;
      headerRow: number;
      fieldCount: number;
      sampleRows: number;
    }> = [];
    const usedIds = new Set<string>();

    for (const ws of workbook.worksheets) {
      const sheetName = ws.name.trim() || `Sheet ${parsedCategories.length + 1}`;
      const baseSlug =
        sheetName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || `sheet-${parsedCategories.length + 1}`;
      let catId = `${cleanCode.toLowerCase()}-${baseSlug}`;
      let suffix = 2;
      while (usedIds.has(catId)) {
        catId = `${cleanCode.toLowerCase()}-${baseSlug}-${suffix++}`;
      }
      usedIds.add(catId);

      const { headerRow: bestHeaderRow, columnLabels, maxCol } =
        detectWorksheetHeaderStructure(ws);
      const headerRowObj = ws.getRow(bestHeaderRow);
      const fields: Field[] = [];
      const sampleEnd = Math.min(ws.rowCount, bestHeaderRow + 5000);

      let mainTableDataRows = 0;
      for (let sr = bestHeaderRow + 1; sr <= sampleEnd; sr++) {
        const r = ws.getRow(sr);
        if (
          extractRawCellText(r.getCell(1)) ||
          extractRawCellText(r.getCell(2)) ||
          extractRawCellText(r.getCell(3))
        ) {
          mainTableDataRows++;
        }
      }

      for (let c = 1; c <= maxCol; c++) {
        const rawLabel = (columnLabels.get(c) || "").trim();
        let hasColumnValues = false;
        let numHits = 0;
        let dateHits = 0;
        let nonDateTextHits = 0;
        let totalSamples = 0;
        let hasFormula = false;
        let nonCrossSheetFormulaCount = 0;
        let rowLevelFormulaCount = 0;
        let nonFormulaValueCount = 0;
        let isPercentCol = false;

        for (let sr = bestHeaderRow + 1; sr <= sampleEnd; sr++) {
          const sCell = ws.getRow(sr).getCell(c);
          const sv = sCell.value;
          const isFormulaCell = Boolean(
            sv && typeof sv === "object" && ("formula" in sv || "sharedFormula" in sv)
          );
          if (isFormulaCell) {
            hasFormula = true;
            const expr = resolveCellFormulaExpr(ws, sv);
            if (expr && !isPureCrossSheetCellRef(expr)) {
              nonCrossSheetFormulaCount++;
            }
            if (expr && isRowTemplateFormulaExpr(expr, resolveSharedMasterRow(ws, sv, sr))) {
              rowLevelFormulaCount++;
            }
          }
          if (typeof sCell.numFmt === "string" && sCell.numFmt.includes("%")) {
            isPercentCol = true;
          }
          const stext = extractRawCellText(sCell);
          if (!stext) continue;
          if (!isFormulaCell) {
            nonFormulaValueCount++;
          }
          hasColumnValues = true;
          totalSamples++;
          if (sv instanceof Date) {
            dateHits++;
          } else if (typeof sv === "number" && Number.isFinite(sv)) {
            numHits++;
          } else if (
            !EMPTY_PLACEHOLDERS.has(stext.toLowerCase()) &&
            (DATE_STATUS_PLACEHOLDER_RE.test(stext) || !normalizeDateCell(sCell, false).ok)
          ) {
            nonDateTextHits++;
          }
        }

        if (!rawLabel && !hasColumnValues) {
          if (
            fields.length >= 3 &&
            c < maxCol &&
            isFloatingRightSidebarBlock(
              ws,
              c + 1,
              maxCol,
              bestHeaderRow,
              columnLabels,
              mainTableDataRows
            )
          ) {
            break;
          }
          continue;
        }
        const colKey = indexToColumnLetters(c);
        const label = (rawLabel || `Column ${colKey}`).slice(0, 140);
        if (/%|percentage/i.test(label)) {
          isPercentCol = true;
        }

        const isNonNumericLabel = NON_NUMERIC_HEADER_RE.test(label);
        const isDateLabel = /\b(date|dob|joining|relieving|verification date)\b/i.test(label);

        let type: "text" | "number" | "date" | "select" = "text";
        if (nonDateTextHits > 0 && isDateLabel) {
          // Keep mixed date + text/status columns (e.g. "Pending", "Relieved", typos) as text so every row matches Excel verbatim
          type = "text";
        } else if (dateHits > 0 || isDateLabel) {
          type = "date";
        } else if (
          !isNonNumericLabel &&
          ((totalSamples > 0 && numHits === totalSamples) ||
            (EXPLICIT_NUMERIC_HEADER_RE.test(label) && totalSamples === 0))
        ) {
          type = "number";
        }

        const isVerificationOrMetaDeptHeader =
          /\b(verified|verification|coordinator|remark|remarks|hod|contact|email|phone|reference|ref|document|source|discipline)\b/i.test(
            label
          );
        const isPrimaryDeptHeader =
          /^(department|dept)(\s*(\/|&|-|:)\s*.*|\s*(code|name|centre|center|\(.*\)))?$/i.test(
            label.trim()
          ) || /\b(owning|parent|academic|working|home|host|primary)\s+(department|dept)\b/i.test(label);
        const alreadyHasDeptField = fields.some((f) => f.department);
        const isDeptCol =
          scope === "verified-department-and-category-assignment" &&
          !alreadyHasDeptField &&
          isPrimaryDeptHeader &&
          !isVerificationOrMetaDeptHeader;

        const isEntityOrConsolidatedCol =
          ENTITY_OR_META_COLUMN_RE.test(label.trim()) ||
          /\b(id|consolidated)\b/i.test(label);
        const isSummaryColSheet = /dashboard|summary/i.test(sheetName);
        const isComputedCol =
          hasFormula &&
          !isEntityOrConsolidatedCol &&
          nonCrossSheetFormulaCount > 0 &&
          (isSummaryColSheet
            ? nonFormulaValueCount === 0
            : rowLevelFormulaCount > 0 && rowLevelFormulaCount >= nonFormulaValueCount);

        fields.push({
          key: colKey,
          label,
          type,
          options: [],
          computed: isComputedCol,
          department: isDeptCol,
          ...(isPercentCol ? { isPercent: true } : {}),
        });
      }

      if (fields.length === 0) {
        fields.push({
          key: "A",
          label: "Entry / Notes",
          type: "text",
          options: [],
          computed: false,
          department: false,
        });
      }

      // Ensure at least one input field stays writable
      if (fields.every((f) => f.computed)) {
        fields[0].computed = false;
      }

      let formulaCount = 0;
      const formulaSpecs: FormulaSpec[] = [];
      const seenRowComputedCol = new Set<string>();
      const sampleRows = Math.max(0, ws.rowCount - bestHeaderRow);
      const isSummarySheet = /dashboard|summary/i.test(sheetName);
      ws.eachRow((r, rowIdx) => {
        r.eachCell((cell, colIdx) => {
          const cv = cell.value;
          if (cv && typeof cv === "object" && ("formula" in cv || "sharedFormula" in cv)) {
            formulaCount++;
            let rawExpr =
              "formula" in cv && typeof cv.formula === "string"
                ? cv.formula.trim()
                : "";
            if (!rawExpr && "sharedFormula" in cv && typeof cv.sharedFormula === "string") {
              const masterVal = ws.getCell(cv.sharedFormula).value;
              if (masterVal && typeof masterVal === "object" && "formula" in masterVal && typeof masterVal.formula === "string") {
                rawExpr = masterVal.formula.trim();
              }
            }
            if (!rawExpr || formulaSpecs.length >= 100) return;

            const colKey = indexToColumnLetters(colIdx);
            const fieldMeta = fields.find((f) => f.key === colKey);
            const formulaMasterRow = resolveSharedMasterRow(ws, cv, rowIdx);
            const isDataRowComputed =
              !isSummarySheet &&
              rowIdx > bestHeaderRow &&
              Boolean(fieldMeta?.computed) &&
              isRowTemplateFormulaExpr(rawExpr, formulaMasterRow);

            // Capture at most 1 template formula per computed data column to prevent JSON bloat
            if (isDataRowComputed) {
              if (seenRowComputedCol.has(colKey)) return;
              seenRowComputedCol.add(colKey);
            } else if (!isSummarySheet && rowIdx > bestHeaderRow + 25 && rowIdx < ws.rowCount - 15) {
              return;
            }

            const leftLabel =
              colIdx > 1 ? extractRawCellText(r.getCell(colIdx - 1)) : "";
            const colA = colIdx > 1 ? extractRawCellText(r.getCell(1)) : "";
            const headerLabel = extractRawCellText(headerRowObj.getCell(colIdx));
            const label =
              (isDataRowComputed ? headerLabel : "") ||
              (leftLabel && !leftLabel.startsWith("=") ? leftLabel : "") ||
              (colA && !colA.startsWith("=") ? colA : "") ||
              headerLabel ||
              cell.address;
            const isPercentCell = Boolean(
              fieldMeta?.isPercent ||
                (typeof cell.numFmt === "string" && cell.numFmt.includes("%")) ||
                /%|percentage/i.test(label)
            );

            formulaSpecs.push({
              cell: cell.address,
              sheet: sheetName,
              expression: rawExpr.startsWith("=") ? rawExpr.slice(1) : rawExpr,
              label: label.slice(0, 120),
              fieldKey: isDataRowComputed ? colKey : undefined,
              rowIndex: isDataRowComputed
                ? ("sharedFormula" in cv && typeof cv.sharedFormula === "string"
                    ? Number(ws.getCell(cv.sharedFormula).row) || rowIdx
                    : rowIdx)
                : undefined,
              ...(isPercentCell ? { isPercent: true } : {}),
            });
          }
        });
      });

      const isGuidance = /read\s*me|instruction|guideline/i.test(sheetName);
      const isSummaryOnly =
        isSummarySheet && (fields.some((f) => f.computed) || formulaSpecs.length > 0);
      const view = isGuidance ? "guidance" : isSummaryOnly ? "mixed" : "records";
      const sheetScope = isGuidance ? "authenticated-guidance" : scope;
      const lastKey = fields[fields.length - 1]?.key || "A";

      parsedCategories.push({
        id: catId,
        module: cleanCode,
        name: sheetName,
        description: `${sheetName} (${fields.length} columns, row ${bestHeaderRow} headers${
          formulaCount > 0 ? `, ${formulaCount} formulas` : ""
        }).`,
        view,
        scope: sheetScope,
        dimension: `A1:${lastKey}${Math.max(ws.rowCount || 20, 50)}`,
        formulaCount,
        formulaSpecs,
        fields,
        capacity: Math.max(500, sampleRows + 200),
        headerRow: bestHeaderRow,
        sheetOrder: parsedCategories.length,
        isCustom: true,
      });

      sheetSummaries.push({
        categoryId: catId,
        name: sheetName,
        headerRow: bestHeaderRow,
        fieldCount: fields.length,
        sampleRows,
      });
    }

    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    const portalModule: PortalModule = {
      code: cleanCode,
      name: options.moduleName.trim() || cleanCode,
      description:
        options.description?.trim() ||
        `Uploaded Excel workbook (${options.filename}) with ${parsedCategories.length} worksheet(s).`,
      weight: Math.max(0, Math.min(100, Number(options.weight ?? 0) || 0)),
      filename: options.filename,
      sha256,
      count: parsedCategories.length,
      uploadedAt: new Date().toISOString(),
      isCustom: true,
    };

    return { module: portalModule, categories: parsedCategories, sheetSummaries };
  }
}
