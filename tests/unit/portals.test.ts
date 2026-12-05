import { describe, it, expect } from "vitest";
import { ConfigurationEngine } from "@/features/developer/configuration-store";
import {
  categories,
  modules,
  categoryById,
  recordSchema,
  groupModulesByDepartment,
} from "@/features/portal/model";
import {
  buildRecordCountByCategoryMap,
  buildRecordCountByDepartmentMap,
  getCategoryUpdateStatus,
  getCoordinatorUpdateStatus,
  getDepartmentUpdateStatus,
  getModuleUpdateStatus,
} from "@/features/portal/update-status";
import {
  parseUploadJsonResponse,
  snapshotExcelFileAsBlob,
} from "@/lib/excel/upload-helper";
import { ExcelClientValidationError, ExcelEngine } from "@/lib/excel/excel-engine";
import { checkRateLimit } from "@/lib/rate-limit";
import { stripServerOnlyFormulaSpecs } from "@/features/portal/custom-modules-server";

describe("Phases 04-07: Configuration Studio, 36 Source Categories & Validation", () => {
  describe("Phase 04: Developer Portal Configuration Engine", () => {
    it("retrieves baseline forest-green configuration", () => {
      const branding = ConfigurationEngine.getBranding();
      expect(branding.institutionName).toBe("Maharaja Institute of Technology Mysore");
      expect(branding.palette).toBe("forest");
      expect(branding.primaryColor).toBe("#114A38");
      expect(branding.accentColor).toBe("#1E7E5F");
    });

    it("publishes new palette preset version and calculates accurate diff", () => {
      const prev = ConfigurationEngine.getBranding();
      const updated = {
        ...prev,
        portalName: "NIRF Institutional Data Portal 2026",
        palette: "navy" as const,
      };
      const diffs = ConfigurationEngine.diffBranding(prev, updated);
      expect(diffs.some((d) => d.field === "Theme Palette" && d.after === "navy")).toBe(true);

      const version = ConfigurationEngine.publishVersion(updated, "Switch to navy preset", "Developer");
      expect(version.branding.palette).toBe("navy");
      expect(version.branding.primaryColor).toBe("#14283F");
      expect(version.isCurrent).toBe(true);
    });

    it("rolls back to baseline v1.0.0 cleanly", () => {
      const rollbackOk = ConfigurationEngine.rollbackToVersion("v1.0.0");
      expect(rollbackOk).toBe(true);
      const current = ConfigurationEngine.getBranding();
      expect(current.palette).toBe("forest");
      expect(current.primaryColor).toBe("#114A38");
    });
  });

  describe("Phase 05-07: Exact 36 Workbook Categories from References", () => {
    it("catalog.json defines all 5 modules summing to 100% weightage and 36 sheets", () => {
      expect(modules).toHaveLength(5);
      expect(modules.reduce((s, m) => s + m.weight, 0)).toBe(100);
      expect(categories).toHaveLength(36);

      expect(categories.filter((c) => c.module === "TLR")).toHaveLength(7);
      expect(categories.filter((c) => c.module === "RP")).toHaveLength(9);
      expect(categories.filter((c) => c.module === "GO")).toHaveLength(6);
      expect(categories.filter((c) => c.module === "OI")).toHaveLength(7);
      expect(categories.filter((c) => c.module === "PR")).toHaveLength(7);
    });

    it("tlr-faculty-master includes all 24 real columns and blocks computed/invalid fields", () => {
      const facultyCat = categoryById("tlr-faculty-master")!;
      expect(facultyCat).toBeDefined();
      expect(facultyCat.fields).toHaveLength(24);
      expect(facultyCat.formulaCount).toBe(500);

      const schema = recordSchema(facultyCat);
      expect(schema.safeParse({}).success).toBe(false);
      // Computed column T ('Teaching Experience Category') must not be accepted as raw input
      expect(schema.safeParse({ C: "Faculty Name", T: "Injected" }).success).toBe(false);
      expect(schema.safeParse({ B: "CSE", C: "Dr. Test Faculty" }).success).toBe(true);
    });
  });

  describe("Cycle Update Status (Red Not Updated vs Blue Updated)", () => {
    it("excludes guidance and analytics sheets when determining strict module Updated (Blue) status", () => {
      const tlrCats = categories.filter((c) => c.module === "TLR");
      const writableTlr = tlrCats.filter(
        (c) => !["guidance", "analytics"].includes(c.view)
      );
      expect(writableTlr.length).toBeGreaterThan(0);

      // 0 records -> Not Updated (Red)
      const emptyCounts = buildRecordCountByCategoryMap([], "dept-cse");
      const emptyStatus = getModuleUpdateStatus(tlrCats, emptyCounts);
      expect(emptyStatus.state).toBe("not_updated");
      expect(emptyStatus.isUpdated).toBe(false);
      expect(emptyStatus.label).toBe("Not Updated");
      expect(emptyStatus.updatedCount).toBe(0);
      expect(emptyStatus.totalCount).toBe(writableTlr.length);

      // Partial writable sheets updated -> still Not Updated (Red) under strict rule
      const partialRows = [
        { category_id: writableTlr[0].id, department_id: "dept-cse", records: 5 },
      ];
      const partialStatus = getModuleUpdateStatus(
        tlrCats,
        buildRecordCountByCategoryMap(partialRows, "dept-cse")
      );
      expect(partialStatus.isUpdated).toBe(false);
      expect(partialStatus.state).toBe("not_updated");
      expect(partialStatus.updatedCount).toBe(1);
      expect(partialStatus.recordCount).toBe(5);

      // All writable sheets updated -> Updated (Blue), even with guidance/analytics having 0 rows
      const fullRows = writableTlr.map((c, i) => ({
        category_id: c.id,
        department_id: "dept-cse",
        records: i + 1,
      }));
      const fullStatus = getModuleUpdateStatus(
        tlrCats,
        buildRecordCountByCategoryMap(fullRows, "dept-cse")
      );
      expect(fullStatus.isUpdated).toBe(true);
      expect(fullStatus.state).toBe("updated");
      expect(fullStatus.label).toBe("Updated");
      expect(fullStatus.updatedCount).toBe(writableTlr.length);
    });

    it("tracks per-coordinator assigned sheet status and per-department scoping independently", () => {
      const catMap = new Map(categories.map((c) => [c.id, c]));
      const writable = categories
        .filter((c) => !["guidance", "analytics"].includes(c.view))
        .slice(0, 3);

      const overviewRows = [
        { category_id: writable[0].id, department_id: "dept-cse", records: 12 },
        { category_id: writable[1].id, department_id: "dept-ece", records: 4 },
      ];
      const cseCounts = buildRecordCountByCategoryMap(overviewRows, "dept-cse");
      const byDept = buildRecordCountByDepartmentMap(overviewRows);

      // Unassigned coordinator -> Not Updated (Red)
      const unassigned = getCoordinatorUpdateStatus([], catMap, cseCounts);
      expect(unassigned.state).toBe("not_updated");
      expect(unassigned.totalCount).toBe(0);

      // Coordinator A assigned only writable[0] in CSE -> Updated (Blue)
      const coordA = getCoordinatorUpdateStatus([writable[0].id], catMap, cseCounts);
      expect(coordA.state).toBe("updated");
      expect(coordA.isUpdated).toBe(true);
      expect(coordA.recordCount).toBe(12);

      // Coordinator B assigned writable[0] + writable[2] in CSE (writable[2] has 0 rows) -> Not Updated (Red)
      const coordB = getCoordinatorUpdateStatus(
        [writable[0].id, writable[2].id],
        catMap,
        cseCounts
      );
      expect(coordB.state).toBe("not_updated");
      expect(coordB.updatedCount).toBe(1);
      expect(coordB.totalCount).toBe(2);

      // Single worksheet status isolation across departments
      expect(getCategoryUpdateStatus(writable[0].id, cseCounts).state).toBe("updated");
      expect(
        getCategoryUpdateStatus(
          writable[0].id,
          byDept.get("dept-ece") || new Map<string, number>()
        ).state
      ).toBe("not_updated");

      // Department-level status respects module departmentIds allocation
      const customMods = modules.map((m) =>
        m.code === "TLR" ? { ...m, departmentIds: ["dept-cse"] } : { ...m, departmentIds: ["dept-other"] }
      );
      const tlrWritable = categories.filter(
        (c) => c.module === "TLR" && !["guidance", "analytics"].includes(c.view)
      );
      const fullTlrCounts = new Map(tlrWritable.map((c) => [c.id, 3]));
      const cseDeptStatus = getDepartmentUpdateStatus(
        "dept-cse",
        customMods,
        categories,
        fullTlrCounts
      );
      expect(cseDeptStatus.state).toBe("updated");
      expect(cseDeptStatus.updatedCount).toBe(tlrWritable.length);
    });
  });

  describe("Excel Upload Response Parsing Safety", () => {
    it("safely parses valid module JSON, truncated HTTP 200 bodies, and plain-text gateway errors", async () => {
      const valid = await parseUploadJsonResponse(
        new Response(JSON.stringify({ ok: true, module: { code: "OI_10" }, importedCount: 42 }), {
          status: 200,
        }),
        "Upload failed"
      );
      expect(valid.ok).toBe(true);
      expect(valid.data.module?.code).toBe("OI_10");
      expect(valid.data.importedCount).toBe(42);

      const truncated = await parseUploadJsonResponse(
        new Response("{\"ok\":true,\"mod", { status: 200 }),
        "Upload failed"
      );
      expect(truncated.ok).toBe(true);
      expect(truncated.data.module).toBeUndefined();

      const gatewayText = await parseUploadJsonResponse(
        new Response("Request Entity Too Large", { status: 413 }),
        "Upload failed"
      );
      expect(gatewayText.ok).toBe(false);
      expect(gatewayText.errorMessage).toContain("Request Entity Too Large");

      const htmlError = await parseUploadJsonResponse(
        new Response("<html><body>Gateway Timeout</body></html>", { status: 504 }),
        "Upload failed"
      );
      expect(htmlError.ok).toBe(false);
      expect(htmlError.errorMessage).toBe("Upload failed (HTTP 504)");
    });
  });

  describe("Performance & Rate-Limit Safeguards", () => {
    it("checkRateLimit enforces per-key quotas and returns bounded retryAfterSec", () => {
      const key = `vitest-rate-${Date.now()}-${Math.random()}`;
      expect(checkRateLimit(key, 2, 10_000)).toEqual({ allowed: true, retryAfterSec: 0 });
      expect(checkRateLimit(key, 2, 10_000)).toEqual({ allowed: true, retryAfterSec: 0 });
      const blocked = checkRateLimit(key, 2, 10_000);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
    });

    it("stripServerOnlyFormulaSpecs retains row-level fieldKey formulas while removing server-only summary specs", () => {
      const facultyCat = categoryById("tlr-faculty-master")!;
      const withMixedSpecs = [
        {
          ...facultyCat,
          formulaSpecs: [
            {
              cell: "G5",
              sheet: facultyCat.name,
              expression: "=SUM(G6:G20)",
              label: "Total",
            },
            {
              cell: "T5",
              sheet: facultyCat.name,
              expression: "=IF(S5>=15,\"Senior\",\"Junior\")",
              label: "Teaching Experience Category",
              fieldKey: "T",
            },
          ],
        },
      ];
      const stripped = stripServerOnlyFormulaSpecs(withMixedSpecs);
      expect(stripped[0].formulaSpecs).toHaveLength(1);
      expect(stripped[0].formulaSpecs?.[0]?.fieldKey).toBe("T");
    });

    it("groupModulesByDepartment groups Excel modules by department names cleanly and scopes selection", () => {
      const depts = [
        { id: "d-me", code: "ME", name: "Machine Engineering" },
        { id: "d-aiml", code: "AIML", name: "Artificial Intelligence" },
      ];
      const mods = [
        { code: "TLR", name: "Core TLR", departmentIds: [] },
        { code: "TLR_8", name: "ME Workbook", departmentIds: ["d-me"] },
        { code: "RP_2", name: "AIML Workbook", departmentIds: ["d-aiml"] },
      ];

      const allGroups = groupModulesByDepartment(mods, depts, null);
      expect(allGroups.map((g) => g.label)).toEqual([
        "AIML — Artificial Intelligence",
        "ME — Machine Engineering",
        "All Departments (Institutional)",
      ]);

      const meGroups = groupModulesByDepartment(
        mods.filter((m) => m.departmentIds.length === 0 || m.departmentIds.includes("d-me")),
        depts,
        "d-me"
      );
      expect(meGroups).toHaveLength(1);
      expect(meGroups[0].label).toBe("ME — Machine Engineering");
      expect(meGroups[0].modules.map((m) => m.code)).toEqual(["TLR", "TLR_8"]);
    });

    it("accepts OLE2 BIFF8 .xls workbooks cleanly, converts automatically, and preserves custom module schema", async () => {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([
          ["Sl. No.", "Faculty Name", "Experience"],
          [1, "Dr. Asha", "Ongoing"],
        ]),
        "Faculty Master"
      );
      const biff8Buf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "biff8" }));

      const biffFile = new File([biff8Buf], "1. NIRF_Faculty master.xlsx");
      const snapped = await snapshotExcelFileAsBlob(biffFile);
      expect(snapped.name).toBe("1. NIRF_Faculty master.xlsx");

      const emptyFile = new File([new Uint8Array([0x01])], "empty.xlsx");
      await expect(snapshotExcelFileAsBlob(emptyFile)).rejects.toThrow(/empty or corrupted/i);

      const parsed = await ExcelEngine.parseUploadedExcelModule(biff8Buf, {
        moduleCode: "FAC1",
        moduleName: "Faculty Master",
        filename: "1. NIRF_Faculty master.xlsx",
      });
      expect(parsed.categories).toHaveLength(1);
      expect(parsed.categories[0].name).toBe("Faculty Master");

      await expect(
        ExcelEngine.parseUploadedExcelModule(
          Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]),
          {
            moduleCode: "BAD1",
            moduleName: "Bad",
            filename: "bad.xlsx",
          }
        )
      ).rejects.toBeInstanceOf(ExcelClientValidationError);

      const customSchema = recordSchema(parsed.categories[0]);
      expect(customSchema.safeParse({ A: 1, B: "Dr. Asha", C: "Ongoing" }).success).toBe(true);

      const exportedBuf = await ExcelEngine.exportFromOfficialTemplate(
        biff8Buf,
        "FAC1",
        {
          [parsed.categories[0].id]: [{ A: 1, B: "Dr. Asha", C: "Ongoing" }],
        },
        parsed.categories,
        { clearExistingDataRows: true }
      );
      expect(exportedBuf.slice(0, 2).toString("ascii")).toBe("PK");
    });
  });
});
