import { describe, expect, it } from "vitest";
import type { Category } from "@/features/portal/model";
import { buildTemplateGroups, consolidateGroupRecords } from "@/features/portal/template-groups";

const f = (key: string, label: string, extra: Partial<Category["fields"][number]> = {}) => ({
  key, label, type: "text", options: [], computed: false, department: false, ...extra,
});
const cat = (module: string, name: string, fields: Category["fields"], view = "records"): Category =>
  ({ id: `${module}-${name}`.toLowerCase().replace(/\s+/g, "-"), module, name, view, scope: "verified-department-and-category-assignment", fields, headerRow: 4 } as unknown as Category);

const fppp = (m: string, swap = false) =>
  cat(m, "Research Funding", swap
    ? [f("A", "Sl. No."), f("B", "Department", { department: true }), f("C", "Receipt Date"), f("D", "Amount Actually Received (INR)")]
    : [f("A", "Sl. No."), f("B", "Department", { department: true }), f("C", "Amount Actually Received (INR)"), f("D", "Receipt Date")]);

const mods = [
  { code: "RP", name: "RP Data Collection", filename: "2. RP.xlsx", departmentIds: ["ai"] },
  { code: "RP_2", name: "RP Data Collection", filename: "2. RP (1).xlsx", departmentIds: ["me"] },
  { code: "RP_AIML", name: "RP Data Collection", filename: "2. RP.xlsx", departmentIds: ["aiml"] },
  { code: "TLR", name: "TLR Data Collection", filename: "1. TLR.xlsx", departmentIds: ["ai"] },
];
const cats = [
  cat("RP", "Read Me", [], "guidance"), fppp("RP"),
  cat("RP_2", "Read Me", [], "guidance"), fppp("RP_2"),
  cat("RP_AIML", "Read Me", [], "guidance"), fppp("RP_AIML", true),
  cat("TLR", "Faculty Master", [f("A", "Name")]),
];
const depts = [
  { id: "ai", code: "AI", name: "Artificial Intelligence" },
  { id: "aiml", code: "AIML", name: "AI & ML" },
  { id: "me", code: "ME", name: "Mechanical" },
];
type Rec = { category_id: string; department_id: string; values: Record<string, string | number>; created_at: string };

describe("College consolidated export", () => {
  it("groups each department's copy of the same template, including copies with moved columns", () => {
    const g = buildTemplateGroups(mods, cats);
    expect(g).toHaveLength(2);
    const rp = g.find((x) => x.code === "RP")!;
    expect(rp.moduleCodes.sort()).toEqual(["RP", "RP_2", "RP_AIML"]);
    expect(rp.departmentIds.sort()).toEqual(["ai", "aiml", "me"]);
  });

  it("keeps files with the same sheet names but different columns apart (Result Analysis semesters)", () => {
    const sem = (code: string, subjects: string[]) =>
      cat(code, "Data Entry", [f("A", "SL.NO"), f("B", "USN"), ...subjects.map((s, i) => f(String.fromCharCode(67 + i), s))]);
    const g = buildTemplateGroups(
      [
        { code: "RA1", name: "Result Analysis 1st sem", filename: "a.xlsx", departmentIds: ["mca"] },
        { code: "RA2", name: "Result Analysis 2nd sem", filename: "b.xlsx", departmentIds: ["mca"] },
        { code: "RA1_2", name: "Result Analysis 1st sem", filename: "c.xlsx", departmentIds: ["mca"] },
      ],
      [
        sem("RA1", ["M24MCA101 (IA)", "M24MCA101 (Ext)", "M24MCA102 (IA)", "M24MCA102 (Ext)"]),
        sem("RA2", ["M24MCA201 (IA)", "M24MCA201 (Ext)", "M24MCA202 (IA)", "M24MCA202 (Ext)"]),
        sem("RA1_2", ["M24MCA101 (IA)", "M24MCA101 (Ext)", "M24MCA102 (IA)", "M24MCA102 (Ext)"]),
      ]
    );
    expect(g.map((x) => x.moduleCodes)).toEqual([["RA1", "RA1_2"], ["RA2"]]);
  });

  it("puts every department's rows in one sheet by heading, numbering Sl. No. across the college", () => {
    const records: Rec[] = [
      { category_id: "rp_2-research-funding", department_id: "me", values: { A: 1, B: "Mechanical", C: 35000, D: "" }, created_at: "1" },
      { category_id: "rp_2-research-funding", department_id: "me", values: { A: 2, B: "Mechanical", C: 50000, D: "15/2/2025,06/09/2025" }, created_at: "2" },
      { category_id: "rp-research-funding", department_id: "ai", values: { A: 1, C: 20000, D: "2024-01-05" }, created_at: "3" },
      // AIML's copy has the two columns swapped: matched by heading, not letter.
      { category_id: "rp_aiml-research-funding", department_id: "aiml", values: { A: 1, B: "AIML", C: "2023-05-13", D: 10000 }, created_at: "4" },
    ];
    const out = consolidateGroupRecords({ baseCategories: cats.filter((c) => c.module === "RP"), groupCategories: cats, records, departments: depts });
    expect(out.extraColumns).toEqual({});
    expect(out.rows["rp-research-funding"]).toEqual([
      { A: 1, B: "Artificial Intelligence", C: 20000, D: "2024-01-05" },
      { A: 2, B: "AIML", C: 10000, D: "2023-05-13" },
      { A: 3, B: "Mechanical", C: 35000, D: "" },
      { A: 4, B: "Mechanical", C: 50000, D: "15/2/2025,06/09/2025" },
    ]);
  });

  it("adds a column a department inserted at the end instead of under another heading, plus Department", () => {
    // Base (ME) sheet: Programme in B. AI's copy inserted "Name" in B, pushing Programme to C.
    const base = cat("OI", "RD Student Origin", [f("A", "USN"), f("B", "Programme"), f("C", "Level")]);
    const aiCopy = cat("OI_2", "RD Student Origin", [f("A", "USN"), f("B", "Name"), f("C", "Programme"), f("D", "Level")]);
    const records: Rec[] = [
      { category_id: base.id, department_id: "me", values: { A: "ME01", B: "B.E. ME", C: "UG" }, created_at: "1" },
      { category_id: aiCopy.id, department_id: "ai", values: { A: "AI01", B: "ACHINTHYA H K", C: "B.E. AI", D: "UG" }, created_at: "2" },
    ];
    const out = consolidateGroupRecords({ baseCategories: [base], groupCategories: [base, aiCopy], records, departments: depts });
    expect(out.extraColumns[base.id]).toEqual(["Name", "Department"]);
    expect(out.rows[base.id]).toEqual([
      { A: "AI01", B: "B.E. AI", C: "UG", __extra0: "ACHINTHYA H K", __extra1: "Artificial Intelligence" },
      { A: "ME01", B: "B.E. ME", C: "UG", __extra1: "Mechanical" },
    ]);
  });
});
