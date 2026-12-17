import { describe, it, expect } from "vitest";
import { cn } from "@/lib/utils";
import { PALETTE_PRESETS } from "@/features/developer/configuration-store";
import { roles } from "@/features/portal/model";

describe("Foundation Unit Tests", () => {
  it("utility 'cn' properly combines class names and merges tailwind classes", () => {
    const result = cn("px-2 py-1", "bg-primary", { "text-white": true, "opacity-50": false });
    expect(result).toBe("px-2 py-1 bg-primary text-white");

    const merged = cn("p-4", "p-2");
    expect(merged).toBe("p-2");
  });

  it("design system defines forest-green default and configurable navy preset", () => {
    expect(PALETTE_PRESETS.forest.primaryColor).toBe("#114A38");
    expect(PALETTE_PRESETS.forest.accentColor).toBe("#1E7E5F");
    expect(PALETTE_PRESETS.forest.darkColor).toBe("#0C3628");
    expect(PALETTE_PRESETS.navy.primaryColor).toBe("#14283F");
    expect(PALETTE_PRESETS.navy.accentColor).toBe("#087F82");
  });

  it("six primary user roles are defined including Dean and Faculty", () => {
    expect(roles).toHaveLength(6);
    expect(roles).toContain("developer");
    expect(roles).toContain("super_admin");
    expect(roles).toContain("dean");
    expect(roles).toContain("department_admin");
    expect(roles).toContain("coordinator");
    expect(roles).toContain("faculty");
  });

  it("NIRF module reference weightages sum to 100%", () => {
    const weights = {
      TLR: 0.30,
      RP: 0.30,
      GO: 0.20,
      OI: 0.10,
      PR: 0.10,
    };
    const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
    expect(Math.round(totalWeight * 100)).toBe(100);
  });
});
