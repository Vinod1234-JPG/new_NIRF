import ExcelJS from "exceljs";
import { categories, categoryById, Category, modules } from "@/features/portal/model";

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
  previewRows: Array<{
    sheet: string;
    rowIndex: number;
    department: string;
    status: "valid" | "rejected";
    values: Record<string, string | number>;
  }>;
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
    if (normRaw === `${normAuthName} research centre` || normRaw === `${normAuthName} research center`) {
      return true;
    }
  }
  // Common compact code variants e.g. "CS&E" -> "cs and e" or "CSE (AI&ML)" -> starts with "cse "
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

function normalizeDateCell(cellVal: ExcelJS.Cell): { ok: boolean; value: string; raw: string } {
  const rawVal = cellVal.value;
  if (rawVal instanceof Date && !Number.isNaN(rawVal.getTime())) {
    // Handle ExcelJS UTC dates cleanly (add 12h buffer for local timezone shifts like IST +05:30)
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
    return { ok: true, value: adjusted.toISOString().slice(0, 10), raw: rawVal.result.toISOString() };
  }

  // Excel serial number (days since 1899-12-30)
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

  // ISO YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD (including inside longer text)
  const isoMatch = raw.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (isoMatch) {
    const iso = buildValidatedIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (iso) return { ok: true, value: iso, raw };
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (or MM/DD/YYYY if middle > 12)
  const dmyMatch = raw.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    let yr = Number(dmyMatch[3]);
    if (yr < 100) yr += yr >= 50 ? 1900 : 2000;
    // Standard DD/MM/YYYY unless middle > 12 (then MM/DD/YYYY)
    const day = b > 12 ? b : a;
    const month = b > 12 ? a : b;
    const iso = buildValidatedIsoDate(yr, month, day);
    if (iso) return { ok: true, value: iso, raw };
  }

  // Text months: "19 Dec 2023", "19-Dec-2023", "Dec 19, 2023"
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

  return { ok: false, value: raw, raw };
}

function normalizeOptionValue(raw: string, options: string[]): string | null {
  const trimmed = raw.trim();
  if (!trimmed || EMPTY_PLACEHOLDERS.has(trimmed.toLowerCase())) return "";
  const lower = trimmed.toLowerCase();
  const exact = options.find((opt) => opt.toLowerCase() === lower);
  if (exact) return exact;

  // Handle common Yes/No shorthands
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

function normalizeNumberValue(raw: string): { ok: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (!trimmed || EMPTY_PLACEHOLDERS.has(trimmed.toLowerCase())) {
    return { ok: true, value: null };
  }
  const cleaned = trimmed
    .replace(/[₹$]/g, "")
    .replace(/\b(rs\.?|inr)\b/gi, "")
    .replace(/\s*(yrs?|years?)\s*$/i, "")
    .replace(/,/g, "")
    .trim();
  if (!cleaned) return { ok: true, value: null };
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, value: null };
  }
  return { ok: true, value: num };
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
    const errors: Array<{ sheet: string; coordinate: string; message: string }> = [];
    const previewRows: ImportValidationResult["previewRows"] = [];

    const category: Category | undefined = categoryId ? categoryById(categoryId) : undefined;
    const targetSheet =
      (category ? workbook.getWorksheet(category.name) : undefined) ||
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
        errors: [{ sheet: "Workbook", coordinate: "A1", message: "No valid worksheet found in uploaded file." }],
        previewRows: [],
      };
    }

    if (category && workbook.getWorksheet(category.name) === undefined && categoryId) {
      // Check if an explicit sheet was expected when multiple sheets exist
      if (sheetCount > 1) {
        errors.push({
          sheet: category.name,
          coordinate: "A1",
          message: `Expected worksheet "${category.name}" was not found in the uploaded workbook.`,
        });
      }
    }

    let addedCount = 0;
    let rejectedCount = 0;
    const capacityLimit = category?.capacity || 1000;
    let parsedRows = 0;

    targetSheet.eachRow((row, rowNumber) => {
      // Original templates keep title/instructions in rows 1-3 and column headings in row 4
      const headerRowThreshold = category ? 4 : 3;
      if (rowNumber <= headerRowThreshold) return;

      const rowValues: Record<string, string | number> = {};
      let hasAnyValue = false;

      if (category) {
        for (const field of category.fields) {
          if (field.computed) continue;
          const colIdx = columnLettersToIndex(field.key);
          const cellVal = row.getCell(colIdx);

          if (field.type === "date") {
            const parsedDate = normalizeDateCell(cellVal);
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
              hasAnyValue = true;
              rowValues[field.key] = parsedDate.value;
            }
            continue;
          }

          const rawText = extractRawCellText(cellVal);
          if (rawText === "") continue;

          if (field.type === "number") {
            const numRes = normalizeNumberValue(rawText);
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
              hasAnyValue = true;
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
              hasAnyValue = true;
              rowValues[field.key] = matchedOpt;
            }
            continue;
          }

          hasAnyValue = true;
          rowValues[field.key] = rawText;
        }
      } else {
        const text = extractRawCellText(row.getCell(3));
        if (text) hasAnyValue = true;
      }

      if (!hasAnyValue) return;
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

      const isAuthorizedMatch =
        !authorizedDepartmentCode ||
        rowDept === "" ||
        rowDept === "INSTITUTIONAL" ||
        matchesAuthorizedDepartment(rowDept, authorizedDepartmentCode, authorizedDepartmentName);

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
        // Normalize recognized full department name / research centre label to canonical department code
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

    const isValid = errors.length === 0;

    return {
      isValid,
      workbookCode: expectedWorkbookCode,
      categoryId: category?.id || expectedWorkbookCode,
      sheetName: targetSheet.name,
      matchedTemplate: `NIRF_${expectedWorkbookCode}_Original`,
      sheetCount,
      addedCount,
      modifiedCount: 0,
      rejectedCount,
      errors,
      previewRows,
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
   * Generates a clean, zero-leakage .xlsx workbook template (or scoped data export)
   * directly from canonical catalog.json definitions, preserving exact 4-row headers,
   * column keys, and dropdown validations so downloaded files work seamlessly on serverless hosts
   * and re-pass validateImport round-trips.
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

      // Rows 1-3 preserve the canonical 4-row template header structure expected by validateImport
      ws.addRow([`NIRF ${mod.code} — ${mod.name} | Sheet: ${cat.name}`]);
      ws.addRow([
        `Scope: ${cat.scope} | View: ${cat.view} | Capacity: ${cat.capacity} rows${
          authorizedDepartmentCode ? ` | Authorized Department: ${authorizedDepartmentCode}` : ""
        }`,
      ]);
      ws.addRow(["Enter values starting at Row 5. Do not rename column headers in Row 4."]);

      // Style title row
      ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF064E3B" } };
      ws.getRow(2).font = { italic: true, size: 10, color: { argb: "FF475569" } };
      ws.getRow(3).font = { italic: true, size: 9, color: { argb: "FF64748B" } };

      // Row 4: exact source headers mapped by field.key column index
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

      // Populate authorized records starting at Row 5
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

      // Add Excel dropdown validations for select fields on data entry rows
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
