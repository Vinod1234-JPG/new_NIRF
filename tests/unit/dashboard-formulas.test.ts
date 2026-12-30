import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { SafeExcelEvaluator } from "@/formula-engine/excel-evaluator";

const h = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, role: "super_admin" }));
const fakeClient = vi.hoisted(() => () => ({
  from: (table: string) => {
    let single = false;
    let first = 0;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "not", "contains", "order", "limit"]) q[m] = () => q;
    q.range = (a: number) => { first = a; return q; };
    q.single = q.maybeSingle = () => { single = true; return q; };
    q.then = (ok: (v: unknown) => unknown) => {
      const rows = first > 0 ? [] : h.tables[table] || [];
      return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null, count: rows.length }).then(ok);
    };
    return q;
  },
}));
vi.mock("@/features/portal/server", () => ({
  identity: async () => ({
    client: fakeClient(),
    membership: { user_id: "u", full_name: "u", role: h.role, department_id: null, is_active: true },
    backendConfigured: true,
    error: null,
  }),
  sameOrigin: () => true,
  withAdminPowers: (m: { role: string }) => ({ ...m, actualRole: m.role }),
  readClientFor: (_m: unknown, c: unknown) => c,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => fakeClient() }));

import { GET } from "@/app/api/portal/route";
import { invalidateCustomModulesSnapshotCache } from "@/features/portal/custom-modules-server";

type Row = Record<string, string | number>;
const FORMULAS: Record<string, string> = {
  Total: "SUM(Grants!C2:C10)",
  SumIf: 'SUMIF(Grants!B2:B10,"Yes",Grants!C2:C10)',
  SumIfs: 'SUMIFS(Grants!C2:C10,Grants!B2:B10,"Yes")',
  CountIfs: 'COUNTIFS(Grants!B2:B10,"Yes",Grants!C2:C10,">=50")',
  Median: 'MEDIANIFS(Grants!C2:C10,Grants!B2:B10,"Yes")',
  Titles: "COUNTA(Grants!A2:A10)",
  FirstAmount: "Grants!C2",
  FirstScore: "Grants!D2",
};
const book = async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Grants").addRow(["Project Title", "Status", "Amount", "Score"]);
  const s = wb.addWorksheet("Summary");
  s.addRow(["Metric", "Value"]);
  for (const [label, formula] of Object.entries(FORMULAS)) s.addRow([label, { formula }]);
  return ExcelEngine.parseUploadedExcelModule(Buffer.from(await wb.xlsx.writeBuffer()), {
    moduleCode: "T", moduleName: "T", filename: "t.xlsx",
  });
};
const results = (list: Array<{ label: string; value: unknown }>) =>
  Object.fromEntries(list.filter((r) => r.label in FORMULAS).map((r) => [r.label, r.value]));
const evaluate = async (rows: Row[]) => {
  const { categories } = await book();
  const id = categories.find((c) => c.name === "Grants")!.id;
  return results(SafeExcelEvaluator.evaluateModule("T", categories, { [id]: rows }).formulaResults);
};
const cse = (r: Row): Row => ({ __department: "CSE", ...r });
const ece = (r: Row): Row => ({ __department: "ECE", ...r });
const CSE_ROWS = [
  cse({ A: "P1", B: "Yes", C: 100, D: 4, __sourceRow: 2 }),
  cse({ A: "P2", C: 50, __sourceRow: 3 }), // blank Status
  cse({ A: "P3", B: "Yes", C: 10, __sourceRow: 4 }),
  cse({ A: "P4", B: "No", C: 5, __sourceRow: 5 }),
];

describe("Dashboard formulas", () => {
  it("keeps ranges side by side when a cell is blank", async () => {
    expect(await evaluate(CSE_ROWS)).toMatchObject({
      Total: 165, SumIf: 110, SumIfs: 110, CountIfs: 1, Median: 55, Titles: 4,
    });
  });

  it("counts every department, even with the same Excel row numbers", async () => {
    const rows = [
      ...CSE_ROWS,
      ece({ A: "E1", B: "Yes", C: 1000, D: 5, __sourceRow: 2 }),
      ece({ A: "E2", B: "Yes", C: 2000, __sourceRow: 3 }),
    ];
    const all = await evaluate(rows);
    expect(all).toMatchObject({ Total: 3165, SumIf: 3110, SumIfs: 3110, CountIfs: 3, Titles: 6 });
    const asText = rows.map((r) => ({ ...r, C: String(r.C) }));
    expect(await evaluate(asText)).toMatchObject({ Total: 3165, SumIfs: 3110, FirstAmount: 1100 });
    // One cell: amounts of the departments add up; scores do not.
    expect(all).toMatchObject({ FirstAmount: 1100, FirstScore: 4 });
  });

  it("counts rows typed in the portal next to imported rows, even when the formula's area is full", async () => {
    expect(await evaluate([...CSE_ROWS, cse({ A: "H1", B: "Yes", C: 300 })])).toMatchObject({
      Total: 465, SumIfs: 410, CountIfs: 2, Titles: 5,
    });
    const full = Array.from({ length: 9 }, (_, i) => cse({ A: `P${i}`, B: "Yes", C: 10, __sourceRow: i + 2 }));
    expect(await evaluate([...full, cse({ A: "H1", B: "Yes", C: 1 }), cse({ A: "H2", B: "No", C: 2 })])).toMatchObject({
      Total: 93, SumIfs: 91, Titles: 11,
    });
  });

  it("counts typed-only rows of several departments", async () => {
    const typed = (d: typeof cse) => Array.from({ length: 9 }, (_, i) => d({ A: `R${i}`, B: "Yes", C: 1 }));
    expect(await evaluate([...typed(cse), ...typed(ece)])).toMatchObject({ Total: 18, SumIfs: 18, Titles: 18 });
  });
});

describe("FRU score", () => {
  const fru = async (bc: number | null, bo: number | null) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("FRU Data");
    ws.getRow(4).values = ["Financial Year", "Capital Expenditure", "Remarks"];
    ws.getRow(5).values = ["Previous FY 1", 2000, "ok"];
    ws.getRow(6).values = ["Previous FY 2", 4000, "ok"];
    ws.getRow(9).values = ["BC – Average", { formula: "AVERAGE(B5:B6)", result: 3000 }];
    ws.getRow(13).values = ["f(BC) – official normalized value", bc];
    ws.getRow(14).values = ["f(BO) – official normalized value", bo];
    ws.getRow(15).values = ["FRU = 7.5 × f(BC) + 22.5 × f(BO)", { formula: 'IF(OR(B13="",B14=""),"",7.5*B13+22.5*B14)' }];
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const { categories } = await ExcelEngine.parseUploadedExcelModule(buf, { moduleCode: "T", moduleName: "T", filename: "t.xlsx" });
    const check = await ExcelEngine.validateFullWorkbook(buf, "T", "super_admin", null, null, [], categories);
    const rows = check.sheetResults[0].previewRows.map((r) => ({ ...r.values, __sourceRow: r.rowIndex }) as Row);
    return { buf, categories, rows, report: SafeExcelEvaluator.evaluateModule("T", categories, { [categories[0].id]: rows }) };
  };
  const cell = (r: Awaited<ReturnType<typeof fru>>, c: string) => r.report.formulaResults.find((f) => f.cell === c)?.value;

  it("calculates once the two official values are filled in", async () => {
    const r = await fru(0.8, 0.6);
    expect(cell(r, "B15")).toBeCloseTo(19.5, 10);
    expect(cell(r, "B9")).toBe(3000);
    // The official values do not count as expenditure.
    expect(r.report.sheetRollups[0].columnTotals.find((t) => t.key === "B")).toMatchObject({ total: 6000, average: 3000 });
  });

  it("stays empty, and imports no extra rows, until they are", async () => {
    const r = await fru(null, null);
    expect(r.rows.some((x) => String(x.A).startsWith("f("))).toBe(false);
    expect(cell(r, "B15") || "").toBe("");
  });

  it("puts the official values back on their own lines in the download", async () => {
    const r = await fru(0.8, 0.6);
    const out = new ExcelJS.Workbook();
    const plain = r.rows.map(({ __sourceRow: _s, ...v }) => v as Row);
    await out.xlsx.load((await ExcelEngine.exportFromOfficialTemplate(
      (await fru(null, null)).buf, "T", { [r.categories[0].id]: plain }, r.categories, { clearExistingDataRows: true }
    )) as unknown as ArrayBuffer);
    const ws = out.worksheets[0];
    expect([ws.getCell("B5").value, ws.getCell("B6").value]).toEqual([2000, 4000]);
    expect([ws.getCell("B13").value, ws.getCell("B14").value]).toEqual([0.8, 0.6]);
    expect((ws.getCell("B15").value as { result?: number }).result).toBeCloseTo(19.5, 10);
  });
});

describe("Dashboard route", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://formula-test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key-dashboard-formulas";
    invalidateCustomModulesSnapshotCache();
  });

  it("adds up departments that uploaded files with the same row numbers", async () => {
    const { module: mod, categories } = await book();
    const id = categories.find((c) => c.name === "Grants")!.id;
    const rec = (n: number, department_id: string, C: number) => ({
      id: `r${n}`, category_id: id, department_id, values: { A: `P${n}`, B: "Yes", C }, source_row: 2, created_at: "2026-01-01",
    });
    h.tables = {
      nirf_config: [{ id: 1, value: { kind: "custom_modules", modules: [mod], categories } }],
      nirf_records: [rec(1, "cse", 100), rec(2, "ece", 1000), rec(3, "mech", 5)],
      nirf_departments: [],
    };
    const res = await GET(new Request("http://localhost/api/portal?action=module_eval&module=T"));
    expect(res.status).toBe(200);
    expect(results((await res.json()).report.formulaResults)).toMatchObject({ Total: 1105, SumIfs: 1105, CountIfs: 2 });
  });
});
