import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  DASHBOARD_MANUALS,
  type DashboardManualKey,
} from "@/features/manual/dashboard-manuals";

describe("Per-Dashboard User Manuals Isolation & Completeness", () => {
  const expectedKeys: DashboardManualKey[] = [
    "super_admin",
    "dean",
    "department_admin",
    "coordinator",
    "faculty",
    "workbook",
    "analytics",
    "evidence",
    "audit_logs",
    "developer",
  ];

  it("defines non-empty section-by-section and button-by-button guidance for all 9 dashboard contexts", () => {
    expect(Object.keys(DASHBOARD_MANUALS).sort()).toEqual([...expectedKeys].sort());
    for (const key of expectedKeys) {
      const m = DASHBOARD_MANUALS[key];
      expect(m.key).toBe(key);
      expect(m.title.length).toBeGreaterThan(8);
      expect(m.sections.length).toBeGreaterThanOrEqual(1);
      for (const sec of m.sections) {
        expect(sec.items.length).toBeGreaterThanOrEqual(2);
        for (const item of sec.items) {
          expect(item.label.trim().length).toBeGreaterThan(2);
          expect(item.description.trim().length).toBeGreaterThan(15);
        }
      }
    }
  });

  it("attaches strictly each dashboard's own manualKey across all UI surfaces", () => {
    const bindings: Array<{ relPath: string; expectedSnippet: string }> = [
      {
        relPath: "src/features/shared/institutional-dashboard-hub.tsx",
        expectedSnippet: 'manualKey={isSuperAdmin ? "super_admin" : "dean"}',
      },
      {
        relPath: "src/features/department-admin/dept-admin-hub.tsx",
        expectedSnippet: 'manualKey="department_admin"',
      },
      {
        relPath: "src/features/coordinator/coordinator-workspace.tsx",
        expectedSnippet: 'manualKey="coordinator"',
      },
      {
        relPath: "src/features/faculty/faculty-workspace.tsx",
        expectedSnippet: 'manualKey="faculty"',
      },
      {
        relPath: "src/components/category/category-module-workspace.tsx",
        expectedSnippet: 'manualKey="workbook"',
      },
      {
        relPath: "src/app/analytics/page.tsx",
        expectedSnippet: 'manualKey="analytics"',
      },
      {
        relPath: "src/app/evidence/page.tsx",
        expectedSnippet: 'manualKey="evidence"',
      },
      {
        relPath: "src/app/audit-logs/page.tsx",
        expectedSnippet: 'manualKey="audit_logs"',
      },
      {
        relPath: "src/features/developer/developer-console.tsx",
        expectedSnippet: 'manualKey="developer"',
      },
    ];

    for (const { relPath, expectedSnippet } of bindings) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
      const matches = src.match(/<DashboardManualButton\b/g) || [];
      expect(matches.length).toBe(1);
      expect(src).toContain(expectedSnippet);
    }
  });

  it("renders only the requested dashboard manual in DashboardManualButton", () => {
    const compSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/ui/dashboard-manual-button.tsx"),
      "utf8"
    );
    expect(compSrc).toContain("DASHBOARD_MANUALS[manualKey]");
  });
});
