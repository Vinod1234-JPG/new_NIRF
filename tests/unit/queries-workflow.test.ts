import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";
import {
  buildQueryRedirectHref,
  canCloseOrReopenQueryRole,
  canRaiseQueryRole,
  queryStatusMeta,
  reviewerRoleLabel,
  summarizeRecordForQuery,
} from "@/features/queries/types";

const mockIdentity = vi.fn();
const mockGetAdminSupabaseClient = vi.fn();
const mockResolveCategoryMetadata = vi.fn();
const mockIsCategoryAllocatedToMembership = vi.fn();
const mockLoadCustomModulesSnapshot = vi.fn();

vi.mock("@/features/portal/server", async () => {
  const actual = await vi.importActual<typeof import("@/features/portal/server")>(
    "@/features/portal/server"
  );
  return {
    ...actual,
    identity: (...args: unknown[]) => mockIdentity(...args),
    sameOrigin: () => true,
  };
});

vi.mock("@/features/portal/custom-modules-server", async () => {
  const actual = await vi.importActual<
    typeof import("@/features/portal/custom-modules-server")
  >("@/features/portal/custom-modules-server");
  return {
    ...actual,
    getAdminSupabaseClient: (...args: unknown[]) =>
      mockGetAdminSupabaseClient(...args),
    resolveCategoryMetadata: (...args: unknown[]) =>
      mockResolveCategoryMetadata(...args),
    isCategoryAllocatedToMembership: (...args: unknown[]) =>
      mockIsCategoryAllocatedToMembership(...args),
    loadCustomModulesSnapshot: (...args: unknown[]) =>
      mockLoadCustomModulesSnapshot(...args),
  };
});

describe("Coordinator Queries & Direct-Fix Redirect System", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsCategoryAllocatedToMembership.mockResolvedValue(true);
    mockLoadCustomModulesSnapshot.mockResolvedValue({ modules: [], categories: [] });
  });

  it("builds deep-link redirect URLs with exact module, category, record, field, and query params", () => {
    const href = buildQueryRedirectHref({
      id: "q-123",
      module_code: "TLR_6",
      category_id: "tlr_6-ss-phd-data",
      record_id: "rec-999",
      field_key: "D",
    });
    expect(href).toBe(
      "/workbooks/TLR_6?category=tlr_6-ss-phd-data&record=rec-999&field=D&query=q-123"
    );
  });

  it("enforces role helpers and formats readable row summaries", () => {
    expect(canRaiseQueryRole("super_admin")).toBe(true);
    expect(canRaiseQueryRole("dean")).toBe(true);
    expect(canRaiseQueryRole("department_admin")).toBe(true);
    expect(canRaiseQueryRole("coordinator")).toBe(false);
    expect(canCloseOrReopenQueryRole("coordinator")).toBe(false);

    expect(reviewerRoleLabel("dean")).toBe("Dean");
    expect(reviewerRoleLabel("department_admin")).toBe("Department HOD");
    expect(reviewerRoleLabel("super_admin")).toBe("Super Admin");
    expect(queryStatusMeta("open").label).toContain("Open");
    expect(queryStatusMeta("resolved").label).toContain("Fixed");

    const summary = summarizeRecordForQuery(
      {
        values: { A: "2", B: "CSE", C: "Dr. Mahesha Y", D: "compter scienece" },
        source_row: 5,
      },
      [
        { key: "A", label: "Sl. No." },
        { key: "B", label: "Dept" },
        { key: "C", label: "Scholar" },
        { key: "D", label: "Discipline" },
      ]
    );
    expect(summary).toBe("Sl. No.: 2 · Dept: CSE · Scholar: Dr. Mahesha Y");
  });

  it("blocks Coordinators from creating or closing queries (403 fail-closed)", async () => {
    const { POST } = await import("@/app/api/portal/queries/route");
    mockIdentity.mockResolvedValue({
      client: {},
      user: { id: "coord-1" },
      backendConfigured: true,
      error: null,
      membership: {
        user_id: "coord-1",
        full_name: "CSE Coordinator",
        role: "coordinator",
        department_id: "11111111-1111-4111-8111-111111111111",
        is_active: true,
      },
    });
    mockGetAdminSupabaseClient.mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: "22222222-2222-4222-8222-222222222222",
                department_id: "11111111-1111-4111-8111-111111111111",
                category_id: "cat-1",
                assigned_coordinator_id: "coord-1",
                status: "resolved",
              },
              error: null,
            }),
          }),
        }),
      }),
    });

    const createRes = await POST(
      new Request("http://localhost:3000/api/portal/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          categoryId: "cat-1",
          message: "Test forbidden create",
        }),
      })
    );
    expect(createRes.status).toBe(403);

    const closeRes = await POST(
      new Request("http://localhost:3000/api/portal/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "close",
          queryId: "22222222-2222-4222-8222-222222222222",
        }),
      })
    );
    expect(closeRes.status).toBe(403);
  });

  it("blocks HOD from raising a query on a record owned by another department (403)", async () => {
    const { POST } = await import("@/app/api/portal/queries/route");
    mockIdentity.mockResolvedValue({
      client: {},
      user: { id: "hod-cse" },
      backendConfigured: true,
      error: null,
      membership: {
        user_id: "hod-cse",
        full_name: "CSE HOD",
        role: "department_admin",
        department_id: "11111111-1111-4111-8111-111111111111",
        is_active: true,
      },
    });
    mockResolveCategoryMetadata.mockResolvedValue({
      id: "cat-1",
      module: "TLR_6",
      name: "SS PhD Data",
      view: "records",
      scope: "verified-department-and-category-assignment",
      fields: [{ key: "D", label: "Discipline" }],
    });
    mockGetAdminSupabaseClient.mockReturnValue({
      from: (table: string) => {
        if (table === "nirf_records") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "33333333-3333-4333-8333-333333333333",
                    category_id: "cat-1",
                    cycle_id: "44444444-4444-4444-8444-444444444444",
                    department_id: "99999999-9999-4999-8999-999999999999",
                    values: { D: "ECE" },
                    deleted_at: null,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      },
    });

    const res = await POST(
      new Request("http://localhost:3000/api/portal/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          categoryId: "cat-1",
          recordId: "33333333-3333-4333-8333-333333333333",
          fieldKey: "D",
          message: "Wrong department typo",
        }),
      })
    );
    expect(res.status).toBe(403);
  });

  it("includes additive migration SQL and dashboard/workbook wiring across all roles", () => {
    const root = process.cwd();
    const sql = fs.readFileSync(
      path.join(root, "supabase/migrations/20261217000009_nirf_queries.sql"),
      "utf8"
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.nirf_queries");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql.toUpperCase()).not.toMatch(/\b(DROP TABLE|TRUNCATE|DELETE FROM)\b/);

    const ws = fs.readFileSync(
      path.join(root, "src/components/category/category-module-workspace.tsx"),
      "utf8"
    );
    expect(ws).toContain("RaiseQueryModal");
    expect(ws).toContain("Raise Sheet Query");
    expect(ws).toContain("locateRecord");
    expect(ws).toContain("Mark Query Fixed");

    const coord = fs.readFileSync(
      path.join(root, "src/features/coordinator/coordinator-workspace.tsx"),
      "utf8"
    );
    expect(coord).toContain("QueriesTrackerPanel");
    expect(coord).toContain("Fix Flagged Mistake");

    const hod = fs.readFileSync(
      path.join(root, "src/features/department-admin/dept-admin-hub.tsx"),
      "utf8"
    );
    expect(hod).toContain("QueriesTrackerPanel");

    const hub = fs.readFileSync(
      path.join(root, "src/features/shared/institutional-dashboard-hub.tsx"),
      "utf8"
    );
    expect(hub).toContain("QueriesTrackerPanel");
  });
});
