import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { ExcelEngine, toExcelCellValue } from "@/lib/excel/excel-engine";
import { formatDisplayNumber, formatFormulaDisplayValue } from "@/formula-engine/excel-evaluator";

describe("Excel number fidelity", () => {
  it("writes plain numbers back as real numbers, keeps everything else as typed", () => {
    expect(toExcelCellValue("0")).toBe(0);
    expect(toExcelCellValue("0.001")).toBe(0.001);
    expect(toExcelCellValue("-0.25")).toBe(-0.25);
    expect(toExcelCellValue("123456789.123")).toBe(123456789.123);
    expect(toExcelCellValue("1e-7")).toBe(1e-7);
    expect(toExcelCellValue(42)).toBe(42);
    // stays text
    for (const t of ["007", "9876543210", "123412341234", "-", "NA", "45%", "1,234", "2026-01-15", " 5", "4MH21CS001", ""]) {
      expect(toExcelCellValue(t)).toBe(t);
    }
    expect(toExcelCellValue("12", { numFmt: "@" })).toBe("12");
  });

  it("imports every data line with exact values and exports them as numbers", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Data Sheet");
    ws.getRow(1).values = ["Sl. No.", "Item", "Amount", "Remark"];
    const rows: ExcelJS.CellValue[][] = [
      [1, "zero", 0, "a"],
      [2, "tiny", 0.001, "b"],
      [3, "half thousandth", 0.0005, "c"],
      [],
      [4, "after blank", 10, "d"],
      [5, "dash", "-", "e"],
    ];
    rows.forEach((r, i) => { ws.getRow(i + 2).values = r; });
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "FID", moduleName: "Fidelity", weight: 0,
      scope: "verified-department-and-category-assignment", filename: "f.xlsx",
    });
    const cat = parsed.categories[0];
    const v = await ExcelEngine.validateFullWorkbook(buf, "FID", "department_admin", "CSE", "CSE", [], parsed.categories);
    const imported = v.sheetResults[0].previewRows.map((r) => r.values);
    expect(imported.map((r) => r.B)).toEqual(["zero", "tiny", "half thousandth", "after blank", "dash"]);
    expect(imported.map((r) => String(r.C))).toEqual(["0", "0.001", "0.0005", "10", "-"]);

    const out = await ExcelEngine.exportFromOfficialTemplate(buf, "FID", { [cat.id]: imported }, parsed.categories, {
      clearExistingDataRows: true,
    });
    const re = new ExcelJS.Workbook();
    // @ts-expect-error Buffer compatibility in ExcelJS
    await re.xlsx.load(out);
    const sheet = re.getWorksheet("Data Sheet")!;
    const amounts = [2, 3, 4, 5, 6].map((r) => sheet.getCell(`C${r}`).value);
    expect(amounts).toEqual([0, 0.001, 0.0005, 10, "-"]);
  });

  it("never shows a small non-zero formula result as 0", () => {
    expect(formatDisplayNumber(0)).toBe("0");
    expect(formatDisplayNumber(0.001)).toBe("0.001");
    expect(formatDisplayNumber(0.0005)).toBe("0.0005");
    expect(formatDisplayNumber(-0.004)).toBe("-0.004");
    expect(formatDisplayNumber(0.333333)).toBe("0.33");
    expect(formatFormulaDisplayValue(0.001)).toBe("0.001");
    expect(formatFormulaDisplayValue(0.5, { isPercent: true })).toBe("50%");
  });
});
