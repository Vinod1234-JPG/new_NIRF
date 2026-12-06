import { describe, expect, it } from "vitest";
import type { Category, PortalModule } from "@/features/portal/model";
import {
  buildRecordCountByDepartmentMap,
  getDepartmentProgress,
  progressBand,
} from "@/features/portal/update-status";

const cat = (id: string, module: string, view = "table") => ({ id, module, view }) as unknown as Category;
const mod = (code: string, departmentIds?: string[]) =>
  ({ code, name: code, weight: 0, departmentIds }) as unknown as PortalModule;

describe("department update progress", () => {
  const modules = [mod("TLR"), mod("CSE_X", ["cse"]), mod("ECE_X", ["ece"])];
  const categories = [
    cat("t1", "TLR"),
    cat("t2", "TLR"),
    cat("tg", "TLR", "guidance"), // not counted: guidance sheet
    cat("c1", "CSE_X"),
    cat("c2", "CSE_X"),
    cat("e1", "ECE_X"),
  ];
  const counts = buildRecordCountByDepartmentMap([
    { category_id: "t1", department_id: "cse", records: 5 },
    { category_id: "t2", department_id: "cse", records: 2 },
    { category_id: "c1", department_id: "cse", records: 3 },
    { category_id: "t1", department_id: "ece", records: 4 },
    { category_id: "e1", department_id: "ece", records: 1 },
    { category_id: "t2", department_id: null, records: 9 }, // institution-level rows don't count for a department
  ]);

  it("counts a department's own and shared sheets, using only its own records", () => {
    expect(getDepartmentProgress("cse", modules, categories, counts)).toEqual({
      departmentId: "cse",
      sheetsUpdated: 3,
      sheetsTotal: 4,
      modulesUpdated: 1,
      modulesTotal: 2,
      records: 10,
      percent: 75,
    });
    const ece = getDepartmentProgress("ece", modules, categories, counts);
    expect([ece.sheetsUpdated, ece.sheetsTotal, ece.modulesUpdated, ece.percent]).toEqual([2, 3, 1, 66]);
  });

  it("shows 0% for a department with no data or no sheets", () => {
    expect(getDepartmentProgress("mech", modules, categories, counts).percent).toBe(0);
    expect(getDepartmentProgress("x", [], [], counts).percent).toBe(0);
  });

  it("rounds down so 100% only means every sheet is updated", () => {
    const many = Array.from({ length: 200 }, (_, i) => cat(`s${i}`, "TLR"));
    const almost = buildRecordCountByDepartmentMap(
      many.slice(0, 199).map((c) => ({ category_id: c.id, department_id: "cse", records: 1 }))
    );
    expect(getDepartmentProgress("cse", [mod("TLR")], many, almost).percent).toBe(99);
    expect(progressBand(100)).toBe("complete");
    expect(progressBand(99)).toBe("partial");
    expect(progressBand(50)).toBe("partial");
    expect(progressBand(49)).toBe("low");
  });
});
