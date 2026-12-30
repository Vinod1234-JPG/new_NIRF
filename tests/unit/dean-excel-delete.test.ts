import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mockIdentity = vi.fn();
const mockGetAdminSupabaseClient = vi.fn();
const mockLoadCustomModulesSnapshot = vi.fn();
const mockSaveCustomModulesSnapshot = vi.fn();

vi.mock("@/features/portal/server", () => ({
  identity: () => mockIdentity(),
  sameOrigin: () => true,
  withAdminPowers: (m: { role: string }) => ({ ...m, actualRole: m.role }),
  readClientFor: (_m: unknown, u: unknown) => u,
}));

vi.mock("@/features/portal/custom-modules-server", () => ({
  bulkInsertPortalRecordsOrdered: vi.fn(),
  clearReplacedCategoryRecords: vi.fn(),
  fetchAllRecordsPaginated: vi.fn().mockResolvedValue({ data: [], error: null }),
  filterSnapshotForMembership: vi.fn(),
  getAdminSupabaseClient: () => mockGetAdminSupabaseClient(),
  loadCustomModulesSnapshot: (...args: unknown[]) => mockLoadCustomModulesSnapshot(...args),
  loadPipelineSettings: vi.fn(),
  resolveDepartmentTargetsForRow: vi.fn(),
  saveCustomModulesSnapshot: (...args: unknown[]) => mockSaveCustomModulesSnapshot(...args),
}));

import { POST } from "@/app/api/portal/modules/route";

function createFakeAdminClient(auditRows: Array<Record<string, unknown>>) {
  const chain = {
    select: () => chain,
    in: () => chain,
    is: () => chain,
    not: () => chain,
    limit: () => chain,
    update: () => chain,
    eq: () => chain,
    neq: () => Promise.resolve({ error: null }),
    order: () => chain,
    range: () => Promise.resolve({ data: [], error: null }),
    delete: () => chain,
  };
  return {
    from(table: string) {
      if (table === "nirf_audit") {
        return {
          insert: async (row: Record<string, unknown>) => {
            auditRows.push(row);
            return { error: null };
          },
        };
      }
      return chain;
    },
    storage: {
      from: () => ({
        list: async () => ({ data: [], error: null }),
        remove: async () => ({ error: null }),
      }),
    },
  };
}

describe("Dean Excel Delete Option (POST /api/portal/modules + InstitutionalDashboardHub)", () => {
  const sampleModules = [
    {
      code: "TLR_1",
      name: "TLR Module",
      description: "",
      weight: 30,
      filename: "tlr.xlsx",
      count: 1,
      departmentIds: [],
    },
    {
      code: "RP_1",
      name: "RP Module",
      description: "",
      weight: 30,
      filename: "rp.xlsx",
      count: 1,
      departmentIds: [],
    },
  ];
  const sampleCategories = [
    {
      id: "tlr_1-faculty-master",
      module: "TLR_1",
      name: "Faculty Master",
      description: "",
      view: "records",
      scope: "verified-department-and-category-assignment",
      dimension: "TLR",
      formulaCount: 0,
      fields: [],
      capacity: 500,
    },
    {
      id: "rp_1-publications",
      module: "RP_1",
      name: "Publications",
      description: "",
      view: "records",
      scope: "verified-department-and-category-assignment",
      dimension: "RP",
      formulaCount: 0,
      fields: [],
      capacity: 500,
    },
  ];

  let auditRows: Array<Record<string, unknown>>;

  beforeEach(() => {
    vi.clearAllMocks();
    auditRows = [];
    mockGetAdminSupabaseClient.mockReturnValue(createFakeAdminClient(auditRows));
    mockLoadCustomModulesSnapshot.mockResolvedValue({
      modules: sampleModules,
      categories: sampleCategories,
    });
    mockSaveCustomModulesSnapshot.mockResolvedValue({ error: null });
  });

  it("allows Dean to delete a single Excel module and audits as dean", async () => {
    mockIdentity.mockResolvedValue({
      client: {},
      membership: { user_id: "dean-1", role: "dean", department_id: null, full_name: "Dean", is_active: true },
      backendConfigured: true,
      error: null,
    });

    const req = new Request("http://localhost:3000/api/portal/modules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", moduleCode: "TLR_1" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.modules.map((m: { code: string }) => m.code)).toEqual(["RP_1"]);
    expect(auditRows[0]?.actor_role).toBe("dean");
    expect(auditRows[0]?.action).toBe("module.removed");
  });

  it("allows Dean to remove-all Excel modules", async () => {
    mockIdentity.mockResolvedValue({
      client: {},
      membership: { user_id: "dean-1", role: "dean", department_id: null, full_name: "Dean", is_active: true },
      backendConfigured: true,
      error: null,
    });

    const req = new Request("http://localhost:3000/api/portal/modules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove-all" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.modules).toEqual([]);
    expect(auditRows[0]?.actor_role).toBe("dean");
    expect(auditRows[0]?.action).toBe("module.removed_all");
  });

  it("still blocks Dean from allocate or template upload, and blocks HOD/Coordinator from module delete", async () => {
    mockIdentity.mockResolvedValue({
      client: {},
      membership: { user_id: "dean-1", role: "dean", department_id: null, full_name: "Dean", is_active: true },
      backendConfigured: true,
      error: null,
    });

    const allocateRes = await POST(
      new Request("http://localhost:3000/api/portal/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "allocate", moduleCode: "TLR_1", departmentIds: [] }),
      })
    );
    expect(allocateRes.status).toBe(403);

    const form = new FormData();
    form.set("file", new File(["dummy"], "test.xlsx"));
    const uploadRes = await POST(
      new Request("http://localhost:3000/api/portal/modules", {
        method: "POST",
        body: form,
      })
    );
    expect(uploadRes.status).toBe(403);

    for (const role of ["department_admin", "coordinator"] as const) {
      mockIdentity.mockResolvedValue({
        client: {},
        membership: {
          user_id: `${role}-1`,
          role,
          department_id: "67ff617e-9d27-4c9e-977d-320570626cf4",
          full_name: role,
          is_active: true,
        },
        backendConfigured: true,
        error: null,
      });
      const delRes = await POST(
        new Request("http://localhost:3000/api/portal/modules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "remove", moduleCode: "TLR_1" }),
        })
      );
      expect(delRes.status).toBe(403);
    }
  });

  it("wires canDeleteExcel for Dean in InstitutionalDashboardHub without exposing Super Admin invite/upload controls", () => {
    const hubPath = path.resolve(
      process.cwd(),
      "src/features/shared/institutional-dashboard-hub.tsx"
    );
    const source = fs.readFileSync(hubPath, "utf8");
    expect(source).toContain('const canDeleteExcel = isAuthorizedForView && (isSuperAdmin || mode === "dean");');
    expect(source).toContain("{canDeleteExcel && (modules.length > 0 || totalCommittedRecords > 0)");
    expect(source).toContain("{canDeleteExcel && (");
    expect(source).toContain("setRemoveModuleCode(m.code)");
  });
});
