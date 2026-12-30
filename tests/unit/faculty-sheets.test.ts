import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

/**
 * Owner decisions 2026-12-30: Faculty see only the sheets they fill plus the calculated results, and
 * one sheet belongs to one Faculty member per department. Runs the real routes on an in-memory database.
 */
type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  member: {} as Row,
  template: null as Buffer | null,
  created: [] as string[],
  onInsert: null as null | ((table: string) => void),
}));
const client = vi.hoisted(() => () => ({
  from: (table: string) => {
    const rows = (h.tables[table] ||= []);
    const where: Array<(r: Row) => boolean> = [];
    let op = "select";
    let payload: Row[] = [];
    let single = false;
    let range: [number, number] | null = null;
    const q: Record<string, unknown> = {};
    const filter = (test: (r: Row, c: string, v: never) => boolean) => (c: string, v: never) => {
      where.push((r) => test(r, c, v));
      return q;
    };
    for (const m of ["select", "order", "limit", "not", "contains", "or"]) q[m] = () => q;
    q.eq = filter((r, c, v) => r[c] === v);
    q.neq = filter((r, c, v) => r[c] !== v);
    q.in = filter((r, c, v) => (v as unknown[]).includes(r[c]));
    q.is = filter((r, c) => r[c] === null || r[c] === undefined);
    q.range = (a: number, b: number) => { range = [a, b]; return q; };
    q.single = q.maybeSingle = () => { single = true; return q; };
    q.insert = (p: Row | Row[]) => { op = "insert"; payload = [p].flat(); return q; };
    q.delete = () => { op = "delete"; return q; };
    q.then = (ok: (v: unknown) => unknown) => {
      let hit = rows.filter((r) => where.every((w) => w(r)));
      if (op === "insert") { rows.push(...payload); hit = payload; h.onInsert?.(table); }
      if (op === "delete") hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
      if (range) hit = hit.slice(range[0], range[1] + 1);
      return Promise.resolve({ data: single ? hit[0] ?? null : structuredClone(hit), count: hit.length, error: null }).then(ok);
    };
    return q;
  },
  storage: { from: () => ({ download: async () => ({ data: h.template && new Blob([new Uint8Array(h.template)]) }) }) },
  auth: {
    admin: {
      createUser: async ({ email }: { email: string }) => { h.created.push(email); return { data: { user: { id: NEW_USER } }, error: null }; },
    },
  },
}));
const NEW_USER = vi.hoisted(() => "99999999-9999-4999-8999-999999999999");
vi.mock("@/features/portal/server", () => ({
  identity: async () => ({ client: client(), membership: h.member, backendConfigured: true, error: null }),
  sameOrigin: () => true,
  withAdminPowers: (m: { role: string }) => ({ ...m, actualRole: m.role }),
  readClientFor: (_m: unknown, c: unknown) => c,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => client() }));

import { GET, POST } from "@/app/api/portal/route";
import { POST as workbookPOST } from "@/app/api/portal/workbook/route";
import { POST as invitePOST } from "@/app/api/portal/invite/route";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { invalidateCustomModulesSnapshotCache } from "@/features/portal/custom-modules-server";
import { isCalculationSheet, sheetsToFill } from "@/features/portal/calculation-sheets";
import type { Category } from "@/features/portal/model";

const CSE = "11111111-1111-4111-8111-111111111111";
const ECE = "22222222-2222-4222-8222-222222222222";
const [COORD, ANU, RAVI, ECE_FAC] = ["a", "b", "c", "d"].map((x) => `${x.repeat(8)}-0000-4000-8000-000000000000`);
let categories: Category[];
let testNo = 0;
const id = (name: string) => categories.find((c) => c.name === name)!.id;
const people = () => [
  { user_id: COORD, full_name: "Coord", role: "coordinator", department_id: CSE, is_active: true },
  { user_id: ANU, full_name: "Anu", role: "faculty", department_id: CSE, is_active: true },
  { user_id: RAVI, full_name: "Ravi", role: "faculty", department_id: CSE, is_active: true },
  { user_id: ECE_FAC, full_name: "Esha", role: "faculty", department_id: ECE, is_active: true },
];
const as = (userId: string) => { h.member = people().find((p) => p.user_id === userId)!; };
const asHod = () => { h.member = { user_id: "hod", full_name: "Hod", role: "department_admin", department_id: CSE, is_active: true }; };
const sheetsOf = (userId: string) =>
  h.tables.nirf_assignments.filter((a) => a.user_id === userId).map((a) => a.category_id).sort();
const give = (userId: string, ...names: string[]) =>
  h.tables.nirf_assignments.push(...names.map((n) => ({ user_id: userId, category_id: id(n) })));
const get = (qs: string) => GET(new Request(`http://localhost/api/portal?${qs}`));
const post = async (handler: (r: Request) => Promise<Response>, body: unknown) => {
  const res = await handler(new Request("http://localhost/api", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
};
const save = (userId: string, names: string[]) =>
  post(POST, { action: "assignment.sync", data: { user_id: userId, category_ids: names.map(id) } });

beforeAll(async () => {
  const dir = path.join(process.cwd(), "src/templates/excels");
  h.template = fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith("1."))!));
});
beforeEach(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://faculty-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = `test-key-faculty-${++testNo}`;
  invalidateCustomModulesSnapshotCache();
  h.created = [];
  h.onInsert = null;
  const parsed = await ExcelEngine.parseUploadedExcelModule(h.template!, { moduleCode: "T", moduleName: "TLR", filename: "t.xlsx" });
  categories = parsed.categories.map((c) => ({ ...c, scope: "verified-department-and-category-assignment" }));
  const phd = (n: number, dept: string, who: string) =>
    Array.from({ length: n }, (_, i) => ({
      id: `${who}${i}`, category_id: id("SS PhD Data"), department_id: dept, source_row: 5 + i,
      values: { C: `${who} PRIVATE NAME`, I: "Yes" }, approval_stage: "pending_coordinator", deleted_at: null,
    }));
  h.tables = {
    nirf_config: [{ id: 1, value: { kind: "custom_modules", categories, modules: [
      { ...parsed.module, departmentIds: [CSE, ECE], storageBucket: "b", storagePath: "t.xlsx" },
    ] } }],
    nirf_departments: [{ id: CSE, code: "CSE", name: "Computer Science" }, { id: ECE, code: "ECE", name: "Electronics" }],
    nirf_cycles: [],
    nirf_memberships: people(),
    nirf_assignments: categories.map((c) => ({ user_id: COORD, category_id: c.id })),
    nirf_records: [...phd(20, CSE, "Scholar"), ...phd(7, ECE, "Other")],
    nirf_audit: [],
  };
});

describe("Faculty see only the sheets they fill", () => {
  it("leaves out the calculation sheets, also ones assigned earlier", async () => {
    give(ANU, "SS UG-PG Data", "FRU Data", "TLR Dashboard", "FSR Denominator_Locked");
    as(ANU);
    const seen = (await (await get("action=bootstrap")).json()).categories as Category[];
    expect(seen.map((c) => c.name).sort()).toEqual(["FRU Data", "SS UG-PG Data"]);
    expect((await get(`action=records&category=${id("TLR Dashboard")}`)).status).toBe(403);
    expect((await get(`action=records&category=${id("FRU Data")}`)).status).toBe(200);
    const body = new FormData();
    body.set("operation", "export");
    body.set("category", id("TLR Dashboard"));
    const res = await workbookPOST(new Request("http://localhost/api/portal/workbook", { method: "POST", body }));
    expect(res.status).toBe(403);
  });

  it("a Coordinator's browser recognises the calculation sheets although the formulas stay on the server", async () => {
    as(COORD);
    const seen = (await (await get("action=bootstrap")).json()).categories as Category[];
    expect(seen.filter(isCalculationSheet).map((c) => c.name).sort()).toEqual(["FSR Denominator_Locked", "TLR Dashboard"]);
    const tlr = seen.find((c) => c.name === "TLR Dashboard")!;
    expect(tlr.formulaSpecs).toEqual([]);
    expect(sheetsToFill(tlr, seen).map((s) => s.name).sort()).toEqual(["FRU Data", "Faculty Master", "SS PhD Data", "SS UG-PG Data"]);
  });
});

describe("Calculated results for Faculty", () => {
  beforeEach(() => { give(ANU, "SS UG-PG Data"); give(RAVI, "SS PhD Data"); as(ANU); });

  it("come from the whole department, without another person's sheet or another department", async () => {
    const { report } = await (await get("action=module_eval&module=T")).json();
    const cell = report.formulaResults.find((r: Row) => r.sheet === "TLR Dashboard" && r.cell === "C7");
    expect(cell.value).toBe(20);
    expect(report.sheetRollups.map((r: Row) => r.sheet)).not.toContain("SS PhD Data");
    expect(JSON.stringify(report)).not.toContain("PRIVATE NAME");
    const all = await (await get("action=evaluate_all")).json();
    expect(all.reports).toHaveLength(1);
  });

  it("can be downloaded as plain values, with only the calculated sheets", async () => {
    const res = await get("action=results_workbook&module=T");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("CSE_T_Results.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name).sort()).toEqual(["FSR Denominator_Locked", "TLR Dashboard"]);
    expect(wb.getWorksheet("TLR Dashboard")!.getCell("C7").value).toBe(20);
    const text = JSON.stringify(wb.worksheets.map((ws) => ws.getSheetValues()));
    expect(text).not.toMatch(/PRIVATE NAME|"formula"|sharedFormula|#REF!|#VALUE!/);
  });

  it("are not given for a module without an unlocked sheet, or to other roles by this link", async () => {
    expect((await get("action=results_workbook&module=OTHER")).status).toBe(403);
    as(ECE_FAC);
    expect((await get("action=results_workbook&module=T")).status).toBe(403);
    as(COORD);
    expect((await get("action=results_workbook&module=T")).status).toBe(403);
  });
});

describe("One sheet, one Faculty member", () => {
  it("refuses a sheet that a colleague has, and changes nothing", async () => {
    give(ANU, "SS PhD Data");
    give(RAVI, "FRU Data");
    for (const who of [() => as(COORD), asHod]) {
      who();
      const res = await save(RAVI, ["SS PhD Data", "SS UG-PG Data"]);
      expect(res.status).toBe(409);
      expect(res.json.error).toContain('"SS PhD Data" is already assigned to Anu');
      expect(sheetsOf(RAVI)).toEqual([id("FRU Data")]);
      expect(sheetsOf(ANU)).toEqual([id("SS PhD Data")]);
    }
  });

  it("allows it after it was taken from the first person, and in another department", async () => {
    give(ANU, "SS PhD Data");
    give(ECE_FAC, "FRU Data");
    as(COORD);
    expect((await save(ANU, [])).status).toBe(200);
    expect((await save(RAVI, ["SS PhD Data", "FRU Data"])).status).toBe(200);
    expect(sheetsOf(RAVI)).toEqual([id("SS PhD Data"), id("FRU Data")].sort());
    expect(sheetsOf(ECE_FAC)).toEqual([id("FRU Data")]);
    expect(h.tables.nirf_records).toHaveLength(27);
  });

  it("an earlier double assignment stays until somebody removes it", async () => {
    give(ANU, "SS PhD Data");
    give(RAVI, "SS PhD Data");
    as(COORD);
    expect((await save(RAVI, ["SS PhD Data", "FRU Data"])).status).toBe(200);
    expect((await save(RAVI, ["FRU Data"])).status).toBe(200);
    expect(sheetsOf(RAVI)).toEqual([id("FRU Data")]);
    expect(sheetsOf(ANU)).toEqual([id("SS PhD Data")]);
  });

  it("takes the new sheet back when two people save at the same moment", async () => {
    give(RAVI, "FRU Data");
    as(COORD);
    h.onInsert = (table) => {
      if (table !== "nirf_assignments") return;
      h.onInsert = null;
      give(ANU, "SS PhD Data");
    };
    expect((await save(RAVI, ["FRU Data", "SS PhD Data"])).status).toBe(409);
    expect(sheetsOf(RAVI)).toEqual([id("FRU Data")]);
  });

  it("a Coordinator cannot give a calculation sheet, nor remove a sheet that is not theirs to manage", async () => {
    h.tables.nirf_assignments = [{ user_id: COORD, category_id: id("SS PhD Data") }];
    give(RAVI, "FRU Data");
    as(COORD);
    expect((await save(RAVI, ["SS PhD Data", "TLR Dashboard"])).json).toMatchObject({ assignedCount: 1 });
    expect(sheetsOf(RAVI)).toEqual([id("SS PhD Data"), id("FRU Data")].sort());
  });

  it("several Coordinators may still share a sheet", async () => {
    const second = "eeeeeeee-0000-4000-8000-000000000000";
    h.tables.nirf_memberships.push({ user_id: second, full_name: "Second", role: "coordinator", department_id: CSE });
    asHod();
    expect((await save(second, ["SS PhD Data", "TLR Dashboard"])).status).toBe(200);
    expect(sheetsOf(second)).toHaveLength(2);
  });

  it("a new Faculty account is not created with a sheet that is already taken", async () => {
    give(ANU, "SS PhD Data");
    as(COORD);
    const invite = (names: string[], email: string) =>
      post(invitePOST, { name: "New Person", email, role: "faculty", department: CSE, password: "Test-pass-123", categoryIds: names.map(id) });
    const refused = await invite(["SS PhD Data"], "one@mitmysore.in");
    expect(refused.status).toBe(409);
    expect(refused.json.error).toContain("Anu");
    expect(h.created).toEqual([]);
    const ok = await invite(["FRU Data", "TLR Dashboard"], "two@mitmysore.in");
    expect(ok.json).toMatchObject({ ok: true, autoUnlockedCount: 1 });
    expect(sheetsOf(NEW_USER)).toEqual([id("FRU Data")]);
  });
});
