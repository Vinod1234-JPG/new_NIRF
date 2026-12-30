import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { SafeExcelEvaluator } from "@/formula-engine/excel-evaluator";
import { isCalculationSheet, sheetsToFill, sheetsReadByFormula } from "@/features/portal/calculation-sheets";
import type { Category } from "@/features/portal/model";

type Row = Record<string, string | number>;
const DIR = path.join(process.cwd(), "src/templates/excels");
const official = (n: number) => fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find((f) => f.startsWith(`${n}.`))!));
const parse = async (buf: Buffer) =>
  (await ExcelEngine.parseUploadedExcelModule(buf, { moduleCode: "T", moduleName: "T", filename: "t.xlsx" })).categories;
const load = async (buf: Buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
};
const named = (cats: Category[], name: string) => cats.find((c) => c.name === name)!;
const rows = (count: number, make: (i: number) => Row, first = 5): Row[] =>
  Array.from({ length: count }, (_, i) => ({ ...make(i), __department: "CSE", __sourceRow: first + i }));
const cells = (cats: Category[], data: Record<string, Row[]>, sheet: string) => {
  const byId = Object.fromEntries(Object.entries(data).map(([name, list]) => [named(cats, name).id, list]));
  const report = SafeExcelEvaluator.evaluateModule("T", cats, byId);
  return Object.fromEntries(report.formulaResults.filter((r) => r.sheet === sheet).map((r) => [r.cell, r.value]));
};

describe("Totals count every row of the official data sheets", () => {
  it("TLR: PhD students after row 13 and programmes after row 22", async () => {
    const cats = await parse(official(1));
    const data = {
      "SS PhD Data": rows(50, (i) => ({ C: `Scholar ${i}`, I: i < 45 ? "Yes" : "No" })),
      "SS UG-PG Data": rows(30, (i) => ({ C: `Programme ${i}`, H: 60, I: 200 })),
    };
    expect(cells(cats, data, "TLR Dashboard")).toMatchObject({ C5: 1800, C6: 6000, C7: 45, C9: 1845 });
  });

  it("TLR: the same totals when the rows are few or belong to several departments", async () => {
    const cats = await parse(official(1));
    const cse = rows(4, () => ({ C: "x", I: "Yes" }));
    expect(cells(cats, { "SS PhD Data": cse }, "TLR Dashboard").C7).toBe(4);
    const ece = rows(20, () => ({ C: "y", I: "Yes" })).map((r) => ({ ...r, __department: "ECE" }));
    expect(cells(cats, { "SS PhD Data": [...cse, ...ece] }, "TLR Dashboard").C7).toBe(24);
  });

  it("GO: placement rows after row 304", async () => {
    const cats = await parse(official(3));
    const few = cells(cats, { "GPH Placement Higher Studies": rows(300, () => ({ C: "BE", F: 100, G: 50, I: 10 })) }, "GO Summary");
    const all = cells(
      cats,
      { "GPH Placement Higher Studies": [
        ...rows(300, () => ({ C: "BE", F: 100, G: 50, I: 10 })),
        ...rows(100, () => ({ C: "BE", F: 100, G: 90, I: 10 }), 305),
      ] },
      "GO Summary"
    );
    expect(few).not.toEqual(all);
  });
});

describe("Ranges that are not the whole table stay as written", () => {
  const custom = async (fill: (data: ExcelJS.Worksheet, sum: ExcelJS.Worksheet) => void) => {
    const wb = new ExcelJS.Workbook();
    const data = wb.addWorksheet("Grants");
    data.addRow(["Project Title", "Status", "Amount"]);
    const sum = wb.addWorksheet("Summary");
    sum.addRow(["Metric", "Value"]);
    fill(data, sum);
    return parse(Buffer.from(await wb.xlsx.writeBuffer()));
  };
  const ten = rows(10, () => ({ A: "P", B: "Yes", C: 1 }), 2);

  it("reads on when the only range starts at the first row", async () => {
    const cats = await custom((_d, s) => s.addRow(["All", { formula: "SUM(Grants!C2:C5)" }]));
    expect(cells(cats, { Grants: ten }, "Summary").B2).toBe(10);
  });

  it("keeps sections apart", async () => {
    const cats = await custom((_d, s) => {
      s.addRow(["First", { formula: "SUM(Grants!C2:C5)" }]);
      s.addRow(["Second", { formula: "SUM(Grants!C6:C8)" }]);
    });
    expect(cells(cats, { Grants: ten }, "Summary")).toMatchObject({ B2: 4, B3: 3 });
  });

  it("stops above a total line and at a range that skips the first rows", async () => {
    const withTotal = await custom((d, s) => {
      d.getCell("A7").value = "Total";
      d.getCell("C7").value = { formula: "SUM(C2:C6)" };
      s.addRow(["All", { formula: "SUM(Grants!C2:C6)" }]);
    });
    expect(cells(withTotal, { Grants: ten.filter((r) => r.__sourceRow !== 7) }, "Summary").B2).toBe(5);
    const later = await custom((_d, s) => s.addRow(["Later", { formula: "SUM(Grants!C4:C5)" }]));
    expect(cells(later, { Grants: ten }, "Summary").B2).toBe(2);
  });
});

describe("Faculty download of a dashboard sheet", () => {
  for (const [n, name] of [[1, "TLR Dashboard"], [1, "FSR Denominator_Locked"], [2, "RP Summary"], [3, "GO Summary"], [4, "OI Summary"], [5, "PR Summary"]] as const) {
    it(`${name}: every sheet its formulas read is there, hidden and empty`, async () => {
      const buf = official(n);
      const cats = await parse(buf);
      const wb = await load(await ExcelEngine.exportBlankTemplate(buf, [named(cats, name)], [buf]));
      expect(wb.worksheets[0].name).toBe(name);
      expect(wb.worksheets.filter((w) => w.state === "visible").map((w) => w.name)).toEqual([name]);
      const present = new Set(wb.worksheets.map((w) => w.name.toLowerCase()));
      const read = new Set<string>();
      wb.worksheets[0].eachRow((row) => row.eachCell((cell) => {
        if (cell.formula) sheetsReadByFormula(cell.formula).forEach((s) => read.add(s.toLowerCase()));
        expect(JSON.stringify(cell.value ?? "")).not.toMatch(/#REF!|#VALUE!/);
      }));
      expect(read.size).toBeGreaterThan(0);
      expect([...read].filter((s) => !present.has(s))).toEqual([]);
      for (const ws of wb.worksheets.slice(1)) expect(ws.actualRowCount, ws.name).toBe(0);
    });
  }

  it("a data sheet is still sent alone", async () => {
    const buf = official(1);
    const wb = await load(await ExcelEngine.exportBlankTemplate(buf, [named(await parse(buf), "SS PhD Data")], [buf]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["SS PhD Data"]);
  });

  it("can be uploaded again with its typed box filled", async () => {
    const buf = official(1);
    const cats = await parse(buf);
    const tlr = named(cats, "TLR Dashboard");
    const wb = await load(await ExcelEngine.exportBlankTemplate(buf, [tlr], [buf]));
    wb.worksheets[0].getCell("C27").value = 33;
    const check = await ExcelEngine.validateFullWorkbook(Buffer.from(await wb.xlsx.writeBuffer()), "T", "super_admin", null, null, [], cats);
    const filled = check.sheetResults.filter((s) => s.addedCount > 0).map((s) => s.sheetName);
    expect(filled).toEqual(["TLR Dashboard"]);
  });
});

describe("Which sheets to fill", () => {
  const expected: Record<number, Record<string, string[]>> = {
    1: {
      "FSR Denominator_Locked": ["SS UG-PG Data", "SS PhD Data"],
      "TLR Dashboard": ["SS UG-PG Data", "SS PhD Data", "Faculty Master", "FRU Data"],
    },
    2: { "RP Summary": ["FRQ Faculty Base", "Publications PU", "Retractions", "Quality QP", "Patents IPR", "Research Funding", "Consultancy"] },
    3: { "GO Summary": ["GPH Placement Higher Studies", "GUE Exam Results", "GMS Median Salary", "GPHD PhD Graduates"] },
    4: { "OI Summary": ["RD Student Origin", "WD Student Gender", "WD Faculty Leadership", "ESCS Fee Reimbursement", "PCS Facilities Checklist"] },
    5: { "PR Summary": ["Stakeholder Universe", "Employer Professional Contacts", "Academic Peer Contacts", "Survey Readiness Evidence"] },
  };
  for (const [n, sheets] of Object.entries(expected)) {
    it(`official workbook ${n}`, async () => {
      const cats = await parse(official(Number(n)));
      expect(cats.filter(isCalculationSheet).map((c) => c.name)).toEqual(Object.keys(sheets));
      for (const [name, fill] of Object.entries(sheets)) {
        expect(sheetsToFill(named(cats, name), cats).map((s) => s.name).sort(), name).toEqual([...fill].sort());
      }
    });
  }

  it("names the sheets a person cannot open, without listing hidden calculation sheets", async () => {
    const tlr = named(await parse(official(1)), "TLR Dashboard");
    const list = sheetsToFill(tlr, [tlr]);
    expect(list.every((s) => !s.category)).toBe(true);
    expect(list.map((s) => s.name).sort()).toEqual(["FRU Data", "Faculty Master", "SS PhD Data", "SS UG-PG Data"]);
  });
});
