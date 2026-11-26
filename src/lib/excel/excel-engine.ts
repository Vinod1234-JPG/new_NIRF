import ExcelJS from "exceljs";
import { categories, categoryById, Category, modules } from "@/features/portal/model";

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

function normalizeDeptLabel(value: string): string {
  return value
    .replace(/&/g, " and ")
    .replace(/\bengg\.?\b/gi, "engineering")
    .replace(/\bdept\.?\b/gi, "department")
    .replace(/\bof\b/gi, " ")
    .replace(/\bdepartment\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function matchesAuthorizedDepartment(
  rawDept: string,
  authCode: string,
  authName?: string | null
): boolean {
  const normRaw = normalizeDeptLabel(rawDept);
  const normCode = normalizeDeptLabel(authCode);
  if (!normRaw) return true;
  if (normRaw === normCode) return true;
  if (normRaw === `${normCode} research centre` || normRaw === `${normCode} research center`) {
    return true;
  }
  if (authName) {
    const normAuthName = normalizeDeptLabel(authName);
    if (normRaw === normAuthName) return true;
    if (
      normRaw === `${normAuthName} research centre` ||
      normRaw === `${normAuthName} research center`
    ) {
      return true;
    }
  }
  const compactRaw = normRaw.replace(/\band\b|\s+/g, "");
  const compactCode = normCode.replace(/\s+/g, "");
  if (compactRaw === compactCode) return true;
  if (normRaw.startsWith(`${normCode} `)) return true;
  return false;
}

function extractRawCellText(cellVal: ExcelJS.Cell): string {
  const val = cellVal.value;
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") {
    if ("result" in val && val.result !== undefined && val.result !== null) {
      if (val.result instanceof Date) return val.result.toISOString();
      return String(val.result).trim();
    }
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || "").join("").trim();
    }
    if ("text" in val && typeof val.text === "string") {
      return val.text.trim();
    }
  }
  return (cellVal.text ?? String(val)).trim();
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

function isFooterOrNoteRow(row: ExcelJS.Row): boolean {
  const c1 = extractRawCellText(row.getCell(1));
  const c2 = extractRawCellText(row.getCell(2));
  const c3 = extractRawCellText(row.getCell(3));
  const c4 = extractRawCellText(row.getCell(4));
  const c5 = extractRawCellText(row.getCell(5));
  // Merged horizontal note/footer cells across columns (e.g. Quality QP row 13, FRU Data rows 9-11 & 17)
  if ((c1 && c1 === c2 && c1 === c3) || (c3 && c3 === c4 && c3 === c5 && c3.length > 20)) {
    return true;
  }
  const lower = c1.toLowerCase();
  return (
    lower.startsWith("method note") ||
    lower.startsWith("important") ||
    lower.startsWith("caution") ||
    lower.startsWith("note:") ||
    lower.startsWith("approved by") ||
    lower.startsWith("date of certification") ||
    lower.startsWith("reporting period") ||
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
  if (!raw || EMPTY_PLACEHOLDERS.has(raw.toLowerCase())) {
    return { ok: true, value: "", raw };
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

function parseSingleNumberToken(token: string, isSalaryField: boolean): number | null {
  const cleaned = token
    .replace(/[₹$]/g, "")
    .replace(/\b(rs\.?|inr)\b/gi, "")
    .replace(/,/g, "")
    .trim();
  if (!cleaned) return null;

  const lpaMatch = cleaned.match(/^([\d.]+)\s*(lpa|lac|lacs|lakh|lakhs|ctc)$/i);
  if (lpaMatch) {
    const val = Number(lpaMatch[1]);
    if (!Number.isFinite(val) || val < 0) return null;
    if (lpaMatch[2].toLowerCase() === "ctc") {
      return val < 100 ? Math.round(val * 100000) : val;
    }
    return Math.round(val * 100000);
  }

  const kMatch = cleaned.match(/^([\d.]+)\s*k$/i);
  if (kMatch) {
    const val = Number(kMatch[1]);
    if (!Number.isFinite(val) || val < 0) return null;
    return Math.round(val * 1000);
  }

  const numOnly = cleaned.replace(/\s*(yrs?|years?)\s*$/i, "").trim();
  const num = Number(numOnly);
  if (!Number.isFinite(num) || num < 0) return null;
  if (isSalaryField && num > 0 && num < 100) {
    // Handles values like "8.3" entered in lakhs in GMS Median Salary
    return Math.round(num * 100000);
  }
  return num;
}

function normalizeNumberValue(
  raw: string,
  isSalaryField = false
): { ok: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (!trimmed || EMPTY_PLACEHOLDERS.has(trimmed.toLowerCase())) {
    return { ok: true, value: null };
  }

  if (isSalaryField) {
    // Handle parenthesized range/amount like "Based on Performance (3.5 - 4 LPA)"
    const parenMatch = trimmed.match(/\(([^)]*\d[^)]*)\)/);
    if (parenMatch) {
      const inner = normalizeNumberValue(parenMatch[1], true);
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
    const leftVal = parseSingleNumberToken(leftToken, isSalaryField);
    const rightVal = parseSingleNumberToken(rangeMatch[2].trim(), isSalaryField);
    if (leftVal !== null && rightVal !== null) {
      return { ok: true, value: Math.round((leftVal + rightVal) / 2) };
    }
  }

  const parsed = parseSingleNumberToken(trimmed, isSalaryField);
  if (parsed === null) return { ok: false, value: null };
  return { ok: true, value: parsed };
}

function isSerialColumnLabel(label: string): boolean {
  return /^(sl\.?\s*no\.?|sr\.?\s*no\.?|s\.?\s*no\.?)$/i.test(label.trim());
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

  targetSheet.eachRow((row, rowNumber) => {
    const headerRowThreshold = category ? 4 : 3;
    if (rowNumber <= headerRowThreshold) return;
    if (category && isFooterOrNoteRow(row)) return;

    const rowValues: Record<string, string | number> = {};
    let hasAnySubstantiveValue = false;

    if (category) {
      for (const field of category.fields) {
        if (field.computed) continue;
        const colIdx = columnLettersToIndex(field.key);
        const cellVal = row.getCell(colIdx);
        const isSerial = isSerialColumnLabel(field.label);

        if (field.type === "date") {
          const parsedDate = normalizeDateCell(
            cellVal,
            field.label.toLowerCase().includes("verifier")
          );
          if (!parsedDate.ok) {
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
          }
          continue;
        }

        const rawText = extractRawCellText(cellVal);
        if (rawText === "") continue;

        if (field.type === "number") {
          const isSalary = /salary|ctc/i.test(field.label);
          const numRes = normalizeNumberValue(rawText, isSalary);
          if (!numRes.ok) {
            rejectedCount++;
            errors.push({
              sheet: targetSheet.name,
              coordinate: `${field.key}${rowNumber}`,
              message: `Invalid non-negative numeric value "${rawText}" for "${field.label}".`,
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
    const deptColIndex = deptField ? columnLettersToIndex(deptField.key) : 2;
    const rawRowDept = extractRawCellText(row.getCell(deptColIndex));
    let rowDept = rawRowDept || authorizedDepartmentCode || "INSTITUTIONAL";

    let isAuthorizedMatch =
      !authorizedDepartmentCode ||
      rowDept === "" ||
      rowDept === "INSTITUTIONAL" ||
      matchesAuthorizedDepartment(rowDept, authorizedDepartmentCode, authorizedDepartmentName);

    // SS PhD Data: Research Centre "MRF" rows list the department in Column E (Research Programme / Discipline)
    if (
      !isAuthorizedMatch &&
      category?.id === "tlr-ss-phd-data" &&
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
        rowValues[deptField.key] = authorizedDepartmentCode;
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

export class ExcelEngine {
  /**
   * Staged validation of uploaded Excel file against exact source category schema from catalog.json
   */
  static async validateImport(
    buffer: Buffer | ArrayBuffer,
    expectedWorkbookCode: string,
    authorizedDepartmentCode: string | null,
    categoryId?: string,
    authorizedDepartmentName?: string | null
  ): Promise<ImportValidationResult> {
    const bufBytes = buffer instanceof ArrayBuffer ? buffer.byteLength : buffer.length;
    if (bufBytes > 10 * 1024 * 1024) {
      throw new Error("Uploaded workbook exceeds maximum 10 MiB boundary.");
    }

    const workbook = new ExcelJS.Workbook();
    // @ts-expect-error - ArrayBuffer/Buffer compatibility in ExcelJS
    await workbook.xlsx.load(buffer);

    const sheetCount = workbook.worksheets.length;
    const category: Category | undefined = categoryId ? categoryById(categoryId) : undefined;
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
    assignedCategoryIds: string[] = []
  ): Promise<FullWorkbookValidationResult> {
    const bufBytes = buffer instanceof ArrayBuffer ? buffer.byteLength : buffer.length;
    if (bufBytes > 10 * 1024 * 1024) {
      throw new Error("Uploaded workbook exceeds maximum 10 MiB boundary.");
    }

    const workbook = new ExcelJS.Workbook();
    // @ts-expect-error - ArrayBuffer/Buffer compatibility in ExcelJS
    await workbook.xlsx.load(buffer);

    const sheetResults: SheetImportSummary[] = [];
    const allErrors: Array<{ sheet: string; coordinate: string; message: string }> = [];
    let totalAdded = 0;
    let totalRejected = 0;

    const moduleCats = categories.filter((c) => c.module === expectedWorkbookCode);

    for (const ws of workbook.worksheets) {
      const cat = moduleCats.find(
        (c) => c.name.trim().toLowerCase() === ws.name.trim().toLowerCase()
      );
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
            (role === "coordinator" && assignedCategoryIds.includes(cat.id))));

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

    const workbook = new ExcelJS.Workbook();
    // @ts-expect-error - ArrayBuffer/Buffer compatibility in ExcelJS
    await workbook.xlsx.load(templateBuffer);

    if (authorizedDepartmentCode) {
      workbook.eachSheet((worksheet) => {
        if (worksheet.name.toLowerCase().includes("read me")) return;

        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber <= 3) return;
          const deptVal = row.getCell(2).text?.trim();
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

  /**
   * Exports from the official clean template buffer (preserving all original OOXML styles,
   * dropdown validations, guidance sheets, and live Excel formulas) and populates strictly
   * RLS-authorized records into input cells without overwriting formulas.
   */
  static async exportFromOfficialTemplate(
    templateBuffer: Buffer | ArrayBuffer,
    moduleCode: string,
    scopedRecordsByCategory: Record<string, Array<Record<string, string | number>>> = {}
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    // @ts-expect-error - ArrayBuffer/Buffer compatibility in ExcelJS
    await workbook.xlsx.load(templateBuffer);

    const modCategories = categories.filter((c) => c.module === moduleCode);

    for (const cat of modCategories) {
      if (cat.view === "guidance" || cat.view === "analytics") continue;
      const rows = scopedRecordsByCategory[cat.id] || [];
      if (rows.length === 0) continue;

      const ws = workbook.worksheets.find(
        (w) => w.name.trim().toLowerCase() === cat.name.trim().toLowerCase()
      );
      if (!ws) continue;

      let rowIdx = 5;
      for (const recValues of rows) {
        const targetRow = ws.getRow(rowIdx++);
        for (const field of cat.fields) {
          if (field.computed) continue;
          const cell = targetRow.getCell(columnLettersToIndex(field.key));
          if (cell.value && typeof cell.value === "object" && "formula" in cell.value) {
            continue;
          }
          const val = recValues[field.key];
          if (val !== undefined && val !== "") {
            cell.value = val;
          }
        }
      }
    }

    const exported = await workbook.xlsx.writeBuffer();
    return Buffer.from(exported);
  }

  /**
   * Fallback generator if clean template file is absent.
   */
  static async generateCleanTemplateWorkbook(
    moduleCode: string,
    scopedRecordsByCategory: Record<string, Array<Record<string, string | number>>> = {},
    authorizedDepartmentCode?: string | null
  ): Promise<Buffer> {
    const mod = modules.find((m) => m.code === moduleCode);
    const modCategories = categories.filter((c) => c.module === moduleCode);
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
            dataRow.getCell(columnLettersToIndex(field.key)).value = val;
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
}
