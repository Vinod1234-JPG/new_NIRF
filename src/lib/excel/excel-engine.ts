import ExcelJS from "exceljs";
import { categoryById, Category } from "@/features/portal/model";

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

export class ExcelEngine {
  /**
   * Staged validation of uploaded Excel file against exact source category schema from catalog.json
   */
  static async validateImport(
    buffer: Buffer | ArrayBuffer,
    expectedWorkbookCode: string,
    authorizedDepartmentCode: string | null,
    categoryId?: string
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
          const rawText = cellVal.text?.trim() ?? "";
          if (rawText !== "") {
            hasAnyValue = true;
            if (field.type === "number") {
              const num = Number(rawText.replace(/,/g, ""));
              if (!Number.isFinite(num) || num < 0) {
                rejectedCount++;
                errors.push({
                  sheet: targetSheet.name,
                  coordinate: `${field.key}${rowNumber}`,
                  message: `Invalid non-negative numeric value "${rawText}" for "${field.label}".`,
                });
                return;
              }
              rowValues[field.key] = num;
            } else {
              if (field.options.length > 0 && !field.options.includes(rawText)) {
                rejectedCount++;
                errors.push({
                  sheet: targetSheet.name,
                  coordinate: `${field.key}${rowNumber}`,
                  message: `Value "${rawText}" is not in allowed dropdown options for "${field.label}".`,
                });
                return;
              }
              rowValues[field.key] = rawText;
            }
          }
        }
      } else {
        const text = row.getCell(3).text?.trim() || "";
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
      const rowDept = row.getCell(deptColIndex).text?.trim() || authorizedDepartmentCode || "INSTITUTIONAL";

      if (
        authorizedDepartmentCode &&
        rowDept !== authorizedDepartmentCode &&
        rowDept !== "" &&
        rowDept !== "INSTITUTIONAL"
      ) {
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
}
