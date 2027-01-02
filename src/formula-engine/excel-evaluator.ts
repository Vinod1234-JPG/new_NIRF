import type { Category, FormulaSpec } from "@/features/portal/model";
import { CalculationEngine } from "./calculation-engine";
import { officialInputForLabel, officialInputsOf, type OfficialInput } from "@/features/portal/official-scores";
import { arrayAsMedianIfs, correctTemplateFormulas } from "./template-corrections";

export type FormulaEvalStatus =
  | "CALCULATED"
  | "PENDING_INPUTS"
  | "QUARANTINED_DEFECT";

export interface EvaluatedFormulaResult {
  categoryId: string;
  sheet: string;
  cell: string;
  label: string;
  expression: string;
  value: string | number | null;
  formattedValue: string;
  status: FormulaEvalStatus;
  error?: string;
  /** Why the portal's formula differs from the template's, or what is missing. */
  note?: string;
}

export interface SheetNumericRollup {
  categoryId: string;
  sheet: string;
  recordCount: number;
  columnTotals: Array<{
    key: string;
    label: string;
    total: number;
    average: number;
  }>;
}

export interface ModuleEvaluationReport {
  moduleCode: string;
  formulaResults: EvaluatedFormulaResult[];
  sheetRollups: SheetNumericRollup[];
  calculatedCount: number;
  pendingCount: number;
  quarantinedCount: number;
}

type CellValue = string | number | boolean | null;

interface Token {
  type:
    | "number"
    | "string"
    | "ident"
    | "cell"
    | "range"
    | "op"
    | "lparen"
    | "rparen"
    | "comma"
    | "bang"
    | "percent";
  value: string;
}

const CELL_REF_RE = /^(?:'([^']+)'!|([A-Za-z0-9_.\s-]+)!)?\$?([A-Z]{1,3})\$?(\d+)$/;
const RANGE_REF_RE =
  /^(?:'([^']+)'!|([A-Za-z0-9_.\s-]+)!)?\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)$/;

function colToNumber(col: string): number {
  let num = 0;
  for (let i = 0; i < col.length; i++) {
    num = num * 26 + (col.charCodeAt(i) - 64);
  }
  return num;
}

function numberToCol(num: number): string {
  let n = num;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s || "A";
}

function toNumeric(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const trimmed = v.replace(/,/g, "").trim();
    if (!trimmed) return null;
    if (/^-?\d+(\.\d+)?%$/.test(trimmed)) {
      return Number(trimmed.slice(0, -1)) / 100;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Shows numbers with 2 decimals as before, but never turns a small non-zero value into 0:
 * 0 stays 0, 0.001 stays 0.001, 0.0005 stays 0.0005 (up to 4 significant digits below 0.01).
 */
export function formatDisplayNumber(val: number): string {
  if (Number.isInteger(val)) return val.toLocaleString();
  if (Math.abs(val) < 0.01) {
    return Number(val.toPrecision(4)).toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 20,
    });
  }
  return (Math.round(val * 100) / 100).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatFormulaDisplayValue(
  val: string | number | boolean | null,
  options?: { isPercent?: boolean; expression?: string; label?: string }
): string {
  if (val === null || val === undefined || val === "") return "Pending Inputs";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "Pending Inputs";
    const looksPercent = Boolean(
      options?.isPercent || (options?.label && /%|percentage/i.test(options.label))
    );
    if (looksPercent) {
      const exprHas100 = Boolean(
        options?.expression && /\*\s*100\b|\b100\s*\*/.test(options.expression)
      );
      const scaled = !exprHas100 && Math.abs(val) <= 1.5 ? val * 100 : val;
      return `${formatDisplayNumber(scaled)}%`;
    }
    return formatDisplayNumber(val);
  }
  return String(val);
}

function isExcelTruthy(val: CellValue): boolean {
  if (val === null || val === undefined || val === false || val === 0 || val === "") {
    return false;
  }
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    if (!s || s === "false" || s === "0") return false;
  }
  return true;
}

/**
 * Tokenizes an Excel formula expression cleanly without using eval() or new Function().
 */
function tokenizeFormula(expr: string): Token[] {
  const src = arrayAsMedianIfs(expr.trim().replace(/^=/, ""));
  const tokens: Token[] = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen", value: "(" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", value: ")" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", value: "," });
      i++;
      continue;
    }
    if (ch === "%") {
      tokens.push({ type: "percent", value: "%" });
      i++;
      continue;
    }
    if (ch === '"') {
      let str = "";
      i++;
      while (i < src.length) {
        if (src[i] === '"' && src[i + 1] === '"') {
          str += '"';
          i += 2;
        } else if (src[i] === '"') {
          i++;
          break;
        } else {
          str += src[i++];
        }
      }
      tokens.push({ type: "string", value: str });
      continue;
    }

    // Multi-char operators: >=, <=, <> , !=
    const twoChar = src.slice(i, i + 2);
    if (twoChar === ">=" || twoChar === "<=" || twoChar === "<>" || twoChar === "!=") {
      tokens.push({ type: "op", value: twoChar });
      i += 2;
      continue;
    }
    if ("+-*/^=><&".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }

    // Quoted sheet prefix `'Sheet Name'!A1[:B2]`
    if (ch === "'") {
      let ref = "'";
      i++;
      while (i < src.length && src[i] !== "'") {
        ref += src[i++];
      }
      if (src[i] === "'") ref += src[i++];
      while (i < src.length && /[A-Za-z0-9$!:_-]/.test(src[i])) {
        ref += src[i++];
      }
      tokens.push({
        type: ref.includes(":") ? "range" : "cell",
        value: ref,
      });
      continue;
    }

    // Numbers (including decimals)
    if (/\d/.test(ch) || (ch === "." && /\d/.test(src[i + 1] || ""))) {
      let numStr = "";
      while (i < src.length && /[\d.]/.test(src[i])) {
        numStr += src[i++];
      }
      tokens.push({ type: "number", value: numStr });
      continue;
    }

    // Identifiers, sheet!cell refs, cell refs, or ranges
    if (/[A-Za-z$_]/.test(ch)) {
      let word = "";
      while (i < src.length && /[A-Za-z0-9_.$!:]/.test(src[i])) {
        word += src[i++];
      }
      // Handle `Sheet Name!A1` without quotes if there was no space, or standard cell/range
      if (RANGE_REF_RE.test(word)) {
        tokens.push({ type: "range", value: word });
      } else if (CELL_REF_RE.test(word)) {
        tokens.push({ type: "cell", value: word });
      } else {
        tokens.push({ type: "ident", value: word });
      }
      continue;
    }

    // Unknown char safeguard
    i++;
  }

  return tokens;
}

function matchesCriteria(value: CellValue, criteria: CellValue): boolean {
  if (criteria === null || criteria === undefined) return value === null || value === "";
  const critStr = String(criteria).trim();
  const valNum = toNumeric(value);

  const opMatch = critStr.match(/^(>=|<=|<>|!=|>|<|=)(.*)$/);
  if (opMatch) {
    const op = opMatch[1];
    const rhsRaw = opMatch[2].trim();
    const rhsNum = toNumeric(rhsRaw);
    if (valNum !== null && rhsNum !== null) {
      if (op === ">=") return valNum >= rhsNum;
      if (op === "<=") return valNum <= rhsNum;
      if (op === ">") return valNum > rhsNum;
      if (op === "<") return valNum < rhsNum;
      if (op === "=") return valNum === rhsNum;
      if (op === "<>" || op === "!=") return valNum !== rhsNum;
    }
    const lhsStr = String(value ?? "").trim().toLowerCase();
    const rhsStr = rhsRaw.toLowerCase();
    if (op === "=") return lhsStr === rhsStr;
    if (op === "<>" || op === "!=") return lhsStr !== rhsStr;
    return false;
  }

  const critNum = toNumeric(critStr);
  if (valNum !== null && critNum !== null) return valNum === critNum;
  return String(value ?? "").trim().toLowerCase() === critStr.toLowerCase();
}

export class SafeExcelEvaluator {
  /**
   * Safely evaluates an Excel formula expression against custom cell/range resolvers without eval().
   */
  static evaluateFormulaWithContext(
    expression: string,
    ctx: {
      getCell: (sheet: string | null, col: string, row: number) => CellValue;
      getRange: (sheet: string | null, c1: string, r1: number, c2: string, r2: number) => CellValue[];
    }
  ): CellValue {
    const tokens = tokenizeFormula(expression);
    return evaluateTokens(tokens, ctx);
  }

  /**
   * Evaluates a row-level computed column formula using current record row values.
   * For example, formula `G5/F5*100` captured at template row 5 resolves `G` and `F` from `rowValues`.
   */
  static evaluateRowFormula(
    expression: string,
    rowValues: Record<string, string | number>,
    templateRowIndex?: number
  ): CellValue {
    const tokens = tokenizeFormula(expression);
    const rewrittenTokens = tokens.map((tok) => {
      if (tok.type !== "cell") return tok;
      const m = tok.value.match(CELL_REF_RE);
      if (!m || m[1] || m[2]) return tok;
      const rowNum = Number(m[4]);
      if (templateRowIndex && rowNum !== templateRowIndex) return tok;
      const val = rowValues[m[3]];
      if (val === undefined || val === "") {
        return { type: "number" as const, value: "0" };
      }
      return typeof val === "number"
        ? { type: "number" as const, value: String(val) }
        : { type: "string" as const, value: String(val) };
    });

    const ctx: EvalContext = {
      getCell: (sheet, col, row) => {
        if (!sheet && (!templateRowIndex || row === templateRowIndex)) {
          const val = rowValues[col];
          return val !== undefined ? val : null;
        }
        return null;
      },
      getRange: (sheet, c1, r1, c2, r2) => {
        if (!sheet && r1 <= (templateRowIndex || r1) && r2 >= (templateRowIndex || r2)) {
          const startCol = colToNumber(c1);
          const endCol = colToNumber(c2);
          const out: CellValue[] = [];
          for (let c = Math.min(startCol, endCol); c <= Math.max(startCol, endCol); c++) {
            const v = rowValues[numberToCol(c)];
            if (v !== undefined) out.push(v);
          }
          return out;
        }
        return [];
      },
    };

    try {
      return evaluateTokens(rewrittenTokens, ctx);
    } catch {
      return null;
    }
  }

  /**
   * The value of a calculated column in one saved row. A saved value comes first, except in a column
   * whose formula was corrected: there it counts only while the new formula has nothing to work with.
   */
  static rowColumnValue(spec: FormulaSpec | undefined, rowValues: Record<string, string | number>, key: string): CellValue {
    const saved = rowValues[key];
    const hasSaved = saved !== undefined && saved !== null && saved !== "";
    if (!spec || (hasSaved && !spec.correction)) return hasSaved ? saved : null;
    const value = SafeExcelEvaluator.evaluateRowFormula(spec.expression, rowValues, spec.rowIndex);
    return hasSaved && !toNumeric(value) ? saved : value;
  }

  /**
   * Evaluates all stored workbook formulas and computes live column rollups
   * from scoped database records without using eval().
   */
  /** What stands in each official box (see official-scores.ts), as the results use it. */
  static officialValues(
    uploadedCategories: Category[],
    recordsByCategoryId: Record<string, Array<Record<string, string | number>>>
  ): Array<{ input: OfficialInput; value: number | null }> {
    const moduleCategories = correctTemplateFormulas(uploadedCategories);
    return moduleCategories.flatMap((cat) => {
      const inputs = officialInputsOf(cat);
      if (inputs.length === 0) return [];
      const { byRow } = layOutRecords(cat, recordsByCategoryId[cat.id] || [], moduleCategories);
      return inputs.map((input) => ({
        input,
        value:
          (byRow.get(input.row) || [])
            .map((r) => r[input.column])
            .filter((v) => v !== undefined && v !== "")
            .map((v) => toNumeric(v))[0] ?? null,
      }));
    });
  }

  static evaluateModule(
    moduleCode: string,
    uploadedCategories: Category[],
    recordsByCategoryId: Record<string, Array<Record<string, string | number>>>
  ): ModuleEvaluationReport {
    const moduleCategories = correctTemplateFormulas(uploadedCategories);
    const catBySheet = new Map<string, Category>();
    for (const cat of moduleCategories) {
      const lower = cat.name.trim().toLowerCase();
      catBySheet.set(lower, cat);
      catBySheet.set(lower.slice(0, 31), cat);
    }

    // Index formulas by sheet!cell (full & 31-char sheet names) and index row-computed column formulas
    const formulaMap = new Map<string, FormulaSpec>();
    const rowComputedByCat = new Map<string, Map<string, FormulaSpec>>();
    for (const cat of moduleCategories) {
      const sheetLower = cat.name.trim().toLowerCase();
      const rowMap = new Map<string, FormulaSpec>();
      for (const spec of cat.formulaSpecs || []) {
        if (spec.fieldKey) {
          rowMap.set(spec.fieldKey, spec);
        }
        if (spec.cell) {
          const cleanCell = spec.cell.replace(/\$/g, "").toUpperCase();
          formulaMap.set(`${sheetLower}!${cleanCell}`, spec);
          if (sheetLower.length > 31) {
            formulaMap.set(`${sheetLower.slice(0, 31)}!${cleanCell}`, spec);
          }
        }
      }
      if (rowMap.size > 0) {
        rowComputedByCat.set(cat.id, rowMap);
      }
    }

    /** A total or summary formula with its own cell, as opposed to a column calculated on every row. */
    const fixedFormulaAt = (sheet: string, col: string, row: number): boolean => {
      const spec = formulaMap.get(`${sheet.trim().toLowerCase()}!${col}${row}`);
      return Boolean(spec && !spec.fieldKey);
    };
    const layouts = new Map<string, SheetLayout>();
    for (const cat of moduleCategories) {
      layouts.set(cat.id, layOutRecords(cat, recordsByCategoryId[cat.id] || [], moduleCategories));
    }

    const cache = new Map<string, { value: CellValue; status: FormulaEvalStatus; error?: string }>();

    const readCellOrComputedFromRow = (
      cat: Category,
      rowObj: Record<string, string | number> | undefined,
      col: string
    ): CellValue => {
      if (!rowObj) return null;
      const direct = rowObj[col];
      const compSpec = rowComputedByCat.get(cat.id)?.get(col);
      if (compSpec) return SafeExcelEvaluator.rowColumnValue(compSpec, rowObj, col);
      return direct !== undefined ? direct : null;
    };

    /** One cell of a sheet. Departments that share an Excel row are added up when the column is a count or amount. */
    const getRecordCell = (sheetName: string, col: string, rowNum: number): CellValue => {
      const cat = catBySheet.get(sheetName.trim().toLowerCase());
      const entries = (cat && layouts.get(cat.id)?.byRow.get(rowNum)) || [];
      if (!cat || entries.length === 0) return null;
      const values = entries
        .map((r) => ({ row: r, value: readCellOrComputedFromRow(cat, r, col) }))
        .filter((v) => v.value !== null && v.value !== "");
      if (values.length <= 1) return values[0]?.value ?? null;
      const label = cat.fields.find((f) => f.key === col)?.label || "";
      const firstKey = cat.fields[0]?.key;
      const canAdd =
        cat.view === "records" &&
        !rowComputedByCat.get(cat.id)?.has(col) &&
        !NOT_ADDABLE_LABEL.test(label) &&
        values.every((v) => toNumeric(v.value) !== null && !isOfficialScoreRow(v.row[firstKey]));
      return canAdd ? values.reduce((sum, v) => sum + (toNumeric(v.value) ?? 0), 0) : values[0].value;
    };

    const resolveFormulaCell = (
      defaultSheet: string,
      cellAddr: string,
      visiting: Set<string>
    ): { value: CellValue; status: FormulaEvalStatus; error?: string } => {
      const cleanAddr = cellAddr.replace(/\$/g, "").toUpperCase();
      const fullKey = `${defaultSheet.trim().toLowerCase()}!${cleanAddr}`;
      if (cache.has(fullKey)) return cache.get(fullKey)!;

      if (visiting.has(fullKey)) {
        return {
          value: null,
          status: "QUARANTINED_DEFECT",
          error: `Circular formula dependency detected at ${defaultSheet}!${cleanAddr}.`,
        };
      }

      const spec = formulaMap.get(fullKey);
      if (!spec) {
        const m = cleanAddr.match(/^([A-Z]{1,3})(\d+)$/);
        if (!m) return { value: null, status: "PENDING_INPUTS" };
        const rawVal = getRecordCell(defaultSheet, m[1], Number(m[2]));
        return {
          value: rawVal,
          status: rawVal !== null && rawVal !== "" ? "CALCULATED" : "PENDING_INPUTS",
        };
      }

      // One saved row at this place: its own value, also when it was typed before the column was corrected.
      if (spec.fieldKey && spec.correction) {
        const cat = catBySheet.get(defaultSheet.trim().toLowerCase());
        const rows = (cat && layouts.get(cat.id)?.byRow.get(Number(cleanAddr.replace(/\D/g, "")))) || [];
        if (rows.length === 1) {
          const value = SafeExcelEvaluator.rowColumnValue(spec, rows[0], spec.fieldKey);
          return { value, status: value !== null && value !== "" ? "CALCULATED" : "PENDING_INPUTS" };
        }
      }

      const nextVisiting = new Set(visiting);
      nextVisiting.add(fullKey);

      const ctx: EvalContext = {
        getCell: (sheet, col, row) => {
          const targetSheet = sheet || spec.sheet;
          const res = resolveFormulaCell(targetSheet, `${col}${row}`, nextVisiting);
          if (res.status === "QUARANTINED_DEFECT") {
            throw new CircularDefectError(res.error || "Circular reference detected.");
          }
          return res.value;
        },
        getRange: (sheet, c1, r1, c2, r2) => {
          const targetSheet = sheet || spec.sheet;
          const cat = catBySheet.get(targetSheet.trim().toLowerCase());
          if (!cat) return [];
          const byRow = layouts.get(cat.id)?.byRow || new Map<number, SheetRow[]>();
          const colA = Math.min(colToNumber(c1), colToNumber(c2));
          const colB = Math.max(colToNumber(c1), colToNumber(c2));
          const rowA = Math.min(r1, r2);
          let rowB = Math.max(r1, r2);
          const read = layouts.get(cat.id)?.read;
          if (read?.wholeTable && cat.name !== spec.sheet && rowA === read.first && rowB === read.last) {
            for (const r of byRow.keys()) rowB = Math.max(rowB, r);
          }
          rowB = Math.min(rowB, rowA + MAX_RANGE_ROWS);
          const targetSheetLower = targetSheet.trim().toLowerCase();

          // Every cell gets a place, blanks included, so the ranges of SUMIFS/COUNTIFS stay side by
          // side. Rows of different departments that share an Excel row all count.
          const out: CellValue[] = [];
          for (let r = rowA; r <= rowB; r++) {
            const entries = byRow.get(r) || [];
            for (let i = 0; i < Math.max(1, entries.length); i++) {
              for (let c = colA; c <= colB; c++) {
                const colLetter = numberToCol(c);
                const isFixed = fixedFormulaAt(targetSheet, colLetter, r);
                const isEmptySheetFormula =
                  byRow.size === 0 && formulaMap.has(`${targetSheetLower}!${colLetter}${r}`);
                if (isFixed || isEmptySheetFormula) {
                  out.push(i === 0 ? resolveFormulaCell(targetSheet, `${colLetter}${r}`, nextVisiting).value : null);
                } else {
                  out.push(entries[i] ? readCellOrComputedFromRow(cat, entries[i], colLetter) : null);
                }
              }
            }
          }
          return out;
        },
      };

      try {
        const tokens = tokenizeFormula(spec.expression);
        const val = evaluateTokens(tokens, ctx);
        const entry = {
          value: val,
          status:
            val !== null && val !== ""
              ? ("CALCULATED" as const)
              : ("PENDING_INPUTS" as const),
        };
        cache.set(fullKey, entry);
        return entry;
      } catch (err) {
        if (err instanceof CircularDefectError) {
          const entry = {
            value: null,
            status: "QUARANTINED_DEFECT" as const,
            error: err.message,
          };
          cache.set(fullKey, entry);
          return entry;
        }
        const entry = {
          value: null,
          status: "PENDING_INPUTS" as const,
          error: err instanceof Error ? err.message : "Pending inputs",
        };
        cache.set(fullKey, entry);
        return entry;
      }
    };

    const formulaResults: EvaluatedFormulaResult[] = [];
    for (const cat of moduleCategories) {
      for (const spec of cat.formulaSpecs || []) {
        // Row-template column formulas are evaluated per row directly; show aggregate average or dominant categorical summary
        if (spec.fieldKey) {
          const rows = recordsByCategoryId[cat.id] || [];
          const rawVals = rows.map((r) =>
            spec.correction
              ? SafeExcelEvaluator.rowColumnValue(spec, r, spec.fieldKey!)
              : SafeExcelEvaluator.evaluateRowFormula(spec.expression, r, spec.rowIndex)
          );
          const computedNums = rawVals
            .map((v) => toNumeric(v))
            .filter((n): n is number => n !== null);
          const nonEmptyStrings = rawVals
            .filter((v): v is string | boolean => v !== null && v !== "" && toNumeric(v) === null)
            .map((v) => (typeof v === "boolean" ? (v ? "Yes" : "No") : String(v).trim()))
            .filter(Boolean);

          if (rows.length > 0 && computedNums.length > 0) {
            const avg =
              Math.round((computedNums.reduce((s, n) => s + n, 0) / computedNums.length) * 100) /
              100;
            formulaResults.push({
              categoryId: cat.id,
              sheet: cat.name,
              cell: `${spec.fieldKey} (rows)`,
              label: spec.label || `Column ${spec.fieldKey} average`,
              expression: spec.expression,
              value: avg,
              formattedValue: `${formatFormulaDisplayValue(avg, {
                isPercent: spec.isPercent,
                expression: spec.expression,
                label: spec.label,
              })} (avg of ${computedNums.length})`,
              status: "CALCULATED",
            });
          } else if (rows.length > 0 && nonEmptyStrings.length > 0) {
            const counts = new Map<string, number>();
            for (const s of nonEmptyStrings) {
              counts.set(s, (counts.get(s) || 0) + 1);
            }
            const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
            formulaResults.push({
              categoryId: cat.id,
              sheet: cat.name,
              cell: `${spec.fieldKey} (rows)`,
              label: spec.label || `Column ${spec.fieldKey}`,
              expression: spec.expression,
              value: top[0],
              formattedValue: `${nonEmptyStrings.length} row(s) (${counts.size} group${
                counts.size === 1 ? "" : "s"
              }; top: ${top[0]} · ${top[1]})`,
              status: "CALCULATED",
            });
          } else {
            formulaResults.push({
              categoryId: cat.id,
              sheet: cat.name,
              cell: `${spec.fieldKey} (rows)`,
              label: spec.label || `Column ${spec.fieldKey} average`,
              expression: spec.expression,
              value: null,
              formattedValue: "Pending Inputs",
              status: "PENDING_INPUTS",
            });
          }
          continue;
        }

        const evalRes = { ...resolveFormulaCell(cat.name, spec.cell, new Set()) };
        // A median of 0 means that no row was counted. Show that instead of a salary of 0.
        const nothingCounted = evalRes.value === 0 && /MEDIANIFS\s*\(/i.test(arrayAsMedianIfs(spec.expression));
        if (nothingCounted) {
          evalRes.value = null;
          evalRes.status = "PENDING_INPUTS";
        }
        formulaResults.push({
          categoryId: cat.id,
          sheet: cat.name,
          cell: spec.cell,
          label: spec.label || spec.cell,
          expression: spec.expression,
          value: typeof evalRes.value === "boolean" ? (evalRes.value ? "Yes" : "No") : evalRes.value,
          formattedValue:
            evalRes.status === "QUARANTINED_DEFECT"
              ? "Quarantined (Circular Ref)"
              : formatFormulaDisplayValue(evalRes.value, {
                  isPercent: spec.isPercent,
                  expression: spec.expression,
                  label: spec.label,
                }),
          status: evalRes.status,
          error: evalRes.error,
          ...(spec.correction ? { note: spec.correction.reason } : {}),
          ...(nothingCounted
            ? { note: "No row is counted yet: the amount is blank or not a number, or the row is not marked Yes." }
            : {}),
        });
      }
    }

    const sheetRollups: SheetNumericRollup[] = [];
    for (const cat of moduleCategories) {
      if (cat.view === "guidance") continue;
      const rows = recordsByCategoryId[cat.id] || [];
      const numericFields = cat.fields.filter(
        (f) =>
          f.type === "number" ||
          /\b(total|count|amount|salary|ctc|students|faculty|expenditure|score|marks|intake)\b/i.test(
            f.label
          )
      );
      const columnTotals = numericFields
        .map((f) => {
          let sum = 0;
          let count = 0;
          for (const r of rows) {
            if (isOfficialScoreRow(r[cat.fields[0]?.key])) continue;
            const val = f.computed
              ? (() => {
                  const spec = (cat.formulaSpecs || []).find((sp) => sp.fieldKey === f.key);
                  return spec
                    ? SafeExcelEvaluator.evaluateRowFormula(spec.expression, r, spec.rowIndex)
                    : r[f.key];
                })()
              : r[f.key];
            const n = toNumeric(val);
            if (n !== null) {
              sum += n;
              count++;
            }
          }
          return {
            key: f.key,
            label: f.label,
            total: Math.round(sum * 100) / 100,
            average: count > 0 ? Math.round((sum / count) * 100) / 100 : 0,
            hasHits: count > 0,
          };
        })
        .filter((c) => c.hasHits)
        .map(({ key, label, total, average }) => ({ key, label, total, average }));

      if (rows.length > 0 || columnTotals.length > 0) {
        sheetRollups.push({
          categoryId: cat.id,
          sheet: cat.name,
          recordCount: rows.length,
          columnTotals,
        });
      }
    }

    return {
      moduleCode,
      formulaResults,
      sheetRollups,
      calculatedCount: formulaResults.filter((r) => r.status === "CALCULATED").length,
      pendingCount: formulaResults.filter((r) => r.status === "PENDING_INPUTS").length,
      quarantinedCount: formulaResults.filter((r) => r.status === "QUARANTINED_DEFECT").length,
    };
  }
}

class CircularDefectError extends Error {}

type SheetRow = Record<string, string | number>;
interface SheetLayout {
  /** Excel row number -> the saved rows that sit there (one per department). */
  byRow: Map<number, SheetRow[]>;
  read: TableRead;
}

const MAX_RANGE_ROWS = 50_000;
/** Percentages, averages, scores and years of several departments must not be added together. */
const NOT_ADDABLE_LABEL = /%|percent|average|\bavg\b|mean|median|score|ratio|\brate\b|\byear\b|per student|rank/i;

/** The two official NIRF values typed under the FRU table: f(BC) and f(BO). */
export function isOfficialScoreRow(label: unknown): boolean {
  return /^f\((?:bc|bo)\)/i.test(String(label ?? "").trim());
}

interface TableRead {
  /** First and last row the formulas read from the sheet; 0 when none reads a range. */
  first: number;
  last: number;
  /**
   * The formulas mean "the whole table" but stop before its last printed row (SS PhD Data has rows
   * up to 250 and is read only up to 13). Saved rows below the end are then counted too.
   */
  wholeTable: boolean;
}

/** How the module's formulas read the rows of one sheet. */
function tableReadByFormulas(cat: Category, moduleCategories: Category[]): TableRead {
  const nameKey = (name: string) => name.trim().toLowerCase().slice(0, 31);
  const key = nameKey(cat.name);
  let last = 0;
  let furthestCell = 0;
  const fromOtherSheets = new Set<string>();
  for (const other of moduleCategories) {
    for (const spec of other.formulaSpecs || []) {
      for (const tok of tokenizeFormula(spec.expression)) {
        const m = tok.type === "range" ? tok.value.match(RANGE_REF_RE) : null;
        const single = tok.type === "cell" ? tok.value.match(CELL_REF_RE) : null;
        if (!m && !single) continue;
        const ref = (m || single)!;
        if (nameKey(ref[1] || ref[2] || other.name) !== key) continue;
        if (!m || m[4] === m[6]) {
          if (!spec.fieldKey) furthestCell = Math.max(furthestCell, Number(ref[4]));
          continue;
        }
        const from = Math.min(Number(m[4]), Number(m[6]));
        const to = Math.max(Number(m[4]), Number(m[6]));
        last = Math.max(last, to);
        if (nameKey(other.name) !== key) fromOtherSheets.add(`${from}:${to}`);
        else if (!spec.fieldKey) furthestCell = Math.max(furthestCell, to);
      }
    }
  }
  const [from, to] = fromOtherSheets.size === 1 ? [...fromOtherSheets][0].split(":").map(Number) : [0, 0];
  // Several different ranges are sections of the sheet, and a total below the range ends the table:
  // such ranges are used exactly as written.
  const wholeTable =
    from > 0 &&
    from === (cat.headerRow ?? 4) + 1 &&
    to === last &&
    furthestCell <= to &&
    cat.view === "records" &&
    !(cat.formulaSpecs || []).some((s) => !s.fieldKey && Number(s.cell.replace(/\D/g, "")) > to);
  return { first: from, last, wholeTable };
}

/**
 * Places the saved rows on the sheet the way each department's own workbook has them. Imported rows
 * keep their Excel row. Rows typed in the portal take that department's free rows; when the area the
 * formulas read is full they share its last row, so they are still counted.
 */
function layOutRecords(cat: Category, rows: SheetRow[], moduleCategories: Category[]): SheetLayout {
  const byRow = new Map<number, SheetRow[]>();
  if (rows.length === 0) return { byRow, read: { first: 0, last: 0, wholeTable: false } };
  const place = (rowNumber: number, row: SheetRow) => {
    const list = byRow.get(rowNumber);
    if (list) list.push(row);
    else byRow.set(rowNumber, [row]);
  };

  const firstRow = (cat.headerRow ?? 4) + 1;
  const read = tableReadByFormulas(cat, moduleCategories);
  const lastRow = read.wholeTable ? 0 : read.last;
  const formulaRows = new Set(
    (cat.formulaSpecs || [])
      .filter((s) => !s.fieldKey && cat.fields.some((f) => s.cell.replace(/[^A-Z]/gi, "").toUpperCase() === f.key))
      .map((s) => Number(s.cell.replace(/\D/g, "")))
  );

  const official = officialInputsOf(cat);
  const firstKey = cat.fields[0]?.key;
  const departments = new Map<string, SheetRow[]>();
  for (const row of rows) {
    const id = String(row.__department ?? "");
    const list = departments.get(id);
    if (list) list.push(row);
    else departments.set(id, [row]);
  }
  for (const list of departments.values()) {
    const taken = new Set<number>();
    const typedByHand: SheetRow[] = [];
    for (const row of list) {
      const source = Number(row.__sourceRow);
      if (Number.isFinite(source) && source > 0 && !taken.has(source)) {
        taken.add(source);
        place(source, row);
      } else {
        typedByHand.push(row);
      }
    }
    let next = firstRow;
    for (const row of typedByHand) {
      // An official score typed or imported without its Excel row belongs to its own box. When the
      // box is filled already this is an older copy: on another row it would count as another score.
      const box = officialInputForLabel(official, row[firstKey]);
      if (box) {
        if (!taken.has(box.row)) {
          taken.add(box.row);
          place(box.row, row);
        }
        continue;
      }
      while (taken.has(next) || formulaRows.has(next)) next++;
      if (lastRow >= firstRow && next > lastRow) {
        place(lastRow, row);
        continue;
      }
      taken.add(next);
      place(next, row);
    }
  }
  return { byRow, read };
}

/** Which of one department's rows stands on an Excel row of the sheet, or -1. */
export function rowOnSheet(cat: Category, rows: SheetRow[], moduleCategories: Category[], row: number): number {
  const found = layOutRecords(cat, rows, moduleCategories).byRow.get(row)?.[0];
  return found ? rows.indexOf(found) : -1;
}

interface EvalContext {
  getCell: (sheet: string | null, col: string, row: number) => CellValue;
  getRange: (sheet: string | null, c1: string, r1: number, c2: string, r2: number) => CellValue[];
}

function evaluateTokens(tokens: Token[], ctx: EvalContext): CellValue {
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const evalRangeArg = (): CellValue[] => {
    const t = peek();
    if (t && t.type === "range") {
      consume();
      const m = t.value.match(RANGE_REF_RE);
      if (!m) return [];
      const sheet = (m[1] || m[2] || "").trim() || null;
      return ctx.getRange(sheet, m[3], Number(m[4]), m[5], Number(m[6]));
    }
    const val = parseExpr();
    return val !== null && val !== "" ? [val] : [];
  };

  const callFunction = (name: string): CellValue => {
    const fn = name.toUpperCase();
    // Consume '('
    consume();
    const parseArgsList = (): CellValue[] => {
      const args: CellValue[] = [];
      if (peek()?.type === "rparen") {
        consume();
        return args;
      }
      while (pos < tokens.length) {
        args.push(parseExpr());
        if (peek()?.type === "comma") {
          consume();
        } else {
          break;
        }
      }
      if (peek()?.type === "rparen") consume();
      return args;
    };

    const parseRangeArgs = (): CellValue[][] => {
      const lists: CellValue[][] = [];
      if (peek()?.type === "rparen") {
        consume();
        return lists;
      }
      while (pos < tokens.length) {
        lists.push(evalRangeArg());
        if (peek()?.type === "comma") {
          consume();
        } else {
          break;
        }
      }
      if (peek()?.type === "rparen") consume();
      return lists;
    };

    if (fn === "SUM" || fn === "AVERAGE" || fn === "AVG" || fn === "MIN" || fn === "MAX" || fn === "MEDIAN" || fn === "COUNT" || fn === "COUNTA") {
      const lists = parseRangeArgs();
      const flat = lists.flat();
      const nums = flat.map((v) => toNumeric(v)).filter((n): n is number => n !== null);
      if (fn === "COUNT") return nums.length;
      if (fn === "COUNTA") return flat.filter((v) => v !== null && v !== "").length;
      if (nums.length === 0) return null;
      if (fn === "SUM") return nums.reduce((a, b) => a + b, 0);
      if (fn === "AVERAGE" || fn === "AVG") return nums.reduce((a, b) => a + b, 0) / nums.length;
      if (fn === "MIN") return Math.min(...nums);
      if (fn === "MAX") return Math.max(...nums);
      if (fn === "MEDIAN") {
        const sorted = [...nums].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      }
    }

    if (fn === "COUNTIF") {
      const range = evalRangeArg();
      if (peek()?.type === "comma") consume();
      const criteria = parseExpr();
      if (peek()?.type === "rparen") consume();
      return range.filter((v) => matchesCriteria(v, criteria)).length;
    }

    if (fn === "SUMIF" || fn === "AVERAGEIF") {
      const range = evalRangeArg();
      if (peek()?.type === "comma") consume();
      const criteria = parseExpr();
      let sumRange = range;
      if (peek()?.type === "comma") {
        consume();
        sumRange = evalRangeArg();
      }
      if (peek()?.type === "rparen") consume();
      let sum = 0;
      let added = 0;
      for (let i = 0; i < range.length; i++) {
        if (matchesCriteria(range[i], criteria)) {
          const n = toNumeric(sumRange[i]);
          if (n !== null) {
            sum += n;
            added++;
          }
        }
      }
      if (added === 0) return null;
      return fn === "SUMIF" ? sum : sum / added;
    }

    if (fn === "SUMIFS" || fn === "MEDIANIFS") {
      const targetRange = evalRangeArg();
      const pairs: Array<{ critRange: CellValue[]; criteria: CellValue }> = [];
      while (peek()?.type === "comma") {
        consume();
        const critRange = evalRangeArg();
        if (peek()?.type === "comma") consume();
        const criteria = parseExpr();
        pairs.push({ critRange, criteria });
      }
      if (peek()?.type === "rparen") consume();

      const nums: number[] = [];
      const flags: boolean[] = [];
      for (let i = 0; i < targetRange.length; i++) {
        const n = toNumeric(targetRange[i]);
        if (n === null) continue;
        const ok = pairs.every((p) => matchesCriteria(p.critRange[i] ?? null, p.criteria));
        nums.push(n);
        flags.push(ok);
      }
      const matched = nums.filter((_, idx) => flags[idx]);
      if (matched.length === 0) return null;
      if (fn === "MEDIANIFS") {
        return CalculationEngine.calculateMedianIfs(nums, flags);
      }
      return matched.reduce((a, b) => a + b, 0);
    }

    if (fn === "COUNTIFS") {
      const pairs: Array<{ critRange: CellValue[]; criteria: CellValue }> = [];
      while (pos < tokens.length && peek()?.type !== "rparen") {
        const critRange = evalRangeArg();
        if (peek()?.type === "comma") consume();
        const criteria = parseExpr();
        pairs.push({ critRange, criteria });
        if (peek()?.type === "comma") consume();
      }
      if (peek()?.type === "rparen") consume();
      if (pairs.length === 0) return 0;
      const len = Math.max(...pairs.map((p) => p.critRange.length));
      let hits = 0;
      for (let i = 0; i < len; i++) {
        if (pairs.every((p) => matchesCriteria(p.critRange[i] ?? null, p.criteria))) {
          hits++;
        }
      }
      return hits;
    }

    if (fn === "IF") {
      const args = parseArgsList();
      return isExcelTruthy(args[0] ?? null) ? (args[1] ?? null) : (args[2] ?? null);
    }

    if (fn === "IFERROR") {
      try {
        const val = parseExpr();
        if (peek()?.type === "comma") consume();
        const fallback = parseExpr();
        if (peek()?.type === "rparen") consume();
        return val === null ? fallback : val;
      } catch {
        while (pos < tokens.length && peek()?.type !== "rparen") consume();
        if (peek()?.type === "rparen") consume();
        return null;
      }
    }

    const args = parseArgsList();
    if (fn === "ROUND" || fn === "ROUNDUP" || fn === "ROUNDDOWN") {
      const n = toNumeric(args[0]);
      const d = Math.max(0, Math.min(8, Number(args[1] ?? 0)));
      if (n === null) return null;
      const factor = 10 ** d;
      if (fn === "ROUNDUP") return Math.ceil(n * factor) / factor;
      if (fn === "ROUNDDOWN") return Math.floor(n * factor) / factor;
      return Math.round(n * factor) / factor;
    }
    if (fn === "ABS") {
      const n = toNumeric(args[0]);
      return n === null ? null : Math.abs(n);
    }
    if (fn === "SQRT") {
      const n = toNumeric(args[0]);
      return n === null || n < 0 ? null : Math.sqrt(n);
    }
    if (fn === "AND") return args.every((a) => isExcelTruthy(a));
    if (fn === "OR") return args.some((a) => isExcelTruthy(a));
    if (fn === "NOT") return !isExcelTruthy(args[0] ?? null);
    if (fn === "ISBLANK") return args[0] === null || args[0] === "";
    if (fn === "ISNUMBER") return toNumeric(args[0]) !== null;
    return null;
  };

  const parsePrimary = (): CellValue => {
    const t = peek();
    if (!t) return null;
    if (t.type === "number") {
      consume();
      let val = Number(t.value);
      if (peek()?.type === "percent") {
        consume();
        val /= 100;
      }
      return val;
    }
    if (t.type === "string") {
      consume();
      return t.value;
    }
    if (t.type === "ident") {
      if (tokens[pos + 1]?.type === "lparen") {
        consume();
        return callFunction(t.value);
      }
      consume();
      const upper = t.value.toUpperCase();
      if (upper === "TRUE") return true;
      if (upper === "FALSE") return false;
      return null;
    }
    if (t.type === "cell") {
      consume();
      const m = t.value.match(CELL_REF_RE);
      if (!m) return null;
      const sheet = (m[1] || m[2] || "").trim() || null;
      return ctx.getCell(sheet, m[3], Number(m[4]));
    }
    if (t.type === "lparen") {
      consume();
      const val = parseExpr();
      if (peek()?.type === "rparen") consume();
      return val;
    }
    return null;
  };

  const parseUnary = (): CellValue => {
    if (peek()?.type === "op" && peek().value === "-") {
      consume();
      const n = toNumeric(parseUnary());
      return n === null ? null : -n;
    }
    if (peek()?.type === "op" && peek().value === "+") {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePower = (): CellValue => {
    let left = parseUnary();
    while (peek()?.type === "op" && peek().value === "^") {
      consume();
      const right = parseUnary();
      const lNum = toNumeric(left);
      const rNum = toNumeric(right);
      left = lNum !== null && rNum !== null ? lNum ** rNum : null;
    }
    return left;
  };

  const parseMulDiv = (): CellValue => {
    let left = parsePower();
    while (peek()?.type === "op" && (peek().value === "*" || peek().value === "/")) {
      const op = consume().value;
      const right = parsePower();
      const lNum = toNumeric(left);
      const rNum = toNumeric(right);
      if (lNum === null || rNum === null) {
        left = null;
      } else if (op === "/") {
        left = rNum === 0 ? null : lNum / rNum;
      } else {
        left = lNum * rNum;
      }
    }
    return left;
  };

  const parseAddSub = (): CellValue => {
    let left = parseMulDiv();
    while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-" || peek().value === "&")) {
      const op = consume().value;
      const right = parseMulDiv();
      if (op === "&") {
        left = `${left ?? ""}${right ?? ""}`;
        continue;
      }
      const lNum = toNumeric(left);
      const rNum = toNumeric(right);
      if (lNum === null && rNum === null) {
        left = null;
      } else {
        left = op === "+" ? (lNum ?? 0) + (rNum ?? 0) : (lNum ?? 0) - (rNum ?? 0);
      }
    }
    return left;
  };

  const parseExpr = (): CellValue => {
    const left = parseAddSub();
    if (
      peek()?.type === "op" &&
      ["=", "<>", "!=", ">=", "<=", ">", "<"].includes(peek().value)
    ) {
      const op = consume().value;
      const right = parseAddSub();
      const lNum = toNumeric(left);
      const rNum = toNumeric(right);
      if (lNum !== null && rNum !== null) {
        if (op === "=") return lNum === rNum;
        if (op === "<>" || op === "!=") return lNum !== rNum;
        if (op === ">=") return lNum >= rNum;
        if (op === "<=") return lNum <= rNum;
        if (op === ">") return lNum > rNum;
        if (op === "<") return lNum < rNum;
      }
      const lStr = String(left ?? "").trim().toLowerCase();
      const rStr = String(right ?? "").trim().toLowerCase();
      if (op === "=") return lStr === rStr;
      if (op === "<>" || op === "!=") return lStr !== rStr;
      return false;
    }
    return left;
  };

  return parseExpr();
}
