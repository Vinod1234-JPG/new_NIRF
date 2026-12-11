import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";
import {
  invalidateCustomModulesSnapshotCache,
  loadCustomModulesSnapshot,
  loadBrandingConfigRows,
} from "@/features/portal/custom-modules-server";
import { getPortalQueryClient } from "@/lib/query-client";

describe("Performance optimization invariants", () => {
  beforeEach(() => {
    invalidateCustomModulesSnapshotCache();
  });

  it("coalesces concurrent loadCustomModulesSnapshot calls into a single DB download", async () => {
    let resolveQuery!: (res: { data: Array<{ id: number; value: unknown; created_at: string }>; error: null }) => void;
    let queryCalls = 0;

    const mockClient = {
      from(table: string) {
        expect(table).toBe("nirf_config");
        return {
          select() {
            return this;
          },
          contains() {
            return this;
          },
          order() {
            return this;
          },
          limit() {
            queryCalls += 1;
            return new Promise((resolve) => {
              resolveQuery = resolve;
            });
          },
        };
      },
    } as unknown as Parameters<typeof loadCustomModulesSnapshot>[0];

    const p1 = loadCustomModulesSnapshot(mockClient, { maxAgeMs: 15_000 });
    const p2 = loadCustomModulesSnapshot(mockClient, { maxAgeMs: 15_000 });
    const p3 = loadCustomModulesSnapshot(mockClient, { maxAgeMs: 15_000 });

    resolveQuery({
      data: [
        {
          id: 501,
          created_at: "2026-12-10T00:00:00Z",
          value: { kind: "custom_modules", modules: [], categories: [] },
        },
      ],
      error: null,
    });

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(queryCalls).toBe(1);
    expect(r1.configId).toBe(501);
    expect(r2.configId).toBe(501);
    expect(r3.configId).toBe(501);

    // Subsequent call within maxAgeMs uses memory cache with 0 extra DB calls
    const r4 = await loadCustomModulesSnapshot(mockClient, { maxAgeMs: 15_000 });
    expect(queryCalls).toBe(1);
    expect(r4.configId).toBe(501);
  });

  it("caches branding config rows within TTL and clears on invalidation", async () => {
    const limitSpy = vi.fn().mockResolvedValue({
      data: [{ id: 1, value: { institutionName: "MIT Mysore" }, created_at: "2026-12-10T00:00:00Z" }],
      error: null,
    });
    const mockClient = {
      from() {
        return {
          select() {
            return this;
          },
          or() {
            return this;
          },
          order() {
            return this;
          },
          limit: limitSpy,
        };
      },
    } as unknown as Parameters<typeof loadBrandingConfigRows>[0];

    const first = await loadBrandingConfigRows(mockClient, 10);
    const second = await loadBrandingConfigRows(mockClient, 10);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(limitSpy).toHaveBeenCalledTimes(1);

    invalidateCustomModulesSnapshotCache();
    await loadBrandingConfigRows(mockClient, 10);
    expect(limitSpy).toHaveBeenCalledTimes(2);
  });

  it("configures React Query client with SWR caching and disabled focus spam", () => {
    const qc = getPortalQueryClient();
    const defaults = qc.getDefaultOptions().queries;
    expect(defaults?.staleTime).toBeGreaterThanOrEqual(60_000);
    expect(defaults?.refetchOnWindowFocus).toBe(false);
  });

  it("pins Vercel deployment and portal API routes to Mumbai (bom1) alongside additive SQL indexes", () => {
    const root = process.cwd();
    const vercelJson = JSON.parse(
      fs.readFileSync(path.join(root, "vercel.json"), "utf8")
    ) as { regions?: string[] };
    expect(vercelJson.regions).toEqual(["bom1"]);

    const routeFiles = [
      "src/app/api/portal/route.ts",
      "src/app/api/portal/departments/route.ts",
      "src/app/api/portal/formulas/route.ts",
      "src/app/api/portal/invite/route.ts",
      "src/app/api/portal/modules/route.ts",
      "src/app/api/portal/users/route.ts",
      "src/app/api/portal/workbook/route.ts",
    ];
    for (const rel of routeFiles) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      expect(content).toContain('preferredRegion = "bom1"');
    }

    const migrationSql = fs.readFileSync(
      path.join(root, "supabase/migrations/20261210000008_performance_optimization_v2.sql"),
      "utf8"
    );
    expect(migrationSql).toContain("idx_nirf_records_overview_cover");
    expect(migrationSql).toContain("idx_nirf_config_value_gin");
    expect(migrationSql).toContain("(SELECT auth.uid())");
    expect(migrationSql.toUpperCase()).not.toMatch(/\b(DROP TABLE|TRUNCATE|DELETE FROM)\b/);
  });

  it("hides Developer accounts from dashboard membership directories and provides password generator + copy in Developer Console", () => {
    const root = process.cwd();
    const portalRoute = fs.readFileSync(path.join(root, "src/app/api/portal/route.ts"), "utf8");
    const hub = fs.readFileSync(
      path.join(root, "src/features/shared/institutional-dashboard-hub.tsx"),
      "utf8"
    );
    const devPanel = fs.readFileSync(
      path.join(root, "src/features/developer/all-users-panel.tsx"),
      "utf8"
    );

    expect(portalRoute).toContain('.neq("role", "developer")');
    expect(hub).toContain('m.role !== "developer"');
    expect(devPanel).toContain("Generate Strong");
    expect(devPanel).toContain("Copy Credentials");
  });

  it("keeps workbook table mounted during background syncs and offers Confirm to All Dashboards after inline edits", () => {
    const wsPath = path.join(
      process.cwd(),
      "src/components/category/category-module-workspace.tsx"
    );
    const source = fs.readFileSync(wsPath, "utf8");
    expect(source).toContain("isLoadingData && modules.length === 0");
    expect(source).toContain("Confirm to All Dashboards");
    expect(source).toContain("pendingDashboardSync");
  });
});
