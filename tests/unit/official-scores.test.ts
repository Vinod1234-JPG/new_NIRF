import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

/** Owner decision 2027-01-01: official NIRF scores are typed into fixed boxes on the summary pages. */
type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, member: {} as Row, next: 0 }));
const client = vi.hoisted(() => () => ({
  from: (table: string) => {
    const rows = (h.tables[table] ||= []);
    const where: Array<(r: Row) => boolean> = [];
    let op = "select";
    let payload: Row = {};
    let single = false;
    let range: [number, number] | null = null;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "limit", "contains", "or", "gte"]) q[m] = () => q;
    q.eq = (c: string, v: unknown) => { where.push((r) => r[c] === v); return q; };
    q.in = (c: string, v: unknown[]) => { where.push((r) => v.includes(r[c])); return q; };
    q.is = (c: string) => { where.push((r) => r[c] === null || r[c] === undefined); return q; };
    q.range = (a: number, b: number) => { range = [a, b]; return q; };
    q.single = q.maybeSingle = () => { single = true; return q; };
    q.insert = (p: Row) => { op = "insert"; payload = { id: `new-${++h.next}`, revision: 1, deleted_at: null, ...p }; return q; };
    q.update = (p: Row) => { op = "update"; payload = p; return q; };
    q.then = (ok: (v: unknown) => unknown) => {
      let hit = rows.filter((r) => where.every((w) => w(r)));
      if (op === "insert") { rows.push(payload); hit = [payload]; }
      if (op === "update") hit.forEach((r) => Object.assign(r, payload));
      if (range) hit = hit.slice(range[0], range[1] + 1);
      const data = structuredClone(single ? hit[0] ?? null : hit);
      return Promise.resolve({ data, count: hit.length, error: null }).then(ok);
    };
    return q;
  },
  rpc: () => ({ range: async () => ({ data: [], error: null }) }),
  storage: { from: () => ({ download: async () => ({ data: null }) }) },
}));
vi.mock("@/features/portal/server", () => ({
  identity: async () => ({ client: client(), membership: h.member, backendConfigured: true, error: null }),
  sameOrigin: () => true,
  withAdminPowers: (m: { role: string }) => ({ ...m, actualRole: m.role }),
  readClientFor: (_m: unknown, c: unknown) => c,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => client() }));

import { GET, POST } from "@/app/api/portal/route";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { invalidateCustomModulesSnapshotCache } from "@/features/portal/custom-modules-server";
import { recordSchema, type Category } from "@/features/portal/model";
import { parseOfficialValue, type OfficialInputState } from "@/features/portal/official-scores";
import { SafeExcelEvaluator } from "@/formula-engine/excel-evaluator";

const CSE = "11111111-1111-4111-8111-111111111111";
const ECE = "22222222-2222-4222-8222-222222222222";
const CYCLE = "33333333-3333-4333-8333-333333333333";
const DIR = path.join(process.cwd(), "src/templates/excels");
const buffers: Record<string, Buffer> = {};
const parsed: Record<string, { module: object; categories: Category[] }> = {};
let testNo = 0;

const cat = (code: string, name: string) => parsed[code].categories.find((c) => c.name.startsWith(name))!;
const as = (role: string, extra: Row = {}) => {
  h.member = { user_id: `user-${role}`, role, department_id: ["super_admin", "dean"].includes(role) ? null : CSE, is_active: true, ...extra };
};
const look = async (code: string, department = "") =>
  (await (await GET(new Request(
    `http://localhost/api/portal?action=module_eval&module=${code}&cycle=${CYCLE}${department && `&department=${department}`}`
  ))).json()) as {
    report: { formulaResults: Array<{ sheet: string; cell: string; value: unknown }> };
    officialInputs?: OfficialInputState[];
    officialDepartment?: string | null;
  };
const result = (r: Awaited<ReturnType<typeof look>>, sheet: string, cell: string) =>
  r.report.formulaResults.find((f) => f.sheet.startsWith(sheet) && f.cell === cell)?.value ?? null;
const enter = async (code: string, sheet: string, cell: string, value: unknown, revision: number | null = null, extra: Row = {}) => {
  const res = await POST(new Request("http://localhost/api/portal", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "official_score", category: cat(code, sheet).id, cell, cycle: CYCLE, department: CSE, value, revision, ...extra }),
  }));
  return { status: res.status, json: await res.json() };
};
const live = () => h.tables.nirf_records.filter((r) => !r.deleted_at);
const record = (code: string, sheet: string, values: Row, extra: Row = {}) => ({
  id: `r-${++h.next}`, category_id: cat(code, sheet).id, cycle_id: CYCLE, department_id: CSE, values,
  revision: 1, source_row: null, approval_stage: "approved", deleted_at: null, created_at: `2026-12-01T00:00:${String(h.next % 60).padStart(2, "0")}Z`, ...extra,
});

beforeEach(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://official-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = `test-key-official-${++testNo}`;
  invalidateCustomModulesSnapshotCache();
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith(".xlsx"))) {
    const code = f.match(/_(TLR|RP|GO|OI|PR)_|Consolidated_(TLR)/)!.slice(1).find(Boolean)!;
    if (parsed[code]) continue;
    buffers[code] = fs.readFileSync(path.join(DIR, f));
    const p = await ExcelEngine.parseUploadedExcelModule(buffers[code], { moduleCode: code, moduleName: code, filename: f });
    parsed[code] = { module: p.module, categories: p.categories.map((c) => ({ ...c, scope: "verified-department-and-category-assignment" as const })) };
  }
  h.tables = {
    nirf_config: [{ id: 1, value: { kind: "custom_modules",
      modules: Object.values(parsed).map((p) => ({ ...p.module, departmentIds: [CSE], storageBucket: "b", storagePath: "t.xlsx" })),
      categories: Object.values(parsed).flatMap((p) => p.categories) } }],
    nirf_departments: [{ id: CSE, code: "CSE", name: "Computer Science" }, { id: ECE, code: "ECE", name: "Electronics" }],
    nirf_cycles: [], nirf_memberships: [], nirf_assignments: [], nirf_records: [], nirf_audit: [],
  };
  as("super_admin");
});

describe("Official NIRF score boxes", () => {
  it("offers the boxes of every summary page, and none where the template has none", async () => {
    const cells = async (code: string) => (await look(code)).officialInputs!.map((i) => i.cell);
    expect(await cells("TLR")).toEqual(["B13", "B14", "C27", "C29"].sort());
    expect(await cells("RP")).toEqual(["B22", "B23", "B24", "B25", "B26"]);
    expect(await cells("GO")).toEqual(["C18", "C19"]);
    expect(await cells("OI")).toEqual(["C8", "C15", "C18"]);
    expect(await cells("PR")).toEqual([]);
    const dashboard = cat("TLR", "TLR Dashboard").id;
    expect((await look("TLR")).officialInputs!.every((i) => i.showOnId === dashboard && i.editable)).toBe(true);
  });

  it("OI: the three scores complete the total that was always empty", async () => {
    expect(result(await look("OI"), "OI Summary", "C19") || null).toBeNull();
    for (const [cell, value] of [["C8", 20], ["C15", 5.5], ["C18", "10"]] as const) {
      expect((await enter("OI", "OI Summary", cell, value)).status).toBe(200);
    }
    const after = await look("OI");
    expect(after.officialInputs!.map((i) => i.value)).toEqual([20, 5.5, 10]);
    const wd = Number(result(after, "OI Summary", "B13") ?? 0);
    expect(wd).toBe(0);
    h.tables.nirf_records.push(
      record("OI", "WD Student", { A: "s1", F: "Woman" }, { source_row: 5 }),
      record("OI", "WD Faculty", { A: "f1", D: "Woman", E: "Yes" }, { source_row: 5 })
    );
    const full = await look("OI");
    const sum = 35.5 + Number(result(full, "OI Summary", "B13"));
    expect(result(full, "OI Summary", "C19")).toBe(sum);
    expect(result(full, "OI Summary", "C20")).toBeCloseTo(sum / 10);
  });

  it("RP, GO and TLR: totals use the entered scores", async () => {
    for (const [cell, v] of [["B22", 30], ["B23", 30], ["B24", 10], ["B25", 5], ["B26", 2]] as const) await enter("RP", "RP Summary", cell, v);
    expect(result(await look("RP"), "RP Summary", "B28")).toBe(77);
    await enter("GO", "GO Summary", "C19", 12); // the second box first: it must not move to the first one
    expect((await look("GO")).officialInputs!.map((i) => i.value)).toEqual([null, 12]);
    await enter("TLR", "FRU Data", "B13", 0.4);
    await enter("TLR", "FRU Data", "B14", 0.8);
    await enter("TLR", "TLR Dashboard", "C27", 33);
    await enter("TLR", "TLR Dashboard", "C29", 15);
    const tlr = await look("TLR");
    expect(result(tlr, "TLR Dashboard", "C32")).toBe(21);
    expect(Number(result(tlr, "TLR Dashboard", "C13"))).toBe(33);
  });

  it("changes the same row, keeps its history, and can take a score out again", async () => {
    await enter("GO", "GO Summary", "C18", 10);
    expect((await enter("GO", "GO Summary", "C18", 11, 1)).status).toBe(200);
    expect(live()).toHaveLength(1);
    expect(live()[0]).toMatchObject({ source_row: 18, revision: 2, values: { C: "11" } });
    expect(h.tables.nirf_audit.at(-1)).toMatchObject({ before_values: { C: "10" }, after_values: { C: "11" } });
    expect((await enter("GO", "GO Summary", "C18", 12, 1)).status).toBe(409); // somebody saved in between
    expect((await enter("GO", "GO Summary", "C18", "", 2)).status).toBe(200);
    expect((await look("GO")).officialInputs![0].value).toBeNull();
    expect(live()).toHaveLength(1);
  });

  it("finds scores typed earlier with Add Record and does not count an older copy twice", async () => {
    h.tables.nirf_records.push(record("GO", "GO Summary", { A: "GPHD score – official f(Nphd)", C: "7" }));
    expect((await look("GO")).officialInputs!.map((i) => i.value)).toEqual([null, 7]);
    expect((await enter("GO", "GO Summary", "C19", 8, 1)).status).toBe(200);
    expect(live()).toHaveLength(1);
    h.tables.nirf_records.push(record("GO", "GO Summary", { A: "GPHD score – official f(Nphd)", C: "3" }));
    expect((await look("GO")).officialInputs!.map((i) => i.value)).toEqual([null, 8]);
  });

  it("refuses wrong values and unknown boxes", async () => {
    for (const bad of [21, -1, "abc", "1e1", ""]) expect((await enter("GO", "GO Summary", "C19", bad)).status, String(bad)).toBe(400);
    expect((await enter("GO", "GO Summary", "C10", 5)).status).toBe(400);
    expect((await enter("TLR", "TLR Dashboard", "C27", 3.5)).status).toBe(400);
    expect((await enter("GO", "GO Summary", "C19", 5, null, { department: ECE })).status).toBe(403);
    expect(live()).toHaveLength(0);
    expect(parseOfficialValue({ label: "x", max: 1, whole: false }, ".5").value).toBe(0.5);
  });

  it("is closed to Faculty and to a Coordinator without the sheet; a Coordinator's score waits for approval", async () => {
    as("faculty");
    h.tables.nirf_assignments.push({ user_id: "user-faculty", category_id: cat("GO", "GUE").id });
    expect((await enter("GO", "GO Summary", "C18", 5)).status).toBe(403);
    expect((await look("GO")).officialInputs).toBeUndefined();

    as("coordinator");
    h.tables.nirf_assignments.push({ user_id: "user-coordinator", category_id: cat("GO", "GUE").id });
    expect((await enter("GO", "GO Summary", "C18", 5)).status).toBe(403);
    h.tables.nirf_assignments.push({ user_id: "user-coordinator", category_id: cat("GO", "GO Summary").id });
    const saved = await enter("GO", "GO Summary", "C18", 5, null, { department: ECE });
    expect(saved).toMatchObject({ status: 200, json: { approvalStage: "pending_hod" } });
    expect(live()[0].department_id).toBe(CSE); // never another department
    expect((await look("GO")).officialInputs![0]).toMatchObject({ value: 5, stage: "pending_hod", hidden: false });

    as("super_admin");
    expect((await look("GO")).officialInputs![0]).toMatchObject({ value: null, hidden: true, editable: false });
    expect((await enter("GO", "GO Summary", "C18", 9, 1)).status).toBe(409);
  });

  it("asks for a department when the module belongs to several", async () => {
    const config = h.tables.nirf_config[0].value as { modules: Array<{ code: string; departmentIds: string[] }> };
    config.modules.forEach((m) => { m.departmentIds = [CSE, ECE]; });
    invalidateCustomModulesSnapshotCache();
    const open = await look("GO");
    expect(open.officialDepartment).toBeNull();
    expect(open.officialInputs!.every((i) => !i.editable)).toBe(true);
    expect((await look("GO", CSE)).officialInputs!.every((i) => i.editable)).toBe(true);
  });

  it("writes the scores to their boxes in the download, and no value that only the template had", async () => {
    const download = async (code: string, rows: Record<string, Array<Record<string, string | number>>>) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await ExcelEngine.exportFromOfficialTemplate(buffers[code], code, rows, parsed[code].categories, { clearExistingDataRows: true })) as unknown as ArrayBuffer);
      return wb;
    };
    const oi = (await download("OI", { [cat("OI", "OI Summary").id]: [
      { A: "RD score (out of 30)", C: 20, __sourceRow: 8 }, { A: "ESCS score (out of 20)", C: 5 }, { A: "PCS official score (out of 20)", C: 10 },
    ] })).getWorksheet("OI Summary")!;
    expect(["C8", "C15", "C18"].map((c) => oi.getCell(c).value)).toEqual([20, 5, 10]);
    expect((await download("TLR", {})).getWorksheet("TLR Dashboard")!.getCell("C27").value).toBeNull();
    const tlr = (await download("TLR", { [cat("TLR", "TLR Dashboard").id]: [{ A: "FQE – Required Faculty Count", C: "33" }] })).getWorksheet("TLR Dashboard")!;
    expect(tlr.getCell("C27").value).toBe(33);
    expect(SafeExcelEvaluator.officialValues(parsed.GO.categories, {}).map((v) => v.value)).toEqual([null, null]);
  }, 30_000);

  it("lets a saved OI score row be edited in the list as well", () => {
    expect(recordSchema(cat("OI", "OI Summary")).safeParse({ A: "RD score (out of 30)", C: 20 }).success).toBe(true);
    expect(recordSchema(cat("OI", "WD Student")).safeParse({ A: "x", ZZ: 1 }).success).toBe(false);
  });
});
