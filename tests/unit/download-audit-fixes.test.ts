import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { ExcelEngine } from "@/lib/excel/excel-engine";

async function parse(wb: ExcelJS.Workbook) {
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
    moduleCode: "AUD", moduleName: "Audit", weight: 0,
    scope: "verified-department-and-category-assignment", filename: "a.xlsx",
  });
  return { buf, parsed };
}

describe("Fixes from the 2026-12-08 download audit", () => {
  it("a merged block left inside the data rows no longer overwrites a record in the download", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Student Origin");
    ws.getRow(1).values = ["USN", "Name", "Level"];
    ws.getRow(2).values = ["X1", "first", "UG"];
    ws.mergeCells("B4:B5"); // stray merge in the template's empty data area
    const { buf, parsed } = await parse(wb);
    const cat = parsed.categories[0];
    const rows = [
      { A: "1", B: "ABHISHEK", C: "UG" },
      { A: "2", B: "A PRADYUMNA BHAT", C: "UG" },
      { A: "3", B: "ACHINTHYA H K", C: "UG" },
      { A: "4", B: "AMRUTH", C: "UG" },
    ];
    const out = await ExcelEngine.exportFromOfficialTemplate(buf, "AUD", { [cat.id]: rows }, parsed.categories, { clearExistingDataRows: true });
    const re = new ExcelJS.Workbook();
    // @ts-expect-error Buffer compatibility in ExcelJS
    await re.xlsx.load(out);
    const s = re.getWorksheet("Student Origin")!;
    expect([2, 3, 4, 5].map((r) => s.getCell(`B${r}`).value)).toEqual(["ABHISHEK", "A PRADYUMNA BHAT", "ACHINTHYA H K", "AMRUTH"]);
  });

  it("consolidated added columns sit right after the sheet's content, not after far-off formatting", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Student Origin");
    ws.getRow(1).values = ["USN", "Programme", "Level"];
    ws.getRow(2).values = ["X1", "B.E.", "UG"];
    ws.getCell("Z1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEEEEE" } }; // formatting only
    const { buf, parsed } = await parse(wb);
    const cat = parsed.categories[0];
    const out = await ExcelEngine.exportFromOfficialTemplate(
      buf, "AUD", { [cat.id]: [{ A: "AI01", B: "B.E. AI", C: "UG", __extra0: "ACHINTHYA H K", __extra1: "AI" }] },
      parsed.categories, { clearExistingDataRows: true, extraColumns: { [cat.id]: ["Name", "Department"] } }
    );
    const re = new ExcelJS.Workbook();
    // @ts-expect-error Buffer compatibility in ExcelJS
    await re.xlsx.load(out);
    const s = re.getWorksheet("Student Origin")!;
    const header = cat.headerRow ?? 1;
    expect([s.getCell(header, 4).value, s.getCell(header, 5).value]).toEqual(["Name", "Department"]);
    expect([s.getCell(header + 1, 4).value, s.getCell(header + 1, 5).value]).toEqual(["ACHINTHYA H K", "AI"]);
  });

  it("a formula showing an Excel error is imported as that error text, never \"[object Object]\"", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Quality QP");
    ws.getRow(1).values = ["Year", "Total CC", "Note"];
    ws.getRow(2).values = ["Previous Year 1", 10, "a"];
    ws.getCell("A3").value = "Three-year average";
    ws.getCell("B3").value = { formula: "B2/0", result: { error: "#DIV/0!" } } as ExcelJS.CellFormulaValue;
    ws.getCell("C3").value = "b";
    const { buf, parsed } = await parse(wb);
    const v = await ExcelEngine.validateFullWorkbook(buf, "AUD", "department_admin", "CSE", "CSE", [], parsed.categories);
    const values = v.sheetResults[0].previewRows.map((r) => r.values);
    const all = values.flatMap((r) => Object.values(r).map(String));
    expect(all).not.toContain("[object Object]");
    expect(values.find((r) => r.A === "Three-year average")?.B).toBe("#DIV/0!");
  });
});
