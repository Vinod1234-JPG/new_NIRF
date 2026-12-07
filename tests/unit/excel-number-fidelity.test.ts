import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { ExcelEngine, toExcelCellValue, toExcelDateCellValue } from "@/lib/excel/excel-engine";
import { formatDisplayNumber, formatFormulaDisplayValue } from "@/formula-engine/excel-evaluator";
import { categories, countDatesInText, recordSchema } from "@/features/portal/model";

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

  it("downloads a template total line once, not twice", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Quality QP");
    ws.getRow(4).values = ["Year / Reporting Period", "Total Citation Count (CC)", "Retracted Citation Count"];
    ws.getRow(5).values = ["Previous Year 1 (oldest)", 10, 1];
    ws.getRow(6).values = ["Previous Year 2", 20, 0];
    ws.getRow(7).values = ["Previous Year 3 (latest)", 30, 2];
    ws.getCell("A9").value = "Three-year total CC";
    ws.getCell("B9").value = { formula: "SUM(B5:B7)", result: 60 } as ExcelJS.CellFormulaValue;
    ws.getCell("A10").value = "Three-year total Cret";
    ws.getCell("B10").value = { formula: "SUM(C5:C7)", result: 3 } as ExcelJS.CellFormulaValue;
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "QP", moduleName: "QP", weight: 0,
      scope: "verified-department-and-category-assignment", filename: "qp.xlsx",
    });
    const cat = parsed.categories[0];
    const v = await ExcelEngine.validateFullWorkbook(buf, "QP", "department_admin", "CSE", "CSE", [], parsed.categories);
    const saved = v.sheetResults[0].previewRows.map((r) => r.values);
    // every template line is saved, including the total lines (so dashboards show them)
    expect(saved.map((r) => r.A)).toEqual([
      "Previous Year 1 (oldest)", "Previous Year 2", "Previous Year 3 (latest)",
      "Three-year total CC", "Three-year total Cret",
    ]);
    const out = await ExcelEngine.exportFromOfficialTemplate(buf, "QP", { [cat.id]: saved }, parsed.categories, {
      clearExistingDataRows: true,
    });
    const re = new ExcelJS.Workbook();
    // @ts-expect-error Buffer compatibility in ExcelJS
    await re.xlsx.load(out);
    const sheet = re.getWorksheet("Quality QP")!;
    const colA: unknown[] = [];
    sheet.eachRow((row) => colA.push(row.getCell(1).value));
    expect(colA.filter((x) => x === "Three-year total CC")).toHaveLength(1);
    expect(colA.filter((x) => x === "Three-year total Cret")).toHaveLength(1);
    expect((sheet.getCell("B9").value as ExcelJS.CellFormulaValue).formula).toBe("SUM(B5:B7)");
    expect([5, 6, 7].map((r) => sheet.getCell(`B${r}`).value)).toEqual([10, 20, 30]);
  });

  it("still writes an edited total-like line (only exact copies are skipped)", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sheet A");
    ws.getRow(1).values = ["Label", "Value", "Note"];
    ws.getRow(2).values = ["x", 1, ""];
    ws.getCell("A4").value = "Total";
    ws.getCell("B4").value = { formula: "SUM(B2:B3)", result: 1 } as ExcelJS.CellFormulaValue;
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "TT", moduleName: "TT", weight: 0,
      scope: "verified-department-and-category-assignment", filename: "t.xlsx",
    });
    const cat = parsed.categories[0];
    const out = await ExcelEngine.exportFromOfficialTemplate(
      buf, "TT",
      { [cat.id]: [{ A: "x", B: 1 }, { A: "Total", C: "checked by HOD" }] },
      parsed.categories,
      { clearExistingDataRows: true }
    );
    const re = new ExcelJS.Workbook();
    // @ts-expect-error Buffer compatibility in ExcelJS
    await re.xlsx.load(out);
    const notes: unknown[] = [];
    re.getWorksheet("Sheet A")!.eachRow((row) => notes.push(row.getCell(3).value));
    expect(notes).toContain("checked by HOD");
  });

  it("downloads saved dates as real Excel dates, in the template's date format", async () => {
    // helper rules
    const plain = { numFmt: "" } as { numFmt?: string };
    expect(toExcelDateCellValue("2023-05-15", plain)).toEqual(new Date(Date.UTC(2023, 4, 15)));
    expect(plain.numFmt).toBe("dd-mm-yyyy");
    const fmt = { numFmt: "d-mmm-yy" } as { numFmt?: string };
    toExcelDateCellValue("2023-05-15", fmt);
    expect(fmt.numFmt).toBe("d-mmm-yy"); // template format kept
    expect(toExcelDateCellValue("2023-02-30", {})).toBe("2023-02-30"); // not a real date: unchanged
    expect(toExcelDateCellValue("Continuing", {})).toBe("Continuing");
    expect(toExcelDateCellValue("2023-05-15", { numFmt: "@" })).toBe("2023-05-15"); // text cell stays text

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Faculty");
    ws.getRow(1).values = ["Name", "Date of Joining", "Remark"];
    ws.getRow(2).values = ["A", new Date(Date.UTC(2011, 6, 4)), "ok"];
    ws.getCell("B2").numFmt = "dd/mm/yyyy";
    ws.getRow(3).values = ["B", "15-05-2023", "typed as text"];
    ws.getRow(4).values = ["C", "Continuing", "status"];
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "DT", moduleName: "DT", weight: 0,
      scope: "verified-department-and-category-assignment", filename: "d.xlsx",
    });
    const cat = parsed.categories[0];
    expect(cat.fields.find((f) => f.key === "B")?.type).toBe("date");
    const v = await ExcelEngine.validateFullWorkbook(buf, "DT", "department_admin", "CSE", "CSE", [], parsed.categories);
    const saved = v.sheetResults[0].previewRows.map((r) => r.values);
    expect(saved.map((r) => r.B)).toEqual(["2011-07-04", "2023-05-15", "Continuing"]);
    const out = await ExcelEngine.exportFromOfficialTemplate(buf, "DT", { [cat.id]: saved }, parsed.categories, {
      clearExistingDataRows: true,
    });
    const re = new ExcelJS.Workbook();
    // @ts-expect-error Buffer compatibility in ExcelJS
    await re.xlsx.load(out);
    const sheet = re.getWorksheet("Faculty")!;
    expect(sheet.getCell("B2").value).toEqual(new Date(Date.UTC(2011, 6, 4)));
    expect(sheet.getCell("B2").numFmt).toBe("dd/mm/yyyy");
    expect(sheet.getCell("B3").value).toEqual(new Date(Date.UTC(2023, 4, 15)));
    expect(sheet.getCell("B3").numFmt).toBe("dd-mm-yyyy"); // shows 15-05-2023, as typed
    expect(sheet.getCell("B4").value).toBe("Continuing");
    expect(sheet.getCell("C3").numFmt || "").not.toMatch(/y/); // neighbouring cells keep their format
    // re-importing the download gives the same saved values
    const v2 = await ExcelEngine.validateFullWorkbook(out, "DT", "department_admin", "CSE", "CSE", [], parsed.categories);
    expect(v2.sheetResults[0].previewRows.map((r) => r.values.B)).toEqual(["2011-07-04", "2023-05-15", "Continuing"]);
  });

  it("keeps a cell with two dates exactly as typed instead of only the first date", async () => {
    expect(countDatesInText("15/2/2025,06/09/2025")).toBe(2);
    expect(countDatesInText("13/05/2023, 19/04/2023")).toBe(2);
    expect(countDatesInText("15-05-2023")).toBe(1);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("FPPP");
    ws.getRow(1).values = ["Department", "Amount Actually Received (INR)", "Receipt Date", "Voucher"];
    ws.getRow(2).values = ["Mechanical", 50000, "15/2/2025,06/09/2025", "000085 and 000110"];
    ws.getRow(3).values = ["Mechanical", 50000, "23/03/2024,18/07/2024", "000036 and000053"];
    ws.getRow(4).values = ["Mechanical", 50000, "13/05/2023, 19/04/2023", "461901 and 461999"];
    ws.getRow(5).values = ["Mechanical", 35000, new Date(Date.UTC(2025, 5, 1)), "x"];
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "MD", moduleName: "MD", weight: 0,
      scope: "verified-department-and-category-assignment", filename: "m.xlsx",
    });
    const cat = parsed.categories[0];
    expect(cat.fields.find((f) => f.key === "C")?.type).toBe("date");
    const v = await ExcelEngine.validateFullWorkbook(buf, "MD", "department_admin", "MECH", "MECH", [], parsed.categories);
    const saved = v.sheetResults[0].previewRows.map((r) => r.values);
    expect(saved.map((r) => r.C)).toEqual([
      "15/2/2025,06/09/2025",
      "23/03/2024,18/07/2024",
      "13/05/2023, 19/04/2023",
      "2025-06-01",
    ]);
    // web-form saves accept the same text
    expect(recordSchema(cat).safeParse(saved[0]).success).toBe(true);
    // the download writes the text back unchanged
    const out = await ExcelEngine.exportFromOfficialTemplate(buf, "MD", { [cat.id]: saved }, parsed.categories, {
      clearExistingDataRows: true,
    });
    const re = new ExcelJS.Workbook();
    // @ts-expect-error Buffer compatibility in ExcelJS
    await re.xlsx.load(out);
    expect(re.getWorksheet("FPPP")!.getCell("C2").value).toBe("15/2/2025,06/09/2025");
  });

  it("built-in date fields accept several dates in one cell but still refuse junk", () => {
    const cat = categories.find((c) => !c.isCustom && c.fields.some((f) => f.type === "date" && !f.computed))!;
    const f = cat.fields.find((x) => x.type === "date" && !x.computed)!;
    const schema = recordSchema(cat);
    expect(schema.safeParse({ [f.key]: "2024-03-23" }).success).toBe(true);
    expect(schema.safeParse({ [f.key]: "23/03/2024, 18/07/2024" }).success).toBe(true);
    expect(schema.safeParse({ [f.key]: "not a date" }).success).toBe(false);
  });
});
