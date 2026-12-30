import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

/**
 * Removing modules and departments must archive, never delete (owner decision 2026-12-23),
 * and HOD uploads must go through approval. Runs the real API routes on an in-memory database.
 */
type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  db: null as unknown as { client: unknown },
  member: {} as Record<string, unknown>,
}));

vi.mock("@/features/portal/server", () => ({
  identity: async () => ({ client: h.db.client, membership: h.member, backendConfigured: true, error: null }),
  sameOrigin: () => true,
  withAdminPowers: (m: { role: string }) => ({ ...m, actualRole: m.role }),
  readClientFor: (_m: unknown, c: unknown) => c,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => h.db.client }));

import { POST as modulesPOST } from "@/app/api/portal/modules/route";
import { POST as departmentsPOST } from "@/app/api/portal/departments/route";
import { invalidateCustomModulesSnapshotCache } from "@/features/portal/custom-modules-server";

const CSE = "11111111-1111-4111-8111-111111111111";
const ECE = "22222222-2222-4222-8222-222222222222";
const CYCLE = "33333333-3333-4333-8333-333333333333";

/** Small PostgREST stand-in: filters, inserts, updates and deletes really change the rows. */
class FakeDb {
  tables: Record<string, Row[]> = {};
  deletes: string[] = [];
  storageRemovals: string[] = [];
  fail: (table: string, op: string) => string | null = () => null;
  private nextId = 100;
  client = {
    from: (table: string) => this.query(table),
    storage: {
      from: (bucket: string) => ({
        upload: async () => ({ error: null }),
        list: async () => ({ data: [], error: null }),
        remove: async (paths: string[]) => {
          this.storageRemovals.push(...paths.map((p) => `${bucket}/${p}`));
          return { error: null };
        },
      }),
    },
    auth: { admin: { deleteUser: async () => { this.deletes.push("auth.users"); return { error: null }; } } },
  };

  private query(table: string) {
    const rows = (this.tables[table] ||= []);
    const where: Array<(r: Row) => boolean> = [];
    let op = "select";
    let payload: Row[] = [];
    let range: [number, number] | null = null;
    let sort: { col: string; asc: boolean } | null = null;
    let single = false;
    let columns = "";
    // Supports PostgREST aliases such as "modules:before_values->modules".
    const project = (r: Row): Row => {
      const out: Row = { ...r };
      for (const m of columns.matchAll(/(\w+):(\w+)->>?(\w+)/g)) out[m[1]] = (r[m[2]] as Row | null)?.[m[3]] ?? null;
      return out;
    };
    const run = () => {
      const message = this.fail(table, op);
      if (message) return { data: null, count: null, error: { message } };
      let hit = rows.filter((r) => where.every((w) => w(r)));
      if (op === "insert" || op === "upsert") {
        for (const p of payload) {
          if (table === "nirf_departments" && rows.some((r) => r.code === p.code)) {
            return { data: null, count: null, error: { message: "duplicate key value violates unique constraint" } };
          }
        }
        hit = payload.map((p) => {
          const old = op === "upsert" ? rows.find((r) => r.id === p.id) : undefined;
          if (old) return Object.assign(old, p);
          const row = { id: this.nextId++, ...p };
          rows.push(row);
          return row;
        });
      } else if (op === "update") {
        hit.forEach((r) => Object.assign(r, payload[0]));
      } else if (op === "delete") {
        hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
        this.deletes.push(table);
      }
      const count = hit.length;
      if (sort) {
        const { col, asc } = sort;
        hit = [...hit].sort((a, b) => ((a[col] as number) < (b[col] as number) ? -1 : 1) * (asc ? 1 : -1));
      }
      if (range) hit = hit.slice(range[0], range[1] + 1);
      const copy = structuredClone(hit.map(project));
      return { data: single ? copy[0] ?? null : copy, count, error: null };
    };
    const q = {
      select: (c?: string) => { columns = c || ""; return q; },
      not: (c: string) => { where.push((r) => r[c] !== null && r[c] !== undefined); return q; },
      insert: (p: Row | Row[]) => { op = "insert"; payload = [p].flat(); return q; },
      upsert: (p: Row | Row[]) => { op = "upsert"; payload = [p].flat(); return q; },
      update: (p: Row) => { op = "update"; payload = [p]; return q; },
      delete: () => { op = "delete"; return q; },
      eq: (c: string, v: unknown) => { where.push((r) => r[c] === v); return q; },
      neq: (c: string, v: unknown) => { where.push((r) => r[c] !== v); return q; },
      lt: (c: string, v: number) => { where.push((r) => (r[c] as number) < v); return q; },
      gte: (c: string, v: string) => { where.push((r) => String(r[c]) >= v); return q; },
      in: (c: string, v: unknown[]) => { where.push((r) => v.includes(r[c])); return q; },
      is: (c: string) => { where.push((r) => r[c] === null || r[c] === undefined); return q; },
      contains: (c: string, v: Row) => {
        where.push((r) => Object.entries(v).every(([k, x]) => (r[c] as Row)?.[k] === x));
        return q;
      },
      order: (col: string, o?: { ascending?: boolean }) => { sort ||= { col, asc: o?.ascending !== false }; return q; },
      range: (a: number, b: number) => { range = [a, b]; return q; },
      limit: (n: number) => { range = [0, n - 1]; return q; },
      maybeSingle: () => { single = true; return q; },
      single: () => { single = true; return q; },
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, bad),
    };
    return q;
  }
}

let db: FakeDb;
let testNo = 0;
const as = (role: string, department_id: string | null = null) => {
  h.member = { user_id: `${role}-id`, full_name: role, role, department_id, is_active: true };
};
const post = async (handler: (r: Request) => Promise<Response>, body: unknown) => {
  const res = await handler(
    new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return { status: res.status, json: await res.json() };
};
const registry = () =>
  (db.tables.nirf_config.filter((r) => (r.value as Row).kind === "custom_modules").at(-1)!.value as {
    modules: Array<{ code: string; departmentIds: string[] }>;
  }).modules;
const active = (table: string) => db.tables[table].filter((r) => !r.deleted_at).map((r) => r.id);
const audit = (action: string) => db.tables.nirf_audit.find((r) => r.action === action);

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://archive-test.supabase.co";
  // The app reuses one admin client per key: a new key gives every test its own database.
  process.env.SUPABASE_SERVICE_ROLE_KEY = `test-key-${String(++testNo).padStart(12, "0")}`;
  invalidateCustomModulesSnapshotCache();
  db = new FakeDb();
  h.db = db;
  const mod = (code: string, departmentIds: string[]) => ({
    code, name: code, description: "", weight: 0, filename: `${code}.xlsx`, count: 1, departmentIds,
    storageBucket: "original-templates", storagePath: `custom-modules/${code}.xlsx`,
  });
  const cat = (module: string) => ({
    id: `${module.toLowerCase()}-sheet`, module, name: "Sheet", description: "", view: "records",
    scope: "verified-department-and-category-assignment", dimension: "", formulaCount: 0, fields: [], capacity: 10,
  });
  const codes = ["CSEMOD", "SHARED", "ECEMOD"];
  db.tables = {
    nirf_config: [{
      id: 1,
      value: {
        kind: "custom_modules",
        modules: [mod("CSEMOD", [CSE]), mod("SHARED", [CSE, ECE]), mod("ECEMOD", [ECE])],
        categories: codes.map(cat),
      },
    }],
    nirf_departments: [
      { id: CSE, code: "CSE", name: "Computer Science", archived_at: null },
      { id: ECE, code: "ECE", name: "Electronics", archived_at: null },
    ],
    nirf_categories: [...codes.map((c) => ({ id: `${c.toLowerCase()}-sheet`, module: c, archived_at: null })), { id: "builtin", archived_at: null }],
    nirf_records: [
      { id: "r-cse", category_id: "csemod-sheet", department_id: CSE, deleted_at: null },
      { id: "r-shared-cse", category_id: "shared-sheet", department_id: CSE, deleted_at: null },
      { id: "r-shared-ece", category_id: "shared-sheet", department_id: ECE, deleted_at: null },
      { id: "r-ece", category_id: "ecemod-sheet", department_id: ECE, deleted_at: null },
      { id: "r-builtin", category_id: "builtin", department_id: ECE, deleted_at: null },
    ],
    nirf_evidence: [
      { id: "d-cse", category_id: "csemod-sheet", department_id: CSE, storage_path: "a.pdf", deleted_at: null },
      { id: "d-ece", category_id: "ecemod-sheet", department_id: ECE, storage_path: "b.pdf", deleted_at: null },
    ],
    nirf_assignments: [{ user_id: "coord", category_id: "csemod-sheet" }],
    nirf_memberships: [
      { user_id: "hod-cse", role: "department_admin", department_id: CSE, is_active: true },
      { user_id: "old-cse", role: "faculty", department_id: CSE, is_active: false },
      { user_id: "hod-ece", role: "department_admin", department_id: ECE, is_active: true },
    ],
    nirf_audit: [],
  };
});

/** Superseded registry snapshots in nirf_config are pruned by design; no institutional data may be. */
const expectNothingDeleted = () => {
  expect(db.deletes.filter((t) => t !== "nirf_config")).toEqual([]);
  expect(db.storageRemovals).toEqual([]);
};

describe("Removing an Excel module archives its data", () => {
  it("archives only that module's rows and documents, and keeps its definition in the audit log", async () => {
    as("dean");
    const res = await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" });
    expect(res.status).toBe(200);
    expect(res.json.archivedRecords).toBe(1);
    expect(registry().map((m) => m.code)).toEqual(["ECEMOD", "SHARED"]);
    expect(active("nirf_records")).toEqual(["r-shared-cse", "r-shared-ece", "r-ece", "r-builtin"]);
    expect(active("nirf_evidence")).toEqual(["d-ece"]);
    expect(db.tables.nirf_assignments).toHaveLength(1);
    expect(db.tables.nirf_categories.filter((c) => c.archived_at).map((c) => c.id)).toEqual(["csemod-sheet"]);
    const before = audit("module.removed")!.before_values as { modules: Row[]; categories: Row[] };
    expect(before.modules[0].storagePath).toBe("custom-modules/CSEMOD.xlsx");
    expect(before.categories).toHaveLength(1);
    expectNothingDeleted();
  });

  it("does not touch other data when the last module is removed", async () => {
    as("super_admin");
    for (const moduleCode of ["CSEMOD", "SHARED", "ECEMOD"]) {
      expect((await post(modulesPOST, { action: "remove", moduleCode })).status).toBe(200);
    }
    expect(registry()).toEqual([]);
    expect(active("nirf_records")).toEqual(["r-builtin"]);
    expect(db.tables.nirf_records).toHaveLength(5);
    expectNothingDeleted();
  });

  it.each(["remove", "remove-all"])("changes nothing on %s when the module list cannot be read", async (action) => {
    as("dean");
    const before = structuredClone(db.tables);
    db.fail = (t, op) => (t === "nirf_config" && op === "select" ? "canceling statement due to statement timeout" : null);
    const res = await post(modulesPOST, { action, moduleCode: "CSEMOD" });
    expect(res.status).toBe(500);
    expect(res.json.error).toContain("Nothing was changed");
    expect(db.tables).toEqual(before);
  });

  it("refuses an unknown module, and a database without the archive migration, without changing anything", async () => {
    as("dean");
    const before = structuredClone(db.tables);
    expect((await post(modulesPOST, { action: "remove", moduleCode: "NOPE" })).status).toBe(404);
    db.fail = (t, op) => (t === "nirf_categories" && op === "update" ? "Could not find the 'archived_at' column" : null);
    const res = await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" });
    expect(res.status).toBe(503);
    expect(res.json.error).toContain("20261230000015");
    expect(db.tables).toEqual(before);
  });

  it("keeps the module listed when the audit entry fails, so removal can be retried", async () => {
    as("dean");
    db.fail = (t) => (t === "nirf_audit" ? "down" : null);
    expect((await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" })).status).toBe(500);
    expect(registry()).toHaveLength(3);
    db.fail = () => null;
    expect((await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" })).status).toBe(200);
    expectNothingDeleted();
  });

  it("archives everything on remove-all and keeps every row", async () => {
    as("super_admin");
    const res = await post(modulesPOST, { action: "remove-all" });
    expect(res.status).toBe(200);
    expect(res.json.archivedRecords).toBe(5);
    expect(active("nirf_records")).toEqual([]);
    expect(db.tables.nirf_records).toHaveLength(5);
    expect(db.tables.nirf_evidence).toHaveLength(2);
    expectNothingDeleted();
  });
});

describe("Removing a department archives its data", () => {
  it("asks for confirmation first", async () => {
    as("super_admin");
    const before = structuredClone(db.tables);
    const res = await post(departmentsPOST, { action: "delete", id: CSE });
    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({ requiresForce: true, memberCount: 1, recordCount: 2 });
    expect(db.tables).toEqual(before);
  });

  it("archives rows, disables accounts and never exposes its modules to other departments", async () => {
    as("super_admin");
    const res = await post(departmentsPOST, { action: "delete", id: CSE, force: true });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ archivedRecords: 2, disabledMembers: 1 });
    expect(active("nirf_records")).toEqual(["r-shared-ece", "r-ece", "r-builtin"]);
    expect(active("nirf_evidence")).toEqual(["d-ece"]);
    expect(db.tables.nirf_departments.find((d) => d.id === CSE)!.archived_at).toBeTruthy();
    expect(db.tables.nirf_memberships.filter((m) => m.is_active).map((m) => m.user_id)).toEqual(["hod-ece"]);
    // An empty department list would mean "visible to every department".
    expect(registry().map((m) => [m.code, m.departmentIds])).toEqual([["ECEMOD", [ECE]], ["SHARED", [ECE]]]);
    expect((audit("department.archived")!.after_values as Row).disabledMemberIds).toEqual(["hod-cse"]);
    expectNothingDeleted();
  });

  it("stays listed after a failure part-way, and finishes on retry", async () => {
    as("super_admin");
    db.fail = (t, op) => (t === "nirf_memberships" && op === "update" ? "down" : null);
    expect((await post(departmentsPOST, { action: "delete", id: CSE, force: true })).status).toBe(500);
    expect(db.tables.nirf_departments[0].archived_at).toBeNull();
    db.fail = () => null;
    expect((await post(departmentsPOST, { action: "delete", id: CSE, force: true })).status).toBe(200);
    expectNothingDeleted();
  });

  it("brings an archived department back when its code is created again", async () => {
    as("super_admin");
    await post(departmentsPOST, { action: "delete", id: CSE, force: true });
    const res = await post(departmentsPOST, { action: "create", code: "CSE", name: "Computer Science" });
    expect(res.json).toMatchObject({ ok: true, restored: true, department: { id: CSE } });
    expect((await post(departmentsPOST, { action: "create", code: "ECE", name: "Electronics" })).status).toBe(409);
  });
});

describe("Restoring a removed module", () => {
  const listed = async () => (await post(modulesPOST, { action: "list-removed" })).json.removed as Row[];
  const restore = (item: Row) =>
    post(modulesPOST, { action: "restore", auditId: item.auditId, moduleCode: item.code });

  it("brings back the module, its rows and documents, but not rows archived earlier", async () => {
    as("dean");
    const earlier = "2026-01-01T00:00:00.000Z";
    db.tables.nirf_records.push({ id: "r-old", category_id: "csemod-sheet", department_id: CSE, deleted_at: earlier });
    db.tables.nirf_records[0].approval_stage = "pending_dean";
    const before = structuredClone(registry());
    await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" });
    const [item] = await listed();
    expect(item).toMatchObject({ code: "CSEMOD", records: 1, worksheets: 1, blockedReason: null });
    const res = await restore(item);
    expect(res.json).toMatchObject({ ok: true, restoredRecords: 1 });
    const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code);
    expect(registry().sort(byCode)).toEqual(before.sort(byCode));
    expect(active("nirf_records")).toEqual(["r-cse", "r-shared-cse", "r-shared-ece", "r-ece", "r-builtin"]);
    expect(db.tables.nirf_records[0].approval_stage).toBe("pending_dean");
    expect(db.tables.nirf_records.at(-1)!.deleted_at).toBe(earlier);
    expect(active("nirf_evidence")).toEqual(["d-cse", "d-ece"]);
    expect(db.tables.nirf_categories.every((c) => !c.archived_at)).toBe(true);
    expect(audit("module.restored")).toBeTruthy();
    expect(await listed()).toEqual([]);
    expect((await restore(item)).status).toBe(409);
    expectNothingDeleted();
  });

  it("restores every row even when the removal failed part-way and was retried", async () => {
    as("dean");
    db.fail = (t, op) => (t === "nirf_evidence" && op === "update" ? "down" : null);
    expect((await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" })).status).toBe(500);
    await new Promise((r) => setTimeout(r, 5));
    db.fail = () => null;
    await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" });
    const items = await listed();
    expect(items).toHaveLength(1);
    expect((await restore(items[0])).json.restoredRecords).toBe(1);
    expect(active("nirf_evidence")).toEqual(["d-cse", "d-ece"]);
  });

  it.each(["nirf_config:insert", "nirf_categories:update", "nirf_audit:insert"])(
    "stays listed and finishes on retry when %s fails",
    async (step) => {
      as("super_admin");
      await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" });
      db.fail = (t, op) => (`${t}:${op}` === step ? "down" : null);
      expect((await restore((await listed())[0])).status).toBe(500);
      db.fail = () => null;
      const [item] = await listed();
      expect(item).toMatchObject({ code: "CSEMOD", blockedReason: null });
      expect((await restore(item)).status).toBe(200);
      expect(registry()).toHaveLength(3);
      expect(active("nirf_records")).toHaveLength(5);
    }
  );

  it("restores modules one by one after remove-all", async () => {
    as("super_admin");
    await post(modulesPOST, { action: "remove-all" });
    const items = await listed();
    expect(items.map((i) => i.code).sort()).toEqual(["CSEMOD", "ECEMOD", "SHARED"]);
    await restore(items.find((i) => i.code === "SHARED")!);
    expect(registry().map((m) => m.code)).toEqual(["SHARED"]);
    expect(active("nirf_records")).toEqual(["r-shared-cse", "r-shared-ece"]);
    expect(await listed()).toHaveLength(2);
  });

  it("never shows an archived department's module to everyone", async () => {
    as("super_admin");
    await post(departmentsPOST, { action: "delete", id: CSE, force: true });
    const [item] = await listed();
    expect(item.blockedReason).toContain("department is archived");
    expect((await restore(item)).status).toBe(409);
    await post(departmentsPOST, { action: "create", code: "CSE", name: "Computer Science" });
    expect((await restore((await listed())[0])).status).toBe(200);
    expect(registry().find((m) => m.code === "CSEMOD")!.departmentIds).toEqual([CSE]);
  });

  it("does not overwrite a newer upload with the same code", async () => {
    as("super_admin");
    await post(modulesPOST, { action: "remove", moduleCode: "CSEMOD" });
    (registry() as unknown as Row[]).push({ code: "CSEMOD", uploadedAt: "2026-12-30T00:00:00Z" });
    invalidateCustomModulesSnapshotCache();
    const [item] = await listed();
    expect(item.blockedReason).toContain("newer upload");
    expect((await restore(item)).status).toBe(409);
    expect(active("nirf_records")).not.toContain("r-cse");
  });

  it.each(["department_admin", "coordinator", "faculty"])("is refused for %s", async (role) => {
    as(role, CSE);
    expect((await post(modulesPOST, { action: "list-removed" })).status).toBe(403);
    expect((await post(modulesPOST, { action: "restore", auditId: 1, moduleCode: "CSEMOD" })).status).toBe(403);
  });
});

describe("Rows imported with a template upload follow the approval chain", () => {
  const upload = async (fields: Record<string, string>) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Grants List");
    ws.addRow(["Project Title", "Funding Agency", "Amount Received"]);
    ws.addRow(["Smart Grid", "DST", 125000]);
    ws.addRow(["Soil Sensors", "AICTE", 90000]);
    const form = new FormData();
    form.set("file", new File([await wb.xlsx.writeBuffer()], "Grants.xlsx"));
    for (const [k, v] of Object.entries({ importRows: "true", cycleId: CYCLE, ...fields })) form.set(k, v);
    const res = await modulesPOST(new Request("http://localhost/api", { method: "POST", body: form }));
    return { status: res.status, json: await res.json() };
  };
  const imported = () => db.tables.nirf_records.filter((r) => r.submitted_by);

  it("sends an HOD's rows to the Dean", async () => {
    as("department_admin", CSE);
    const res = await upload({ code: "GRANTS" });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ importedCount: 2, approvalStage: "pending_dean" });
    expect(imported().map((r) => [r.approval_stage, r.submitted_role, r.department_id])).toEqual([
      ["pending_dean", "department_admin", CSE],
      ["pending_dean", "department_admin", CSE],
    ]);
  });

  it("respects switched-off gates, and approves a Super Admin's rows", async () => {
    db.tables.nirf_config.push({ id: 2, value: { kind: "pipeline_settings", deanApproval: false } });
    as("department_admin", CSE);
    expect((await upload({ code: "GRANTS" })).json.approvalStage).toBe("pending_super_admin");
    as("super_admin");
    expect((await upload({ code: "ADMINUP", departmentId: ECE })).json.approvalStage).toBe("approved");
    expect(imported().map((r) => r.approval_stage)).toEqual([
      "pending_super_admin", "pending_super_admin", "approved", "approved",
    ]);
  });

  it("keeps the old template file and archives replaced rows; re-uploading reopens archived sheets", async () => {
    as("department_admin", CSE);
    await upload({ code: "GRANTS" });
    const res = await upload({ updateTargetCode: "GRANTS", syncReplaceRows: "true" });
    expect(res.json).toMatchObject({ replacedCount: 2, importedCount: 2, approvalStage: "pending_dean" });
    expect(imported()).toHaveLength(4);
    as("dean");
    await post(modulesPOST, { action: "remove", moduleCode: "GRANTS" });
    const sheets = () => db.tables.nirf_categories.filter((c) => c.module === "GRANTS");
    expect(sheets().every((c) => c.archived_at)).toBe(true);
    as("department_admin", CSE);
    await upload({ code: "GRANTS" });
    expect(sheets().every((c) => !c.archived_at)).toBe(true);
    expectNothingDeleted();
  });
});

describe("Safeguards", () => {
  const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");

  it("module and department routes contain no hard delete of institutional data", () => {
    const src = read("src/app/api/portal/modules/route.ts") + read("src/app/api/portal/departments/route.ts");
    // Only access grants for sheets dropped from an updated template are cleared.
    expect(src.match(/\.delete\(\)/g)).toHaveLength(1);
    expect(src).toContain('.from("nirf_assignments").delete().in("category_id", removedOldCatIds)');
    expect(src).not.toMatch(/\.remove\(|deleteUser/);
  });

  it("the newest nirf_save_record sets the approval stage and the migration deletes nothing", () => {
    const dir = "supabase/migrations";
    const latest = fs
      .readdirSync(path.resolve(process.cwd(), dir))
      .sort()
      .filter((f) => /FUNCTION public\.nirf_save_record\(\s*p_category/i.test(read(`${dir}/${f}`)))
      .at(-1)!;
    const sql = read(`${dir}/${latest}`);
    expect(sql).toContain("nirf_initial_stage(actor_role), auth.uid(), actor_role");
    expect(sql).not.toMatch(/^\s*(DELETE FROM|TRUNCATE|DROP )/im);
  });
});
