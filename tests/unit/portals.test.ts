import { describe, it, expect } from "vitest";
import { ConfigurationEngine } from "@/features/developer/configuration-store";
import { categories, modules, categoryById, recordSchema } from "@/features/portal/model";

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
});
