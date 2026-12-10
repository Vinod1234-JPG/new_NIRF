import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  filterModulesAndCategoriesForCoordinator,
  filterOverviewByVisibleCategories,
  findEquivalentModuleInScope,
  sortCategoriesOrderWise,
  sortModulesOrderWise,
  sortRecordsSequentially,
  type Category,
  type PortalModule,
} from "@/features/portal/model";
import {
  buildRecordCountByCategoryMap,
  getCoordinatorUpdateStatus,
} from "@/features/portal/update-status";
import {
  invalidateCustomModulesSnapshotCache,
  isCategoryAllocatedToMembership,
  loadCustomModulesSnapshot,
} from "@/features/portal/custom-modules-server";
import {
  isRolePermittedForPath,
  matchProtectedRoute,
  sanitizeNextRedirectPath,
} from "@/lib/rbac";

function makeCategory(
  id: string,
  moduleCode: string,
  name: string,
  scope = "verified-department-and-category-assignment",
  view: Category["view"] = "records",
  sheetOrder = 0
): Category {
  return {
    id,
    module: moduleCode,
    name,
    description: `${moduleCode} · ${name}`,
    view,
    scope,
    dimension: "TLR",
    formulaCount: 0,
    fields: [
      { key: "A", label: "Sl. No.", type: "number", options: [], computed: false, department: false },
      { key: "B", label: "Department", type: "text", options: [], computed: false, department: true },
      { key: "C", label: "Name", type: "text", options: [], computed: false, department: false },
    ],
    capacity: 500,
    sheetOrder,
    isCustom: true,
  };
}

describe("Senior QA End-to-End Portal & Coordinator Verification", () => {
  it("exposes all HOD-assigned custom and NIRF Excel modules & categories to Coordinators in their department", () => {
    const deptMca = "67ff617e-9d27-4c9e-977d-320570626cf4";
    const deptMathe = "7c999910-ba87-4aa6-a064-1250005d39d6";

    const mods: PortalModule[] = [
      {
        code: "TLR_13",
        name: "NIRF TLR",
        description: "TLR",
        weight: 30,
        filename: "TLR.xlsx",
        count: 3,
        departmentIds: [deptMca],
        isCustom: true,
      },
      {
        code: "RESULTANALYSIS1S",
        name: "Result Analysis 1st Sem",
        description: "Custom",
        weight: 0,
        filename: "RESULTANALYSIS1S.xlsx",
        count: 2,
        departmentIds: [deptMca],
        isCustom: true,
      },
      {
        code: "1FACULTYMASTER",
        name: "NIRF Faculty master",
        description: "Shared All Depts",
        weight: 0,
        filename: "1FACULTYMASTER.xlsx",
        count: 2,
        departmentIds: [],
        isCustom: true,
      },
      {
        code: "MATHE_ONLY",
        name: "MATHE Only",
        description: "Other dept",
        weight: 0,
        filename: "MATHE.xlsx",
        count: 1,
        departmentIds: [deptMathe],
        isCustom: true,
      },
    ];

    const cats: Category[] = [
      makeCategory("tlr_13-read-me", "TLR_13", "Read Me", "authenticated-guidance", "guidance", 0),
      makeCategory("tlr_13-faculty-master", "TLR_13", "Faculty Master", "verified-department-and-category-assignment", "records", 1),
      makeCategory("tlr_13-ss-ug-pg-data", "TLR_13", "SS UG-PG Data", "verified-department-and-category-assignment", "records", 2),
      makeCategory("resultanalysis1s-data-entry", "RESULTANALYSIS1S", "Data Entry", "verified-department-and-category-assignment", "records", 0),
      makeCategory("resultanalysis1s-report", "RESULTANALYSIS1S", "Report", "verified-department-and-category-assignment", "records", 1),
      makeCategory("1facultymaster-faculty-master", "1FACULTYMASTER", "Faculty Master", "verified-department-and-category-assignment", "records", 0),
      makeCategory("mathe_only-sheet1", "MATHE_ONLY", "Sheet1", "verified-department-and-category-assignment", "records", 0),
    ];

    // HOD assigns TLR Faculty Master, custom RESULTANALYSIS1S sheets, and shared Faculty Master (plus attempts cross-dept)
    const assignedIds = [
      "tlr_13-faculty-master",
      "resultanalysis1s-data-entry",
      "resultanalysis1s-report",
      "1facultymaster-faculty-master",
      "mathe_only-sheet1",
      "tlr_13-read-me",
    ];

    const scoped = filterModulesAndCategoriesForCoordinator(mods, cats, deptMca, assignedIds);
    const orderedMods = sortModulesOrderWise(scoped.modules);
    const orderedCats = sortCategoriesOrderWise(scoped.categories, orderedMods);

    // Must show all 3 valid assigned modules (TLR_13, RESULTANALYSIS1S, 1FACULTYMASTER), exclude MATHE_ONLY
    expect(orderedMods.map((m) => m.code)).toContain("TLR_13");
    expect(orderedMods.map((m) => m.code)).toContain("RESULTANALYSIS1S");
    expect(orderedMods.map((m) => m.code)).toContain("1FACULTYMASTER");
    expect(orderedMods.map((m) => m.code)).not.toContain("MATHE_ONLY");

    // Guidance & cross-department sheets excluded; all 4 valid assigned sheets visible
    expect(orderedCats.map((c) => c.id)).toEqual([
      "tlr_13-faculty-master",
      "1facultymaster-faculty-master",
      "resultanalysis1s-data-entry",
      "resultanalysis1s-report",
    ]);

    const overviewRows = [
      { category_id: "tlr_13-faculty-master", department_id: deptMca, records: 10 },
      { category_id: "1facultymaster-faculty-master", department_id: deptMca, records: 15 },
      { category_id: "1facultymaster-faculty-master", department_id: deptMathe, records: 15 },
      { category_id: "resultanalysis1s-data-entry", department_id: deptMca, records: 118 },
    ];
    const scopedOverview = filterOverviewByVisibleCategories(overviewRows, orderedCats, deptMca);
    const countsByCat = buildRecordCountByCategoryMap(scopedOverview, deptMca);
    const coordStatus = getCoordinatorUpdateStatus(
      orderedCats.map((c) => c.id),
      new Map(orderedCats.map((c) => [c.id, c])),
      countsByCat
    );

    expect(countsByCat.get("1facultymaster-faculty-master")).toBe(15);
    expect(coordStatus.updatedCount).toBe(3);
    expect(coordStatus.totalCount).toBe(4);
    expect(coordStatus.recordCount).toBe(143);
    expect(coordStatus.state).toBe("not_updated");
  });

  it("enforces fail-closed coordinator & HOD category allocation verification", async () => {
    const deptMca = "67ff617e-9d27-4c9e-977d-320570626cf4";
    const deptMathe = "7c999910-ba87-4aa6-a064-1250005d39d6";

    const fakeSnapshot = {
      kind: "custom_modules",
      modules: [
        { code: "MOD_MCA", name: "MCA", description: "", weight: 0, filename: "mca.xlsx", count: 1, departmentIds: [deptMca] },
        { code: "MOD_MATHE", name: "MATHE", description: "", weight: 0, filename: "mathe.xlsx", count: 1, departmentIds: [deptMathe] },
      ],
      categories: [
        makeCategory("mod_mca-s1", "MOD_MCA", "S1"),
        makeCategory("mod_mathe-s1", "MOD_MATHE", "S1"),
      ],
    };

    const assignedSet = new Set(["mod_mca-s1"]);
    const mockClient = {
      from(table: string) {
        if (table === "nirf_config") {
          return {
            select() { return this; },
            contains() { return this; },
            order() { return this; },
            limit: async () => ({ data: [{ id: 999999, value: fakeSnapshot, created_at: "2026-12-05T00:00:00Z" }], error: null }),
          };
        }
        if (table === "nirf_assignments") {
          let cat = "";
          return {
            select() { return this; },
            eq(col: string, val: string) {
              if (col === "category_id") cat = val;
              return this;
            },
            maybeSingle: async () => ({
              data: assignedSet.has(cat) ? { category_id: cat } : null,
              error: null,
            }),
          };
        }
        return {};
      },
    } as unknown as Parameters<typeof loadCustomModulesSnapshot>[0];

    await loadCustomModulesSnapshot(mockClient, { maxAgeMs: 0 });

    const mcaCat = fakeSnapshot.categories[0];
    const matheCat = fakeSnapshot.categories[1];

    // Coordinator without department_id fails closed even on valid category
    expect(
      await isCategoryAllocatedToMembership(mockClient, mcaCat, {
        user_id: "coord-1",
        role: "coordinator",
        department_id: null,
      })
    ).toBe(false);

    // Coordinator with assigned MCA sheet succeeds
    expect(
      await isCategoryAllocatedToMembership(mockClient, mcaCat, {
        user_id: "coord-1",
        role: "coordinator",
        department_id: deptMca,
      })
    ).toBe(true);

    // Coordinator trying MATHE module fails closed
    expect(
      await isCategoryAllocatedToMembership(mockClient, matheCat, {
        user_id: "coord-1",
        role: "coordinator",
        department_id: deptMca,
      })
    ).toBe(false);

    // HOD trying MATHE module fails closed
    expect(
      await isCategoryAllocatedToMembership(mockClient, matheCat, {
        user_id: "hod-1",
        role: "department_admin",
        department_id: deptMca,
      })
    ).toBe(false);

    invalidateCustomModulesSnapshotCache();
  });

  it("preserves sequential Sl. No. sorting for Faculty Master records", () => {
    const fields = [
      { key: "A", label: "Sl. No." },
      { key: "C", label: "Faculty Name" },
    ];
    const sorted = sortRecordsSequentially(
      [
        { id: "b", values: { A: 10, C: "Dr. B" }, source_row: 14 },
        { id: "a", values: { A: 2, C: "Dr. A" }, source_row: 6 },
        { id: "c", values: { A: 1, C: "Dr. Srinivasa A H" }, source_row: 5 },
      ],
      fields
    );
    expect(sorted.map((r) => r.values.A)).toEqual([1, 2, 10]);
  });

  it("routes unauthenticated users cleanly to role login & enforces coordinator/HOD RBAC paths", () => {
    const coordRule = matchProtectedRoute("/coordinator");
    expect(coordRule?.login).toBe("/coordinator/login");
    expect(isRolePermittedForPath("coordinator", "/coordinator")).toBe(true);
    expect(isRolePermittedForPath("department_admin", "/coordinator")).toBe(true);
    expect(isRolePermittedForPath("coordinator", "/department-admin")).toBe(false);
    expect(sanitizeNextRedirectPath("/workbooks/1FACULTYMASTER", "coordinator")).toBe(
      "/workbooks/1FACULTYMASTER"
    );
  });

  it("prevents cycles-reference wipe and query-param tab lock in CategoryModuleWorkspace", () => {
    const wsPath = path.resolve(
      process.cwd(),
      "src/components/category/category-module-workspace.tsx"
    );
    const source = fs.readFileSync(wsPath, "utf8");
    // Ensure cycles change only adjusts formCycleId and never resets records or pagination
    expect(source).toContain("lastAppliedQueryCatRef");
    expect(source).toMatch(/useEffect\(\(\)\s*=>\s*\{\s*setPage\(0\);\s*setRenderLimit\(80\);\s*\},\s*\[activeCycleId,\s*activeDepartmentId\]\)/);
    expect(source).toContain("recordsQueryKey");
  });

  it("matches equivalent module when Super Admin or Dean switches departments while viewing a workbook", () => {
    const deptBModules: Array<Pick<PortalModule, "code" | "name" | "filename" | "weight">> = [
      { code: "RP_10", name: "NIRF RP", filename: "2.RP.xlsx", weight: 30 },
      { code: "TLR_12", name: "NIRF TLR", filename: "1.TLR.xlsx", weight: 30 },
      { code: "GO_10", name: "NIRF GO", filename: "3.GO.xlsx", weight: 20 },
    ];
    expect(findEquivalentModuleInScope("TLR_6", deptBModules)?.code).toBe("TLR_12");
    expect(findEquivalentModuleInScope("RP_AIML", deptBModules)?.code).toBe("RP_10");
    // Falls back to first module in target department when no base family matches (e.g., switching from TLR_6 to MATHE)
    const matheModules: Array<Pick<PortalModule, "code" | "name" | "filename" | "weight">> = [
      { code: "1FACULTYMASTER", name: "NIRF Faculty master", filename: "1.xlsx", weight: 0 },
    ];
    expect(findEquivalentModuleInScope("TLR_6", matheModules)?.code).toBe("1FACULTYMASTER");
    expect(findEquivalentModuleInScope("TLR_6", [])).toBeUndefined();
  });
});
