import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import type { Category } from "@/features/portal/model";

/** Faculty and Coordinator templates are always blank (owner decision 2026-12-30). */
const CSE = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({
  member: {} as Record<string, unknown>,
  tables: {} as Record<string, unknown[]>,
  template: null as Buffer | null,
}));
const client = vi.hoisted(() => () => {
  const from = (table: string) => {
    let single = false;
    let first = 0;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "not", "contains", "order", "limit", "insert"]) q[m] = () => q;
    q.range = (a: number) => { first = a; return q; };
    q.single = q.maybeSingle = () => { single = true; return q; };
    q.then = (ok: (v: unknown) => unknown) => {
      const rows = first > 0 ? [] : h.tables[table] || [];
      return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null, count: rows.length }).then(ok);
    };
    return q;
  };
  return {
    from,
    storage: { from: () => ({ download: async () => ({ data: new Blob([new Uint8Array(h.template!)]) }) }) },
  };
});
vi.mock("@/features/portal/server", () => ({
  identity: async () => ({ client: client(), membership: h.member, backendConfigured: true, error: null }),
  sameOrigin: () => true,
  withAdminPowers: (m: { role: string }) => ({ ...m, actualRole: m.role }),
  readClientFor: (_m: unknown, c: unknown) => c,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => client() }));

import { POST } from "@/app/api/portal/workbook/route";
import { invalidateCustomModulesSnapshotCache } from "@/features/portal/custom-modules-server";

const OFFICIAL_DIR = path.resolve(process.cwd(), "src/templates/excels");
const isFormula = (v: unknown) => Boolean(v && typeof v === "object" && ("formula" in v || "sharedFormula" in v));
const load = async (b: Buffer | ArrayBuffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(b as ArrayBuffer);
  return wb;
};
const parse = (b: Buffer) =>
  ExcelEngine.parseUploadedExcelModule(b, { moduleCode: "T", moduleName: "T", filename: "t.xlsx" });
/** Everything readable in a workbook, including formula results and comments. */
const contents = (wb: ExcelJS.Workbook) =>
  JSON.stringify(wb.worksheets.map((ws) => {
    const cells: unknown[] = [];
    ws.eachRow((r) => r.eachCell((c) => cells.push([c.address, c.value, c.note])));
    return cells;
  }));

const list = async (change: (ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook) => void = () => {}) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Publications");
  ws.addRow(["Faculty Name", "Paper Title", "Amount", "Remarks"]);
  for (let i = 0; i < 8; i++) ws.addRow([`SECRET person ${i}`, `SECRET paper ${i}`, 987654, "SECRET ok"]);
  change(ws, wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const blank = async (buf: Buffer, index = 0) =>
  load(await ExcelEngine.exportBlankTemplate(buf, [(await parse(buf)).categories[index]]));
const expectNoData = (wb: ExcelJS.Workbook) => expect(contents(wb)).not.toMatch(/SECRET|987654/);

describe("Blank template: typed data never survives", () => {
  it.each<[string, (ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook) => void]>([
    ["plain list", () => {}],
    ["total row in the middle", (ws) => {
      ws.getCell("A4").value = "Total";
      ws.getCell("C4").value = { formula: "SUM(C2:C3)", result: 1975308 };
    }],
    ["running total on every row", (ws) => {
      for (let r = 2; r <= 9; r++) ws.getCell(`D${r}`).value = { formula: `SUM($C$2:C${r})`, result: 987654 };
    }],
    ["row starting with Important", (ws) => { ws.getCell("A3").value = "Important SECRET Award"; }],
    ["summary sheet name", (ws) => {
      ws.name = "Faculty Summary";
      ws.getCell("C12").value = { formula: "SUM(C2:C9)", result: 987654 };
    }],
    ["instructions sheet name", (ws) => { ws.name = "Instructions Data"; }],
    ["typed formula, link, rich text and comment", (ws) => {
      ws.getCell("C2").value = { formula: "987654*1", result: 987654 };
      ws.getCell("B2").value = { text: "SECRET link", hyperlink: "https://example.com/SECRET" };
      ws.getCell("B3").value = { richText: [{ text: "SECRET rich" }] };
      ws.getCell("A2").note = "SECRET comment";
    }],
    ["another sheet feeding a formula", (ws, wb) => {
      wb.addWorksheet("Other").addRows([["Item", "Value", "Note"], ["SECRET", 987654, "SECRET"]]);
      ws.getCell("E1").value = "Linked";
      ws.getCell("E2").value = { formula: "Other!B2", result: 987654 };
    }],
  ])("%s", async (_name, change) => {
    const wb = await blank(await list(change));
    expectNoData(wb);
    // Only an empty hidden sheet may come along, so that a formula reading it does not show #REF!.
    for (const ws of wb.worksheets.slice(1)) expect([ws.state, ws.actualRowCount]).toEqual(["hidden", 0]);
    expect(wb.worksheets[0].getCell("A1").value).toBe("Faculty Name");
    expect(wb.worksheets[0].getCell("D1").value).toBe("Remarks");
  });

  it("keeps format, dropdowns, formulas and total labels", async () => {
    const buf = await list((ws) => {
      ws.getCell("C2").numFmt = "#,##0.00";
      ws.getCell("D2").dataValidation = { type: "list", allowBlank: true, formulae: ['"Yes,No"'] };
      ws.getCell("E1").value = "Tax";
      for (let r = 2; r <= 9; r++) ws.getCell(`E${r}`).value = { formula: `C${r}*0.1`, result: 98765.4 };
      ws.getCell("A10").value = "Grand Total";
      ws.getCell("C10").value = { formula: "SUM(C2:C9)", result: 7901232 };
    });
    const wb = await blank(buf);
    const ws = wb.worksheets[0];
    expectNoData(wb);
    expect(ws.getCell("C2").numFmt).toBe("#,##0.00");
    expect(ws.getCell("D2").dataValidation.formulae).toEqual(['"Yes,No"']);
    expect(ws.getCell("E5").formula).toBe("C5*0.1");
    expect(ws.getCell("A10").value).toBe("Grand Total");
    expect(ws.getCell("C10").formula).toBe("SUM(C2:C9)");
  });

  it("keeps the line labels of a summary form but not its typed numbers", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Dept Summary");
    ws.addRow(["Metric", "Value", "Remarks"]);
    ws.addRow(["Total papers", { formula: "COUNTA(Data!A2:A50)" }, "SECRET"]);
    ws.addRow(["Total amount", { formula: "SUM(Data!B2:B50)" }, null]);
    ws.addRow(["Average amount", { formula: "AVERAGE(Data!B2:B50)" }, null]);
    ws.addRow(["Sanctioned intake", 987654, null]);
    wb.addWorksheet("Data").addRows([["Paper", "Amount"], ["SECRET", 987654]]);
    const out = await blank(Buffer.from(await wb.xlsx.writeBuffer()));
    expectNoData(out);
    expect([2, 3, 4, 5].map((r) => out.worksheets[0].getCell(`A${r}`).value)).toEqual([
      "Total papers", "Total amount", "Average amount", "Sanctioned intake",
    ]);
  });

  it("fails instead of sending the whole workbook when the worksheet is missing", async () => {
    const buf = await list();
    const cat = { ...(await parse(buf)).categories[0], name: "Renamed" } as Category;
    await expect(ExcelEngine.exportBlankTemplate(buf, [cat])).rejects.toThrow("not in the uploaded workbook");
  });
});

/** Cells of the official files that hold data, not labels. */
const REAL_VALUES: Record<string, string[]> = {
  "FRU Data": ["B5", "B6", "B7"],
  "TLR Dashboard": ["C27"],
  "FRQ Faculty Base": ["A5", "C5", "E5", "F5", "A6", "C6", "E6", "F6"],
  "Quality QP": ["B5", "B6", "B7"],
};

/** Formulas that are corrected in a downloaded copy (template-corrections.test.ts checks their results). */
const CORRECTED_FORMULAS: Record<string, string[]> = {
  "FSR Denominator_Locked": ["B5", "B6"],
  "TLR Dashboard": ["C5", "C6", "C7", "C30"],
  "FRQ Faculty Base": ["B5", "D5", "B6", "D6", "E7"],
  "Quality QP": ["B10"],
  "RP Summary": ["C16", "C18"],
  "GO Summary": ["C5", "C6", "C8", "C13", "C15", "C17"],
  "WD Student Gender": ["J8"],
  "WD Faculty Leadership": ["K8"],
  "ESCS Fee Reimbursement": ["M5", "M6"],
  "OI Summary": ["B13", "C19", "C20"],
};

describe("Blank template: official workbooks", () => {
  it.each(fs.readdirSync(OFFICIAL_DIR).filter((f) => f.endsWith(".xlsx")))("%s", async (file) => {
    const original = fs.readFileSync(path.join(OFFICIAL_DIR, file));
    const { categories } = await parse(original);
    const source = await load(original);
    const filled = await load(original);
    for (const cat of categories) {
      const ws = filled.worksheets.find((w) => w.name.trim() === cat.name)!;
      for (let r = (cat.headerRow ?? 4) + 1; r <= (cat.headerRow ?? 4) + 15; r++) {
        for (let c = 1; c <= cat.fields.length; c++) {
          const cell = ws.getRow(r).getCell(c);
          if (!cell.isMerged && (cell.value === null || cell.value === undefined)) cell.value = c % 2 ? "SECRET" : 987654;
        }
      }
    }
    const buf = Buffer.from(await filled.xlsx.writeBuffer());
    for (const cat of (await parse(buf)).categories) {
      const out = await load(await ExcelEngine.exportBlankTemplate(buf, [cat], [original]));
      expect(contents(out), cat.name).not.toMatch(/SECRET|987654/);
      // The official files themselves hold a few real values; Faculty must not receive those either.
      expect(contents(out), cat.name).not.toMatch(/2500000|2483180|2075000|File A-1|Criteria- 4 file/);
      const lost: string[] = [];
      source.worksheets.find((w) => w.name.trim() === cat.name)!.eachRow((row) => row.eachCell((cell) => {
        const got = out.worksheets[0].getCell(cell.address);
        const same = isFormula(cell.value)
          ? got.formula === cell.formula
          : JSON.stringify(got.value) === JSON.stringify(cell.value);
        if (!same) lost.push(cell.address);
      }));
      expect(lost.sort(), cat.name).toEqual([...(REAL_VALUES[cat.name] || []), ...(CORRECTED_FORMULAS[cat.name] || [])].sort());
    }
  }, 30000);
});

describe("Download route", () => {
  let cat: Category;
  const download = async (role: string) => {
    h.member = { user_id: `${role}-id`, full_name: role, role, department_id: CSE, is_active: true };
    const body = new FormData();
    body.set("operation", "export");
    body.set("module", "T");
    if (role !== "department_admin") body.set("category", cat.id);
    return POST(new Request("http://localhost/api/portal/workbook", { method: "POST", body }));
  };

  beforeEach(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://blank-test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key-blank-template";
    invalidateCustomModulesSnapshotCache();
    h.template = await list((ws) => {
      ws.getCell("A4").value = "Total";
      ws.getCell("C4").value = { formula: "SUM(C2:C3)", result: 987654 };
    });
    const parsed = await parse(h.template);
    cat = parsed.categories[0];
    const mod = { ...parsed.module, departmentIds: [CSE], storageBucket: "b", storagePath: "t.xlsx" };
    h.tables = {
      nirf_config: [{ id: 1, value: { kind: "custom_modules", modules: [mod], categories: [cat] } }],
      nirf_assignments: [{ category_id: cat.id }],
      nirf_departments: [{ id: CSE, code: "CSE", name: "Computer Science" }],
      nirf_records: [{ id: "r1", category_id: cat.id, values: { A: "Saved record" }, source_row: 2 }],
    };
  });

  it.each(["faculty", "coordinator"])("gives %s a blank template", async (role) => {
    const res = await download(role);
    expect(res.status).toBe(200);
    const wb = await load(await res.arrayBuffer());
    expect(contents(wb)).not.toMatch(/SECRET|987654|Saved record/);
    expect(wb.worksheets[0].getCell("B1").value).toBe("Paper Title");
  });

  it("still gives an HOD the department's saved records", async () => {
    const res = await download("department_admin");
    expect(res.status).toBe(200);
    expect(contents(await load(await res.arrayBuffer()))).toContain("Saved record");
  });
});
