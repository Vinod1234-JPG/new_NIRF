import { beforeAll, describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import ExcelJS from "exceljs";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { SafeExcelEvaluator } from "@/formula-engine/excel-evaluator";
import { correctFormula, correctTemplateColumns } from "@/formula-engine/template-corrections";
import { recordSchema, type Category } from "@/features/portal/model";

type Row = Record<string, string | number>;
const DIR = "src/templates/excels";
const plain = (cell: ExcelJS.Cell) => (cell.formula ? cell.result : cell.value);
const load = async (buf: Buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
};
const mods: Record<string, Category[]> = {};
const files: Record<string, string> = {};

beforeAll(async () => {
  for (const f of fs.readdirSync(DIR)) {
    const code = ["", "TLR", "RP", "GO", "OI", "PR"][Number(f[0])];
    files[code] = path.join(DIR, f);
    const parsed = await ExcelEngine.parseUploadedExcelModule(fs.readFileSync(files[code]), {
      moduleCode: code, moduleName: code, filename: f,
    });
    mods[code] = correctTemplateColumns(parsed.categories);
  }
}, 60_000);

const run = (code: string, data: Record<string, Row[]>) => {
  const byId: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(data)) {
    byId[mods[code].find((c) => c.name.startsWith(name))!.id] = rows;
  }
  const { formulaResults } = SafeExcelEvaluator.evaluateModule(code, mods[code], byId);
  return (sheet: string, cell: string) => formulaResults.find((r) => r.sheet === sheet && r.cell === cell)!;
};

describe("Mistakes in the official template formulas", () => {
  it("no official workbook has a formula that refers to itself any more", () => {
    for (const code of Object.keys(mods)) {
      const report = SafeExcelEvaluator.evaluateModule(code, mods[code], {});
      expect(report.formulaResults.filter((r) => r.status === "QUARANTINED_DEFECT"), code).toEqual([]);
    }
  });

  it("GO: average Ph.D. graduates is the three-year count divided by three", () => {
    const at = run("GO", { "GPHD PhD": [{ D: "a", I: "Yes" }, { D: "b", I: "Yes" }, { D: "c", I: "Yes" }, { D: "d", I: "No" }] });
    expect(at("GO Summary", "C16").value).toBe(3);
    expect(at("GO Summary", "C17")).toMatchObject({ value: 1, status: "CALCULATED" });
    expect(at("GO Summary", "C17").note).toContain("three years");
  });

  it("GO: the total adds up once both official scores are typed", () => {
    const at = run("GO", {
      "GPH Placement": [{ F: 100, G: 50, I: 10 }],
      "GUE Exam": [{ F: 100, G: 80 }],
      "GO Summary": [{ C: 20, __sourceRow: 18 }, { C: 10, __sourceRow: 19 }],
    });
    expect(at("GO Summary", "C20").value).toBe(24 + 15 + 20 + 10);
  });

  it("GO: a median with no counted salary says so, and is calculated once there is one", () => {
    expect(run("GO", { "GMS Median": [{ F: "u1", H: 500000 }] })("GO Summary", "C15")).toMatchObject({
      value: null, status: "PENDING_INPUTS", note: expect.stringContaining("No row is counted yet"),
    });
    const at = run("GO", { "GMS Median": [{ H: 400000, J: "Yes" }, { H: 600000, J: "Yes" }, { H: 9, J: "No" }] });
    expect(at("GO Summary", "C15").value).toBe(500000);
  });

  it("RP: funding and consultancy per faculty use the amounts received and FRQ", () => {
    const at = run("RP", {
      "FRQ Faculty": [{ A: "2023-24", B: 600, D: 28 }],
      "Research Funding": [{ I: 1200000 }],
      Consultancy: [{ H: 240000 }],
    });
    expect(at("RP Summary", "C16").value).toBe(1200000 / 3 / 40);
    expect(at("RP Summary", "C18").value).toBe(240000 / 3 / 40);
  });

  it("TLR: the FSR score in the total is the score, not the number of students", () => {
    const at = run("TLR", {
      "SS UG-PG": [{ H: 300, I: 900 }],
      "Faculty Master": Array.from({ length: 13 }, () => ({ R: "Yes" })),
    });
    expect(at("TLR Dashboard", "C10").value).toBeCloseTo(19.5);
    expect(at("TLR Dashboard", "C30").value).toBeCloseTo(19.5);
  });

  it("OI: WD score adds the two component scores, each at most 15, and the total adds the right rows", () => {
    const women = (n: number, of: number, key: string, id: string): Row[] =>
      Array.from({ length: of }, (_, i) => ({ [id]: `x${i}`, E: "Yes", [key]: i < n ? "Woman" : "Man" }));
    const data = {
      "WD Student": women(25, 100, "F", "A"),
      "WD Faculty": women(9, 10, "D", "A"),
      "OI Summary": [{ C: 20, __sourceRow: 8 }, { C: 5, __sourceRow: 15 }, { C: 10, __sourceRow: 18 }],
    };
    const at = run("OI", data);
    expect(at("OI Summary", "B11").value).toBe(7.5);
    expect(at("OI Summary", "B12").value).toBe(15);
    expect(at("OI Summary", "B13").value).toBe(22.5);
    expect(at("OI Summary", "C19").value).toBe(20 + 22.5 + 5 + 10);
    expect(at("OI Summary", "C20").value).toBeCloseTo(5.75);
  });

  it("OI: students below row 504 are counted for the fee reimbursement", () => {
    const rows = Array.from({ length: 800 }, (_, i) => ({ B: "B.E. CSE", G: "Institution-funded", H: i < 80 ? "Yes" : "No", __sourceRow: 804 - i }));
    const at = run("OI", { "ESCS Fee": rows });
    expect(at("ESCS Fee Reimbursement", "M5").value).toBe(800);
    expect(at("OI Summary", "B14").value).toBe(10);
  });

  it("leaves a formula alone when the template owner has corrected it, or it is another sheet's", () => {
    const spec = { cell: "C17", sheet: "GO Summary", expression: "C16/3" };
    expect(correctFormula(spec, "GO Summary")).toBe(spec);
    const other = { cell: "C17", sheet: "Costs", expression: "C17/3" };
    expect(correctFormula(other, "Costs")).toBe(other);
  });
});

describe("FRQ Faculty Base", () => {
  const frq = () => mods.RP.find((c) => c.name === "FRQ Faculty Base")!;

  it("lets people fill students and available faculty, and calculates the other two", () => {
    expect(frq().fields.filter((f) => f.computed).map((f) => f.key)).toEqual(["C", "E"]);
    expect(recordSchema(frq()).safeParse({ A: "2023-24", B: 600, D: 28 }).success).toBe(true);
    expect(correctTemplateColumns([frq()])[0]).toEqual(frq());
  });

  it("keeps an FRQ that was typed before, until students or faculty are filled", () => {
    const spec = frq().formulaSpecs!.find((s) => s.fieldKey === "E")!;
    expect(SafeExcelEvaluator.rowColumnValue(spec, { A: "2023-24", E: 41 }, "E")).toBe(41);
    expect(SafeExcelEvaluator.rowColumnValue(spec, { A: "2023-24", B: 750, E: 41 }, "E")).toBe(50);
    expect(recordSchema(frq()).safeParse({ A: "2023-24", B: 750, E: 41 }).success).toBe(true);
    const at = run("RP", { "FRQ Faculty": [{ A: "2023-24", E: 40 }], "Research Funding": [{ I: 1200000 }] });
    expect(at("RP Summary", "C16").value).toBe(10000);
  });

  it("writes the entered values to the export and does not import the misplaced formulas", async () => {
    const rows = [{ A: "2023-24", B: 600, D: 28 }, { A: "2024-25", B: 300, D: 28 }];
    const buf = await ExcelEngine.exportFromOfficialTemplate(
      fs.readFileSync(files.RP), "RP", { [frq().id]: rows }, mods.RP, { clearExistingDataRows: true }
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("FRQ Faculty Base")!;
    expect(["A5", "B5", "C5", "D5", "E5", "B6", "E6"].map((c) => plain(ws.getCell(c)))).toEqual([
      "2023-24", 600, 40, 28, 40, 300, 28,
    ]);
    const again = await ExcelEngine.validateImport(buf, "RP", null, frq().id, null, mods.RP);
    expect(again.previewRows.map((r) => [r.values.A, r.values.B, r.values.D]).slice(0, 2)).toEqual([
      ["2023-24", 600, 28], ["2024-25", 300, 28],
    ]);
    // The template itself: columns B and D of its first rows hold only the misplaced formulas.
    const blank = await ExcelEngine.validateImport(fs.readFileSync(files.RP), "RP", null, frq().id, null, mods.RP);
    expect(blank.previewRows.every((r) => r.values.B === undefined && r.values.D === undefined)).toBe(true);
    const original = new ExcelJS.Workbook();
    await original.xlsx.load(fs.readFileSync(files.RP) as unknown as ArrayBuffer);
    expect(original.getWorksheet("RP Summary")!.getCell("C16").formula).toContain("C16/3");
  });
});

describe("Formulas in the Excel files people download", () => {
  const idOf = (code: string, name: string) => mods[code].find((c) => c.name.startsWith(name))!.id;
  const download = async (code: string, data: Record<string, Row[]>) =>
    load(await ExcelEngine.exportFromOfficialTemplate(
      fs.readFileSync(files[code]), code,
      Object.fromEntries(Object.entries(data).map(([name, rows]) => [idOf(code, name), rows])),
      mods[code], { clearExistingDataRows: true }
    ));
  const blank = async (code: string, name: string) => {
    const buf = fs.readFileSync(files[code]);
    return load(await ExcelEngine.exportBlankTemplate(buf, [mods[code].find((c) => c.id === idOf(code, name))!], [buf]));
  };

  it("have no formula that refers to itself, filled or blank, in any module", async () => {
    for (const code of Object.keys(mods)) {
      const books = [await download(code, {})];
      for (const c of mods[code].filter((x) => x.view === "mixed")) books.push(await blank(code, c.name));
      for (const wb of books) for (const ws of wb.worksheets) {
        ws.eachRow((row) => row.eachCell((cell) => {
          const own = (cell.formula || "").replace(/"[^"]*"/g, "").replace(/('[^']+'|[A-Za-z_]\w*)![$A-Z\d:]+/g, "");
          expect(new RegExp(`(^|[^A-Z$\\d])\\$?${cell.address.replace(/(\d+)/, "\\$?$1")}(?!\\d)`).test(own), `${code} ${ws.name} ${cell.address} =${cell.formula}`).toBe(false);
          expect(cell.formula || "").not.toContain("MEDIANIFS");
        }));
      }
    }
  }, 60_000);

  it("GO: show the portal's results", async () => {
    const data = {
      "GUE Exam": [{ F: 100, G: 60 }, { F: 50, G: 40 }],
      "GMS Median": [{ H: 400000, J: "Yes" }, { H: 600000, J: "Yes" }, { H: 900000, J: "No" }],
      "GPHD PhD": [{ D: "a", I: "Yes" }, { D: "b", I: "Yes" }, { D: "c", I: "Yes" }],
    };
    const ws = (await download("GO", data)).getWorksheet("GO Summary")!;
    const at = run("GO", data);
    for (const [cell, value] of [["C13", 70], ["C15", 500000], ["C17", 1]] as const) {
      expect(ws.getCell(cell).result, cell).toBe(value);
      expect(at("GO Summary", cell).value, cell).toBe(value);
    }
    expect(ws.getCell("C15").value).toMatchObject({ shareType: "array", ref: "C15" });
    expect(ws.getCell("C15").formula).toContain("MEDIAN(IF(");
  });

  it("TLR: totals read every row of the data sheets", async () => {
    const data = {
      "SS PhD": Array.from({ length: 50 }, (_, i) => ({ C: `s${i}`, I: i < 45 ? "Yes" : "No" })),
      "SS UG-PG": Array.from({ length: 30 }, () => ({ C: "x", H: 10, I: 20 })),
    };
    const wb = await download("TLR", data);
    expect(wb.getWorksheet("TLR Dashboard")!.getCell("C7").result).toBe(45);
    expect(wb.getWorksheet("TLR Dashboard")!.getCell("C5").result).toBe(300);
    expect(wb.getWorksheet("FSR Denominator_Locked")!.getCell("B7").result).toBe(345);
    expect(wb.getWorksheet("TLR Dashboard")!.getCell("C30").formula).toBe("C10");
  });

  it("a blank FRQ sheet has its formulas in the right columns, and can be filled and imported", async () => {
    const wb = await blank("RP", "FRQ Faculty");
    const ws = wb.getWorksheet("FRQ Faculty Base")!;
    expect(["B5", "C5", "D5", "E5", "C6"].map((c) => ws.getCell(c).formula || null)).toEqual([
      null, "IFERROR(B5/15,0)", null, "MAX(IFERROR(B5/15,0),D5)", "IFERROR(B6/15,0)",
    ]);
    ws.getCell("A5").value = "2023-24";
    ws.getCell("B5").value = 600;
    ws.getCell("D5").value = 28;
    const filled = Buffer.from(await wb.xlsx.writeBuffer());
    const result = await ExcelEngine.validateImport(filled, "RP", null, frqId(), null, mods.RP);
    expect(result.previewRows[0].values).toMatchObject({ A: "2023-24", B: 600, D: 28 });
  });
  const frqId = () => idOf("RP", "FRQ Faculty");

  it("a downloaded workbook that is uploaded as the new template calculates the same", async () => {
    for (const code of Object.keys(mods)) {
      const buf = Buffer.from(await (await download(code, {})).xlsx.writeBuffer());
      const parsed = await ExcelEngine.parseUploadedExcelModule(buf, { moduleCode: code, moduleName: code, filename: `${code}.xlsx` });
      const again = correctTemplateColumns(parsed.categories);
      const rows = (cats: Category[]) => Object.fromEntries(cats.filter((c) => c.view === "records").map((c) => [c.id,
        Array.from({ length: 12 }, (_, i) => Object.fromEntries(c.fields.filter((f) => !f.computed).map((f) => [
          f.key, /yes\/no/i.test(f.label) ? (i % 3 ? "Yes" : "No") : (i + 3) * 7,
        ]))),
      ]));
      const results = (cats: Category[]) => SafeExcelEvaluator.evaluateModule(code, cats, rows(cats)).formulaResults
        .filter((r) => /summary|dashboard|denominator/i.test(r.sheet)).map((r) => [r.sheet, r.cell, r.value]);
      expect(results(again), code).toEqual(results(mods[code]));
    }
  }, 60_000);

  it("leave the official workbooks as they are", async () => {
    const wb = await load(fs.readFileSync(files.GO));
    expect(wb.getWorksheet("GO Summary")!.getCell("C17").formula).toBe("C17/3");
  });
});
