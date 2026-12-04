import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import {
  MAX_EXCEL_MODULES,
  deduplicateModuleCode,
  deriveExcelModuleMeta,
  filterModulesAndCategoriesForCoordinator,
  filterModulesAndCategoriesForDepartment,
  filterOverviewByVisibleCategories,
  formatModuleDisplayName,
  inferDepartmentFromRelativePath,
  isModuleVisibleToDepartment,
  recordSchema,
  sortCategoriesOrderWise,
  sortModulesOrderWise,
  sortRecordsSequentially,
} from "@/features/portal/model";
import {
  SafeExcelEvaluator,
  formatFormulaDisplayValue,
} from "@/formula-engine/excel-evaluator";
import {
  canonicalRecordSignature,
  extractCustomModulesFromConfigRows,
  filterSnapshotForMembership,
  planDeduplicatedBulkInsert,
  resolveDepartmentTargetsForRow,
} from "@/features/portal/custom-modules-server";

describe("End-to-End Dynamic Admin Excel Module Lifecycle", () => {
  it("parses merged-banner and row-1 Excel sheets, validates rows, enforces department isolation, and round-trips export", async () => {
    const wb = new ExcelJS.Workbook();

    // Sheet 1: Guidance
    const readMe = wb.addWorksheet("Read Me");
    readMe.mergeCells("A1:B1");
    readMe.getCell("A1").value = "CUSTOM WORKBOOK INSTRUCTIONS";
    readMe.getRow(4).values = ["Section", "Responsibility"];
    readMe.getRow(5).values = ["1", "Department HOD reviews rows"];

    // Sheet 2: Merged banner + Row 4 column headers (NIRF-style)
    const placements = wb.addWorksheet("Placement Summary");
    placements.mergeCells("A1:E1");
    placements.getCell("A1").value = "ANNUAL PLACEMENT & SALARY REPORT";
    placements.getRow(4).values = [
      "Sl. No.",
      "Department",
      "Programme",
      "Students Placed",
      "Verification Date",
    ];
    placements.getRow(5).values = ["1", "CSE", "B.E. CSE", 120, "2026-03-15"];
    placements.getRow(6).values = ["2", "CSE", "M.Tech CSE", 18, "16/03/2026"];

    // Sheet 3: Standard Row-1 headers (arbitrary institutional Excel)
    const simple = wb.addWorksheet("Grants List");
    simple.getRow(1).values = ["Project Title", "Department", "Amount Received"];
    simple.getRow(2).values = ["AI Lab Grant", "CSE", 450000];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "GO26",
      moduleName: "Placement & Grants 2026",
      weight: 25,
      scope: "verified-department-and-category-assignment",
      filename: "GO26_Report.xlsx",
    });

    expect(parsed.module.code).toBe("GO26");
    expect(parsed.module.count).toBe(3);
    expect(parsed.categories).toHaveLength(3);

    const placementCat = parsed.categories.find((c) => c.name === "Placement Summary")!;
    const simpleCat = parsed.categories.find((c) => c.name === "Grants List")!;
    expect(placementCat.headerRow).toBe(4);
    expect(placementCat.fields.map((f) => f.label)).toEqual([
      "Sl. No.",
      "Department",
      "Programme",
      "Students Placed",
      "Verification Date",
    ]);
    expect(placementCat.fields.find((f) => f.key === "D")?.type).toBe("number");
    expect(placementCat.fields.find((f) => f.key === "E")?.type).toBe("date");
    expect(placementCat.fields.find((f) => f.key === "B")?.department).toBe(true);

    expect(simpleCat.headerRow).toBe(1);
    expect(simpleCat.fields.map((f) => f.label)).toEqual([
      "Project Title",
      "Department",
      "Amount Received",
    ]);

    // Validate full workbook import for authorized CSE HOD
    const validation = await ExcelEngine.validateFullWorkbook(
      buf,
      "GO26",
      "department_admin",
      "CSE",
      "Computer Science and Engineering",
      [],
      parsed.categories
    );

    expect(validation.isValid).toBe(true);
    expect(validation.addedCount).toBe(3);
    expect(validation.rejectedCount).toBe(0);

    // Uploaded custom modules accept rows regardless of cell department text (e.g. PhD in CSE working in ECE/AIML)
    const crossDeptCheck = await ExcelEngine.validateFullWorkbook(
      buf,
      "GO26",
      "department_admin",
      "ECE",
      "Electronics and Communication Engineering",
      [],
      parsed.categories
    );
    expect(crossDeptCheck.isValid).toBe(true);
    expect(crossDeptCheck.rejectedCount).toBe(0);
    expect(crossDeptCheck.addedCount).toBe(3);

    // Verify recordSchema accepts validated rows cleanly
    const schema = recordSchema(placementCat);
    const validRows = validation.sheetResults
      .find((s) => s.categoryId === placementCat.id)!
      .previewRows.map((r) => schema.parse(r.values));
    expect(validRows).toHaveLength(2);

    // Verify exact-template export populates rows at (headerRow + 1)
    const exportedBuf = await ExcelEngine.exportFromOfficialTemplate(
      buf,
      "GO26",
      {
        [placementCat.id]: [{ A: "99", B: "CSE", C: "B.E. AI", D: 64, E: "2026-04-01" }],
        [simpleCat.id]: [{ A: "Cloud Sandbox", B: "CSE", C: 250000 }],
      },
      parsed.categories
    );

    const reRead = new ExcelJS.Workbook();
    // @ts-expect-error - Buffer compatibility in ExcelJS
    await reRead.xlsx.load(exportedBuf);
    expect(reRead.getWorksheet("Placement Summary")!.getRow(5).getCell(3).value).toBe("B.E. AI");
    expect(reRead.getWorksheet("Grants List")!.getRow(2).getCell(1).value).toBe("Cloud Sandbox");
  });

  it("supports up to 200 Excel modules without filename/underscore prefix collisions", () => {
    expect(MAX_EXCEL_MODULES).toBe(200);

    const usedCodes: string[] = [];
    const nirfFiles = [
      "1. NIRF_Engineering_TLR_Teaching_Learning.xlsx",
      "2. NIRF_Engineering_RP_Research.xlsx",
      "3. NIRF_Engineering_GO_Graduation_Outcome_Data_Collection.xlsx",
      "4. NIRF_Engineering_OI_Outreach.xlsx",
      "5. NIRF_Engineering_PR_Perception.xlsx",
    ];
    const resolvedNirf = nirfFiles.map((f) => {
      const meta = deriveExcelModuleMeta(f, usedCodes);
      usedCodes.push(meta.code);
      return meta.code;
    });
    expect(resolvedNirf).toEqual(["TLR", "RP", "GO", "OI", "PR"]);

    const hundredCodes = new Set<string>();
    const allCodes: string[] = [];
    for (let i = 1; i <= MAX_EXCEL_MODULES; i++) {
      const fileName = `${i}. NIRF_Engineering_Department_Workbook_2026.xlsx`;
      const meta = deriveExcelModuleMeta(fileName, allCodes);
      expect(meta.code.length).toBeGreaterThan(0);
      expect(meta.code.length).toBeLessThanOrEqual(16);
      expect(hundredCodes.has(meta.code)).toBe(false);
      hundredCodes.add(meta.code);
      allCodes.push(meta.code);
    }
    expect(hundredCodes.size).toBe(200);
    expect(deduplicateModuleCode("NIRF_CUSTOM_LONG_CODE", ["NIRF_CUSTOM_LONG"])).not.toBe(
      "NIRF_CUSTOM_LONG"
    );
  });

  it("routes All Departments Excel import rows to matching department or across all departments", () => {
    const depts = [
      { id: "dept-cse", code: "CSE", name: "Computer Science and Engineering" },
      { id: "dept-ece", code: "ECE", name: "Electronics and Communication Engineering" },
      { id: "dept-me", code: "ME", name: "Mechanical Engineering" },
    ];

    // Row explicitly naming a department code or full name maps only to that department
    expect(
      resolveDepartmentTargetsForRow({ A: "1", B: "ece" }, "B", depts)
    ).toEqual([{ departmentId: "dept-ece", values: { A: "1", B: "ECE" } }]);

    expect(
      resolveDepartmentTargetsForRow(
        { A: "2", B: "Mechanical Engineering" },
        "B",
        depts
      )
    ).toEqual([{ departmentId: "dept-me", values: { A: "2", B: "ME" } }]);

    // Row without a department column or blank department fans out cleanly across all departments
    expect(
      resolveDepartmentTargetsForRow({ A: "3", B: "" }, "B", depts)
    ).toHaveLength(3);
    expect(
      resolveDepartmentTargetsForRow({ A: "4" }, undefined, depts).map(
        (t) => t.departmentId
      )
    ).toEqual(["dept-cse", "dept-ece", "dept-me"]);
  });

  it("restricts Excel module and worksheet visibility strictly to allocated department dashboards", () => {
    const mods = [
      { code: "RP", name: "Research Practice", description: "", weight: 30, filename: "rp.xlsx", count: 1, departmentIds: ["dept-me"] },
      { code: "TLR", name: "Teaching Learning", description: "", weight: 30, filename: "tlr.xlsx", count: 1, departmentIds: ["dept-cse"] },
      { code: "GO", name: "Graduation Outcome", description: "", weight: 20, filename: "go.xlsx", count: 1, departmentIds: [] },
    ];
    const cats = [
      { id: "rp-pub", module: "RP", name: "Publications", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500 },
      { id: "tlr-fac", module: "TLR", name: "Faculty", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500 },
      { id: "go-place", module: "GO", name: "Placement", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500 },
    ];

    expect(isModuleVisibleToDepartment(mods[0], "dept-me")).toBe(true);
    expect(isModuleVisibleToDepartment(mods[0], "dept-cse")).toBe(false);
    expect(isModuleVisibleToDepartment(mods[2], "dept-me")).toBe(true);

    // Mechanical HOD / Coordinator only sees RP (allocated to ME) + GO (All Departments), NEVER TLR (allocated only to CSE)
    const meView = filterModulesAndCategoriesForDepartment(mods, cats, "dept-me");
    expect(meView.modules.map((m) => m.code)).toEqual(["RP", "GO"]);
    expect(meView.categories.map((c) => c.id)).toEqual(["rp-pub", "go-place"]);

    // When all other modules are allocated to CSE/ECE and only RP is allocated to ME, ME sees strictly RP
    const strictMods = [
      { ...mods[0], departmentIds: ["dept-me"] },
      { ...mods[1], departmentIds: ["dept-cse"] },
      { ...mods[2], departmentIds: ["dept-ece"] },
    ];
    const strictMeView = filterModulesAndCategoriesForDepartment(strictMods, cats, "dept-me");
    expect(strictMeView.modules.map((m) => m.code)).toEqual(["RP"]);
    expect(strictMeView.categories.map((c) => c.id)).toEqual(["rp-pub"]);
  });

  it("restricts Coordinator visibility and template exports strictly to HOD-assigned worksheets", async () => {
    const mods = [
      { code: "PR", name: "Perception", description: "", weight: 10, filename: "pr.xlsx", count: 2, departmentIds: [] },
      { code: "RP", name: "Research Practice", description: "", weight: 30, filename: "rp.xlsx", count: 2, departmentIds: [] },
      { code: "TLR", name: "Teaching Learning", description: "", weight: 30, filename: "tlr.xlsx", count: 1, departmentIds: [] },
    ];
    const cats = [
      { id: "pr-survey", module: "PR", name: "Survey Readiness Evidence", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [{ key: "A", label: "Evidence", type: "text", options: [], computed: false, department: false }], capacity: 500, headerRow: 1 },
      { id: "pr-employer", module: "PR", name: "Employer Contacts", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
      { id: "rp-retract", module: "RP", name: "Retractions", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
      { id: "rp-pub", module: "RP", name: "Publications PU", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
      { id: "tlr-fac", module: "TLR", name: "Faculty Master", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
    ];

    const coordView = filterModulesAndCategoriesForCoordinator(mods, cats, "dept-cse", [
      "pr-survey",
      "rp-retract",
    ]);
    expect(coordView.modules.map((m) => m.code)).toEqual(["PR", "RP"]);
    expect(coordView.categories.map((c) => c.id)).toEqual(["pr-survey", "rp-retract"]);

    // Template download for Coordinator must strip unassigned worksheets
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Survey Readiness Evidence").getRow(1).values = ["Evidence"];
    wb.addWorksheet("Employer Contacts").getRow(1).values = ["Secret Contact"];
    const tplBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const assignedCats = coordView.categories.filter((c) => c.module === "PR");
    const exportedBuf = await ExcelEngine.exportFromOfficialTemplate(
      tplBuf,
      "PR",
      { "pr-survey": [{ A: "Accreditation PDF" }] },
      assignedCats,
      { restrictToProvidedCategories: true }
    );
    const outWb = new ExcelJS.Workbook();
    // @ts-expect-error - Buffer compatibility in ExcelJS
    await outWb.xlsx.load(exportedBuf);
    expect(outWb.worksheets.map((w) => w.name)).toEqual(["Survey Readiness Evidence"]);
    expect(outWb.getWorksheet("Survey Readiness Evidence")!.getRow(2).getCell(1).value).toBe(
      "Accreditation PDF"
    );
  });

  it("zeros out institutional and role overview counts when Excel modules are removed", () => {
    const rawOverview = [
      { category_id: "pr-survey", records: 120 },
      { category_id: "rp-pub", records: 1466 },
    ];

    const partial = filterOverviewByVisibleCategories(rawOverview, [{ id: "pr-survey" }]);
    expect(partial).toEqual([{ category_id: "pr-survey", records: 120 }]);

    // After removing all Excel modules, stale DB overview rows must never appear for Super Admin, Dean, HOD, or Coordinator
    const cleared = filterOverviewByVisibleCategories(rawOverview, []);
    expect(cleared).toEqual([]);
  });

  it("does not misclassify 'Verified by Department' as the primary department key and normalizes aliased departments", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Publications PU");
    sheet.getRow(1).values = [
      "Sl. No.",
      "Department",
      "Publication Title",
      "Verified by Department",
    ];
    sheet.getRow(2).values = ["1", "Mechanical Engineering", "Smart Materials Study", "Yes"];
    sheet.getRow(3).values = ["2", "Computer Science and Engineering", "AI System", "HOD Verified"];
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "RP",
      moduleName: "NIRF Engineering RP",
      weight: 30,
      scope: "verified-department-and-category-assignment",
      filename: "RP.xlsx",
    });

    const cat = parsed.categories[0]!;
    const deptFields = cat.fields.filter((f) => f.department);
    expect(deptFields.map((f) => f.label)).toEqual(["Department"]);
    expect(cat.fields.find((f) => f.label === "Verified by Department")?.department).toBe(false);

    const departments = [
      { id: "d-me", code: "ME", name: "Mechanical Engineering" },
      { id: "d-cse", code: "CSE", name: "Computer Science and Engineering" },
    ];
    const resolvedAll = resolveDepartmentTargetsForRow(
      { A: "1", B: "Mechanical", C: "Smart Materials Study", D: "Yes" },
      "B",
      departments
    );
    expect(resolvedAll).toEqual([
      {
        departmentId: "d-me",
        values: { A: "1", B: "ME", C: "Smart Materials Study", D: "Yes" },
      },
    ]);

    const resolvedSingle = resolveDepartmentTargetsForRow(
      { A: "2", B: "CSE", C: "AI System", D: "HOD Verified" },
      "B",
      [departments[0]]
    );
    expect(resolvedSingle).toEqual([]);
  });

  it("scopes Super Admin / Dean modules, worksheets, and overview counts to a selected department filter", () => {
    const mods = [
      { code: "TLR", name: "CSE TLR", description: "", weight: 30, filename: "tlr.xlsx", count: 1, departmentIds: ["dept-cse"] },
      { code: "TLR_2", name: "AI TLR", description: "", weight: 30, filename: "ai-tlr.xlsx", count: 1, departmentIds: ["dept-ai"] },
      { code: "RP_2", name: "AI RP", description: "", weight: 30, filename: "ai-rp.xlsx", count: 1, departmentIds: ["dept-ai"] },
    ];
    const cats = [
      { id: "tlr-fac", module: "TLR", name: "Faculty", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
      { id: "tlr2-fac", module: "TLR_2", name: "AI Faculty", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
      { id: "rp2-pub", module: "RP_2", name: "AI Pubs", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
    ];
    const rawOverview = [
      { category_id: "tlr-fac", department_id: "dept-cse", records: 30 },
      { category_id: "tlr2-fac", department_id: "dept-ai", records: 12 },
      { category_id: "tlr2-fac", department_id: "dept-cv", records: 5 },
    ];

    const aiScope = filterModulesAndCategoriesForDepartment(mods, cats, "dept-ai");
    expect(aiScope.modules.map((m) => m.code)).toEqual(["TLR_2", "RP_2"]);
    expect(filterOverviewByVisibleCategories(rawOverview, aiScope.categories, "dept-ai")).toEqual([
      { category_id: "tlr2-fac", department_id: "dept-ai", records: 12 },
    ]);

    const cvScope = filterModulesAndCategoriesForDepartment(mods, cats, "dept-cv");
    expect(cvScope.modules).toEqual([]);
    expect(filterOverviewByVisibleCategories(rawOverview, cvScope.categories, "dept-cv")).toEqual([]);
  });

  it("handles ExcelJS richText hyperlink and uncached formula cells without crashing on .trim()", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("GPH Placement");
    ws.getRow(1).values = ["Sl. No.", "Department", "Evidence Link", "Total"];
    ws.getCell("A2").value = 1;
    ws.getCell("B2").value = "DS";
    // Hyperlink with nested richText object (cell.text is not a primitive string in ExcelJS)
    ws.getCell("C2").value = {
      text: { richText: [{ text: "Offer Letter" }] },
      hyperlink: "https://example.edu/offer",
    } as unknown as ExcelJS.CellValue;
    ws.getCell("D2").value = { formula: "A2*10" };

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "GO",
      moduleName: "Graduation Outcomes",
      weight: 20,
      scope: "verified-department-and-category-assignment",
      filename: "3. GO.xlsx",
    });

    expect(parsed.categories).toHaveLength(1);

    const validation = await ExcelEngine.validateFullWorkbook(
      buf,
      "GO",
      "super_admin",
      null,
      null,
      [],
      parsed.categories
    );
    expect(validation.isValid).toBe(true);
    expect(validation.addedCount).toBe(1);
    expect(validation.sheetResults[0]?.previewRows[0]?.values.C).toBe("Offer Letter");
  });

  it("strips unselected worksheets and pre-existing source data rows on blank Coordinator template download", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Read Me").getRow(1).values = ["Instructions"];

    const employer = wb.addWorksheet("Employer Professional Contacts");
    employer.mergeCells("A1:D1");
    employer.getCell("A1").value = "EMPLOYER & PROFESSIONAL CONTACTS";
    employer.getRow(4).values = ["Contact ID", "Organisation", "Name", "Total"];
    employer.getRow(5).values = ["vinay@tejaspro.com", "TejasPro", "Vinay", { formula: "COUNTA(A5:C5)" }];
    employer.getRow(6).values = ["coo@ethnotech.in", "Ethnotech", "Harsha", 1];

    const pub = wb.addWorksheet("Publications PU");
    pub.getRow(4).values = ["Sl. No.", "Department", "Publication Title"];
    pub.getRow(5).values = [1, "CSE", "Existing Confidential Paper"];

    const tplBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(tplBuf, {
      moduleCode: "PR",
      moduleName: "Perception",
      weight: 10,
      scope: "verified-department-and-category-assignment",
      filename: "PR.xlsx",
    });

    const pubOnly = parsed.categories.filter((c) => c.name === "Publications PU");
    expect(pubOnly).toHaveLength(1);

    const exportedBuf = await ExcelEngine.exportFromOfficialTemplate(
      tplBuf,
      "PR",
      {},
      pubOnly,
      {
        restrictToProvidedCategories: true,
        clearExistingDataRows: true,
      }
    );

    const outWb = new ExcelJS.Workbook();
    // @ts-expect-error - Buffer compatibility in ExcelJS
    await outWb.xlsx.load(exportedBuf);

    // Strictly exports the single selected worksheet — no Read Me or Employer Contacts
    expect(outWb.worksheets.map((w) => w.name)).toEqual(["Publications PU"]);
    const outSheet = outWb.getWorksheet("Publications PU")!;
    // Header row preserved
    expect(outSheet.getRow(4).getCell(3).value).toBe("Publication Title");
    // Pre-existing row data stripped clean (template only, zero pre-filled details)
    expect(outSheet.getRow(5).getCell(1).value).toBeNull();
    expect(outSheet.getRow(5).getCell(2).value).toBeNull();
    expect(outSheet.getRow(5).getCell(3).value).toBeNull();
  });

  it("extracts latest custom modules and scopes assigned modules cleanly for any department HOD", () => {
    const extracted = extractCustomModulesFromConfigRows([
      {
        id: 144,
        value: {
          kind: "custom_modules",
          modules: [
            { code: "TLR_2", name: "AI TLR", description: "", weight: 30, filename: "tlr.xlsx", count: 1, departmentIds: ["dept-ai"] },
            { code: "TLR", name: "CSE TLR", description: "", weight: 30, filename: "cse.xlsx", count: 1, departmentIds: ["dept-cse"] },
          ],
          categories: [
            { id: "tlr2-fac", module: "TLR_2", name: "Faculty", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
            { id: "tlr-fac", module: "TLR", name: "Faculty", description: "", view: "records", scope: "verified-department-and-category-assignment", dimension: "A1:C10", formulaCount: 0, fields: [], capacity: 500, headerRow: 1 },
          ],
        },
      },
      { id: 1, value: { institutionName: "MIT Mysore", palette: "forest" } },
    ]);

    expect(extracted.foundCustom).toBe(true);
    expect(extracted.brandingRows).toHaveLength(1);
    const aiHodView = filterSnapshotForMembership(
      { modules: extracted.modules, categories: extracted.categories },
      { role: "department_admin", department_id: "dept-ai" }
    );
    expect(aiHodView.modules.map((m) => m.code)).toEqual(["TLR_2"]);
    expect(aiHodView.categories.map((c) => c.id)).toEqual(["tlr2-fac"]);
  });

  it("sorts modules order-wise (numbered filenames and TLR->RP->GO->OI->PR), avoids duplicate codes across departments, and formats clear titles", () => {
    const unordered = [
      { code: "PR", name: "Perception", description: "", weight: 10, filename: "5. NIRF_PR.xlsx", count: 1, departmentIds: ["d-cse"] },
      { code: "TLR", name: "TLR Data", description: "", weight: 30, filename: "1. NIRF_TLR.xlsx", count: 1, departmentIds: ["d-cse"] },
      { code: "GO", name: "Graduation", description: "", weight: 20, filename: "3. NIRF_GO.xlsx", count: 1, departmentIds: ["d-ai"] },
      { code: "RP", name: "Research", description: "", weight: 30, filename: "2. NIRF_RP.xlsx", count: 1, departmentIds: ["d-ai"] },
    ];
    const sorted = sortModulesOrderWise(unordered);
    expect(sorted.map((m) => m.code)).toEqual(["TLR", "RP", "GO", "PR"]);

    const cats = [
      { id: "c-go-2", module: "GO", name: "Summary", sheetOrder: 1 },
      { id: "c-tlr-1", module: "TLR", name: "Read Me", sheetOrder: 0 },
      { id: "c-go-1", module: "GO", name: "Placements", sheetOrder: 0 },
    ];
    expect(sortCategoriesOrderWise(cats, sorted).map((c) => c.id)).toEqual([
      "c-tlr-1",
      "c-go-1",
      "c-go-2",
    ]);

    const depts = [
      { id: "d-cse", code: "CSE" },
      { id: "d-ai", code: "AI" },
    ];
    expect(formatModuleDisplayName(sorted[0], depts, true)).toBe("TLR Data [CSE]");
    expect(formatModuleDisplayName(sorted[0], depts, false)).toBe("TLR Data");

    const aiMeta = deriveExcelModuleMeta("1. NIRF_Engineering_TLR.xlsx", ["TLR", "RP"], "AI");
    expect(aiMeta.code).toBe("TLR_AI");
  });

  it("extracts Excel formulas during upload parsing and automatically evaluates row + summary calculations safely without eval()", async () => {
    const wb = new ExcelJS.Workbook();
    const dataWs = wb.addWorksheet("Placement Data");
    dataWs.getRow(4).values = ["Sl. No.", "Department", "Graduated", "Placed", "Placement %"];
    dataWs.getCell("A5").value = 1;
    dataWs.getCell("B5").value = "AI";
    dataWs.getCell("C5").value = 100;
    dataWs.getCell("D5").value = 80;
    dataWs.getCell("E5").value = { formula: "D5/C5*100", result: 80 };

    const summaryWs = wb.addWorksheet("Summary Dashboard");
    summaryWs.getRow(4).values = ["Metric", "Value"];
    summaryWs.getCell("A5").value = "Total Placed";
    summaryWs.getCell("B5").value = { formula: "SUM('Placement Data'!D5:D100)", result: 80 };
    summaryWs.getCell("A6").value = "Average Graduated";
    summaryWs.getCell("B6").value = { formula: "AVERAGE('Placement Data'!C5:C100)", result: 100 };
    summaryWs.getCell("A7").value = "Circular Metric";
    summaryWs.getCell("B7").value = { formula: "B7+1", result: 0 };

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "GO_AI",
      moduleName: "AI Graduation Outcomes",
      weight: 20,
      scope: "verified-department-and-category-assignment",
      filename: "3. GO_AI.xlsx",
    });

    const dataCat = parsed.categories.find((c) => c.name === "Placement Data")!;
    const sumCat = parsed.categories.find((c) => c.name === "Summary Dashboard")!;
    expect(dataCat.formulaSpecs?.some((s) => s.fieldKey === "E")).toBe(true);
    expect(sumCat.formulaSpecs?.length).toBeGreaterThanOrEqual(3);

    // Evaluate against live database rows (two department records)
    const report = SafeExcelEvaluator.evaluateModule("GO_AI", parsed.categories, {
      [dataCat.id]: [
        { A: 1, B: "AI", C: 100, D: 85 },
        { A: 2, B: "AI", C: 120, D: 95 },
      ],
    });

    expect(
      SafeExcelEvaluator.evaluateRowFormula("D5/C5*100", { C: 120, D: 96 }, 5)
    ).toBe(80);
    const totalPlaced = report.formulaResults.find((r) => r.label === "Total Placed");
    const avgGrad = report.formulaResults.find((r) => r.label === "Average Graduated");
    const circ = report.formulaResults.find((r) => r.label === "Circular Metric");
    expect(totalPlaced?.value).toBe(180);
    expect(totalPlaced?.status).toBe("CALCULATED");
    expect(avgGrad?.value).toBe(110);
    expect(circ?.status).toBe("QUARANTINED_DEFECT");
    expect(report.quarantinedCount).toBe(1);
  });

  it("sorts scrambled batch records sequentially (1, 2, 3, ..., 78, 79) and formats Placement % (Np) & Higher Studies % (Nhs) accurately", async () => {
    const fields = [
      { key: "A", label: "Sl. No.", type: "text", options: [], computed: false, department: false },
      { key: "B", label: "Department", type: "text", options: [], computed: false, department: true },
      { key: "F", label: "Total Graduating Students (denominator)", type: "number", options: [], computed: false, department: false },
      { key: "G", label: "Students Placed (unique headcount)", type: "number", options: [], computed: false, department: false },
      { key: "H", label: "Placement % (Np)", type: "text", options: [], computed: true, department: false, isPercent: true },
      { key: "I", label: "Students Selected for Higher Studies (unique headcount)", type: "number", options: [], computed: false, department: false },
      { key: "J", label: "Higher Studies % (Nhs)", type: "text", options: [], computed: true, department: false, isPercent: true },
    ];

    const scrambled = [
      { id: "r5", values: { A: "78", B: "CSE", F: 100, G: 50, I: 10 }, updated_at: "2026-12-03T10:00:05Z" },
      { id: "r2", values: { A: "2", B: "CSE", F: 136, G: 32, I: 18 }, updated_at: "2026-12-03T10:00:02Z" },
      { id: "r4", values: { A: "76", B: "CSE", F: 100, G: 40, I: 5 }, updated_at: "2026-12-03T10:00:04Z" },
      { id: "r1", values: { A: "1", B: "CSE", F: 203, G: 87, I: 15 }, updated_at: "2026-12-03T10:00:01Z" },
      { id: "r3", values: { A: "3", B: "CSE", F: 136, G: 19, I: 1 }, updated_at: "2026-12-03T10:00:03Z" },
    ];

    const ordered = sortRecordsSequentially(scrambled, fields);
    expect(ordered.map((r) => r.values.A)).toEqual(["1", "2", "3", "76", "78"]);

    // Verify percentage calculation on both `=G5/F5` (0.00% format) and `=G5/F5*100`
    const npRaw = SafeExcelEvaluator.evaluateRowFormula("G5/F5", ordered[0].values, 5);
    const nhsRaw = SafeExcelEvaluator.evaluateRowFormula("I5/F5*100", ordered[0].values, 5);
    expect(formatFormulaDisplayValue(npRaw, { isPercent: true, expression: "G5/F5", label: "Placement % (Np)" })).toBe("42.86%");
    expect(formatFormulaDisplayValue(nhsRaw, { isPercent: true, expression: "I5/F5*100", label: "Higher Studies % (Nhs)" })).toBe("7.39%");
  });

  it("handles Master Data workbooks verbatim: mixed date statuses, spaced doc refs, Row 4 vs Row 5 headers, floating sidebars, 2-row subheaders, folder dept mapping, and OLE2 guard", async () => {
    const wb = new ExcelJS.Workbook();

    // 1) Mixed dates & status words ("Pending", "Relieved") + spaced IDs beyond row 20
    const facWs = wb.addWorksheet("Faculty Master");
    facWs.getRow(4).values = [
      "Sl. No.",
      "Department",
      "Faculty Name",
      "Document Reference",
      "Date of Joining",
      "Date of Relieving",
    ];
    for (let i = 1; i <= 25; i++) {
      facWs.getRow(4 + i).values = [
        i,
        "CV",
        `Prof ${i}`,
        i <= 21 ? 675757414100 + i : "6049 0238 4678",
        new Date("2020-07-15T00:00:00Z"),
        i === 24 ? "Relieved" : i === 25 ? "Pending" : null,
      ];
    }

    // 2) Student sheet with USN row 5 + floating right-hand calculation box separated by empty col
    const oiWs = wb.addWorksheet("RD Student Origin");
    oiWs.getRow(4).values = [
      "USN",
      "Programme",
      "Origin category (Indian/Foreign)",
      "Document Reference",
      null,
      "RD calculations",
      null,
    ];
    for (let i = 1; i <= 35; i++) {
      oiWs.getRow(4 + i).values = [
        `4MH25BA${String(i).padStart(3, "0")}`,
        "MBA",
        "Indian",
        "Available",
        null,
        i === 1 ? "Total enrolled students" : undefined,
        i === 1 ? { formula: "COUNTA(A5:A500)", result: 35 } : undefined,
      ];
    }

    // 3) 2-row grouped header Report sheet referencing Data Entry
    const repWs = wb.addWorksheet("Report");
    repWs.getRow(5).values = ["SL.NO", "USN", "STUDENT NAME", "22MCA41", "22MCA41", "22MCA41"];
    repWs.getRow(6).values = ["SL.NO", "USN", "STUDENT NAME", "I", "E", "T"];
    repWs.getRow(7).values = [
      1,
      { formula: "'Data Entry'!B7", result: "4MH22MC001" },
      { formula: "'Data Entry'!C7", result: "ABHISHEK K C" },
      { formula: "'Data Entry'!D7", result: 40 },
      { formula: "'Data Entry'!E7", result: 35 },
      { formula: "D7+E7", result: 75 },
    ];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "MASTER",
      moduleName: "Master Check",
      weight: 30,
      scope: "verified-department-and-category-assignment",
      filename: "1. Master.xlsx",
    });

    const facCat = parsed.categories.find((c) => c.name === "Faculty Master")!;
    expect(facCat.fields.find((f) => f.key === "D")?.type).toBe("text");
    expect(facCat.fields.find((f) => f.key === "F")?.type).toBe("text");

    const oiCat = parsed.categories.find((c) => c.name === "RD Student Origin")!;
    expect(oiCat.headerRow).toBe(4);
    expect(oiCat.fields.map((f) => f.key)).toEqual(["A", "B", "C", "D"]);
    expect(oiCat.formulaSpecs?.some((s) => s.label === "Total enrolled students")).toBe(true);

    const repCat = parsed.categories.find((c) => c.name === "Report")!;
    expect(repCat.headerRow).toBe(6);
    expect(repCat.fields.find((f) => f.key === "B")?.computed).toBe(false);
    expect(repCat.fields.find((f) => f.key === "D")?.label).toBe("22MCA41 (I)");

    const fullVal = await ExcelEngine.validateFullWorkbook(
      buf,
      "MASTER",
      "super_admin",
      null,
      null,
      [],
      parsed.categories
    );
    expect(fullVal.isValid).toBe(true);
    expect(fullVal.sheetResults.find((s) => s.sheetName === "Faculty Master")?.addedCount).toBe(25);
    expect(fullVal.sheetResults.find((s) => s.sheetName === "RD Student Origin")?.addedCount).toBe(35);
    expect(fullVal.sheetResults.find((s) => s.sheetName === "Report")?.addedCount).toBe(1);

    // Folder matching & capacity check
    expect(MAX_EXCEL_MODULES).toBeGreaterThanOrEqual(200);
    const depts = [
      { id: "d-ai", code: "AI", name: "Artificial Intelligence" },
      { id: "d-ds", code: "DS", name: "Data Science" },
      { id: "d-me", code: "ME", name: "Mechanical Engineering" },
    ];
    expect(inferDepartmentFromRelativePath("NIRF Master Data/Data Science/2.xlsx", depts)?.code).toBe("DS");
    expect(inferDepartmentFromRelativePath("NIRF Master Data/AI_ Done/Criteria 1.xlsx", depts)?.code).toBe("AI");
    expect(inferDepartmentFromRelativePath("NIRF Master Data/Mechanical/1.xlsx", depts)?.code).toBe("ME");

    // OLE2 encrypted/legacy signature detection
    const fakeOle2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    await expect(
      ExcelEngine.parseUploadedExcelModule(fakeOle2, {
        moduleCode: "MATH",
        moduleName: "Math",
        filename: "1. NIRF_Faculty master.xlsx",
      })
    ).rejects.toThrow(/password-protected/i);
  });

  it("allows HOD/Coordinator import on department-allocated sheets without a Department column (e.g. 874-row ESCS) and keeps OI Summary at headerRow 4", async () => {
    const wb = new ExcelJS.Workbook();
    const escs = wb.addWorksheet("ESCS Fee Reimbursement");
    escs.getRow(4).values = [
      "Student ID (masked)",
      "Programme",
      "Academic year",
      "UG year of Study",
      "Annual tuition fee (₹)",
      "Institution tuition reimbursement (₹)",
    ];
    for (let i = 1; i <= 50; i++) {
      escs.getRow(4 + i).values = [`23240020${i}`, "B.E. CSE", "2023-24", "SECOND", 0, 20000];
    }

    const oiSum = wb.addWorksheet("OI Summary");
    oiSum.getRow(4).values = ["Component / indicator", "Raw value / ratio", "Score (marks)", "Method / validation note"];
    oiSum.getRow(5).values = ["RD fraction", { formula: "'RD Student Origin'!M8", result: 1 }, null, "Notes"];
    oiSum.getRow(11).values = ["WD student component", { formula: "'WD Student Gender'!J8", result: 30 }, null, "15*(NWS/50)"];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "OI_CSE",
      moduleName: "OI CSE",
      weight: 10,
      scope: "verified-department-and-category-assignment",
      filename: "4. OI.xlsx",
    });

    const escsCat = parsed.categories.find((c) => c.name === "ESCS Fee Reimbursement")!;
    const sumCat = parsed.categories.find((c) => c.name === "OI Summary")!;
    expect(sumCat.headerRow).toBe(4);

    // Must not falsely reject "B.E. CSE" in Programme (col B) as wrong department for CSE HOD
    const hodImport = await ExcelEngine.validateImport(
      buf,
      "OI_CSE",
      "CSE",
      escsCat.id,
      "Computer Science and Engineering",
      parsed.categories
    );
    expect(hodImport.isValid).toBe(true);
    expect(hodImport.addedCount).toBe(50);
    expect(hodImport.rejectedCount).toBe(0);
  });

  it("prevents duplicate row inserts on re-upload/re-import and heals pre-existing [1, 1, 2, 2] duplicates", () => {
    const incoming = [
      { departmentId: "dept-aiml", values: { A: "1", B: "AIML", C: "B.E. CSE", F: 60 } },
      { departmentId: "dept-aiml", values: { A: "2", B: "AIML", C: "B.E. CSE", F: 60 } },
    ];

    // 1. Fresh DB -> inserts both rows
    const freshPlan = planDeduplicatedBulkInsert([], incoming);
    expect(freshPlan.itemsToInsert).toHaveLength(2);
    expect(freshPlan.skippedDuplicates).toBe(0);
    expect(freshPlan.excessDuplicateIds).toEqual([]);

    // 2. Identical DB already populated (key order / spacing / string-vs-number differences normalized)
    const exactExisting = [
      { id: "id-1", department_id: "dept-aiml", values: { F: "60", A: 1, C: " B.E. CSE ", B: "AIML" } },
      { id: "id-2", department_id: "dept-aiml", values: { A: 2, B: "AIML", C: "B.E. CSE", F: 60 } },
    ];
    expect(canonicalRecordSignature(exactExisting[0].values)).toBe(
      canonicalRecordSignature(incoming[0].values)
    );
    const reimportPlan = planDeduplicatedBulkInsert(exactExisting, incoming);
    expect(reimportPlan.itemsToInsert).toHaveLength(0);
    expect(reimportPlan.skippedDuplicates).toBe(2);
    expect(reimportPlan.excessDuplicateIds).toEqual([]);

    // 3. Pre-existing [1, 1, 2, 2] DB state -> skips inserting & archives the 2 extra duplicate IDs
    const duplicatedExisting = [
      { id: "row-1a", department_id: "dept-aiml", values: { A: 1, B: "AIML", C: "B.E. CSE", F: 60 } },
      { id: "row-1b", department_id: "dept-aiml", values: { A: 1, B: "AIML", C: "B.E. CSE", F: 60 } },
      { id: "row-2a", department_id: "dept-aiml", values: { A: 2, B: "AIML", C: "B.E. CSE", F: 60 } },
      { id: "row-2b", department_id: "dept-aiml", values: { A: 2, B: "AIML", C: "B.E. CSE", F: 60 } },
    ];
    const healPlan = planDeduplicatedBulkInsert(duplicatedExisting, incoming);
    expect(healPlan.itemsToInsert).toHaveLength(0);
    expect(healPlan.skippedDuplicates).toBe(2);
    expect(healPlan.excessDuplicateIds).toEqual(["row-1b", "row-2b"]);
  });

  it("evaluates cross-sheet FRU/FSR/FQE Dashboard & categorical string formulas and preserves sharedFormula on export", async () => {
    const wb = new ExcelJS.Workbook();

    const ugpg = wb.addWorksheet("SS UG-PG Data");
    ugpg.getRow(4).values = ["Sl. No.", "Department", "Intake"];
    ugpg.getRow(5).values = [1, "CSE", 120];
    ugpg.getRow(6).values = [2, "CSE", 60];

    const phd = wb.addWorksheet("SS PhD Data");
    phd.getRow(4).values = ["Sl. No.", "Department", "Counted?"];
    phd.getRow(5).values = [1, "CSE", "Yes"];

    const fac = wb.addWorksheet("Faculty Master");
    fac.getRow(4).values = ["Sl. No.", "Department", "Experience (Yrs)", "Band"];
    fac.getRow(5).values = [1, "CSE", 10, { formula: 'IF(C5<=8,"Up to 8 years","Above 8 years")', result: "Above 8 years" }];
    fac.getRow(6).values = [2, "CSE", 4, { sharedFormula: "D5", result: "Up to 8 years" }];

    const fsrLock = wb.addWorksheet("FSR Denominator_Locked");
    fsrLock.getRow(4).values = ["Component", "Value"];
    fsrLock.getRow(5).values = ["NT", { formula: "SUM('SS UG-PG Data'!C5:C10)", result: 180 }];
    fsrLock.getRow(6).values = ["Np", { formula: "COUNTIF('SS PhD Data'!C5:C10,\"Yes\")", result: 1 }];
    fsrLock.getRow(7).values = ["N", { formula: "SUM(B5:B6)", result: 181 }];

    const fru = wb.addWorksheet("FRU Data");
    fru.getRow(4).values = ["Year", "Capital Expenditure", "Students", "Cap/Student"];
    fru.getRow(5).values = ["FY1", 200000, 100, { formula: "IFERROR(B5/C5,0)", result: 2000 }];
    fru.getRow(6).values = ["FY2", 400000, 100, { formula: "IFERROR(B6/C6,0)", result: 4000 }];
    fru.getRow(9).values = ["BC Avg", { formula: "AVERAGE(D5:D6)", result: 3000 }, null, null];

    const dash = wb.addWorksheet("TLR Dashboard");
    dash.getRow(4).values = ["Component", "Value"];
    dash.getRow(5).values = ["N = NT + Np", { formula: "'FSR Denominator_Locked'!B7", result: 181 }];
    dash.getRow(6).values = ["BC", { formula: "'FRU Data'!B9", result: 3000 }];
    dash.getRow(7).values = ["Senior Faculty", { formula: "COUNTIF('Faculty Master'!D5:D20,\"Above 8 years\")", result: 1 }];
    dash.getRow(8).values = ["Req Faculty Ref", { formula: "B12", result: 33 }];
    dash.getRow(12).values = ["Req Faculty Input", 33];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "TLR_TEST",
      moduleName: "TLR E2E Test",
      weight: 30,
      scope: "verified-department-and-category-assignment",
      filename: "1. TLR_Test.xlsx",
    });

    const fruCat = parsed.categories.find((c) => c.name === "FRU Data")!;
    expect(fruCat.fields.find((f) => f.key === "B")?.computed).toBe(false);
    expect(fruCat.fields.find((f) => f.key === "D")?.computed).toBe(true);

    const facCat = parsed.categories.find((c) => c.name === "Faculty Master")!;
    const dashCat = parsed.categories.find((c) => c.name === "TLR Dashboard")!;
    const ugCat = parsed.categories.find((c) => c.name === "SS UG-PG Data")!;
    const phdCat = parsed.categories.find((c) => c.name === "SS PhD Data")!;

    const report = SafeExcelEvaluator.evaluateModule("TLR_TEST", parsed.categories, {
      [ugCat.id]: [
        { A: 1, B: "CSE", C: 120, __sourceRow: 5 },
        { A: 2, B: "CSE", C: 60, __sourceRow: 6 },
      ],
      [phdCat.id]: [{ A: 1, B: "CSE", C: "Yes", __sourceRow: 5 }],
      [facCat.id]: [
        { A: 1, B: "CSE", C: 10, __sourceRow: 5 },
        { A: 2, B: "CSE", C: 4, __sourceRow: 6 },
      ],
      [fruCat.id]: [
        { A: "FY1", B: 200000, C: 100, __sourceRow: 5 },
        { A: "FY2", B: 400000, C: 100, __sourceRow: 6 },
      ],
      [dashCat.id]: [{ A: "Req Faculty Input", B: 33, __sourceRow: 12 }],
    });

    expect(report.formulaResults.find((r) => r.sheet === "Faculty Master" && r.cell === "D (rows)")?.status).toBe("CALCULATED");
    expect(report.formulaResults.find((r) => r.sheet === "TLR Dashboard" && r.cell === "B5")?.value).toBe(181);
    expect(report.formulaResults.find((r) => r.sheet === "TLR Dashboard" && r.cell === "B6")?.value).toBe(3000);
    expect(report.formulaResults.find((r) => r.sheet === "TLR Dashboard" && r.cell === "B7")?.value).toBe(1);
    expect(report.formulaResults.find((r) => r.sheet === "TLR Dashboard" && r.cell === "B8")?.value).toBe(33);

    // Export must keep sharedFormula cell D6 intact
    const exported = await ExcelEngine.exportFromOfficialTemplate(
      buf,
      "TLR_TEST",
      { [facCat.id]: [{ A: 1, B: "CSE", C: 10 }, { A: 2, B: "CSE", C: 4 }] },
      parsed.categories
    );
    const outWb = new ExcelJS.Workbook();
    // @ts-expect-error - Buffer compatibility
    await outWb.xlsx.load(exported);
    const d6 = outWb.getWorksheet("Faculty Master")!.getCell("D6").value as { sharedFormula?: string };
    expect(d6?.sharedFormula).toBe("D5");
  });

  it("preserves custom Excel department text and negative numbers verbatim as-it-is without altering source data", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Custom Metrics");
    ws.getRow(1).values = ["Department", "Metric", "Delta Variance"];
    ws.getRow(2).values = ["Computer Science and Engineering", "Budget Drift", -15.5];
    ws.getRow(3).values = ["CSE", "Growth", 42];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "CUSTOM_RAW",
      moduleName: "Custom Raw Excel",
      weight: 0,
      scope: "verified-department-and-category-assignment",
      filename: "Custom.xlsx",
    });

    const cat = parsed.categories[0]!;
    const validated = await ExcelEngine.validateImport(
      buf,
      "CUSTOM_RAW",
      "CSE",
      cat.id,
      "Computer Science and Engineering",
      parsed.categories
    );

    expect(validated.isValid).toBe(true);
    expect(validated.addedCount).toBe(2);
    expect(validated.previewRows[0]!.values.A).toBe("Computer Science and Engineering");
    expect(validated.previewRows[0]!.values.C).toBe(-15.5);

    const schema = recordSchema(cat);
    expect(schema.safeParse(validated.previewRows[0]!.values).success).toBe(true);
  });

  it("preserves raw department text, short repeated cells (e.g. 0|0|0), and sourceRow metadata for as-it-is ingestion", async () => {
    const depts = [
      { id: "dept-ece", code: "ECE", name: "Electronics & Communication Engineering" },
    ];
    const resolvedVerbatim = resolveDepartmentTargetsForRow(
      { A: "1", B: "Electronics & Communication Engineering" },
      "B",
      depts,
      true
    );
    expect(resolvedVerbatim).toHaveLength(1);
    expect(resolvedVerbatim[0]?.departmentId).toBe("dept-ece");
    expect(resolvedVerbatim[0]?.values.B).toBe("Electronics & Communication Engineering");

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("As-Is Matrix");
    ws.addRow(["Sl. No.", "Col A", "Col B", "Col C"]);
    ws.addRow([1, 0, 0, 0]);
    ws.addRow([2, "CSE", "CSE", "CSE"]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "CUST_ASIS",
      moduleName: "As-Is Matrix",
      weight: 10,
      scope: "institutional",
      filename: "AS_IS_TEST.xlsx",
    });
    const val = await ExcelEngine.validateImport(
      buf,
      "CUST_ASIS",
      null,
      parsed.categories[0]!.id,
      null,
      parsed.categories
    );
    expect(val.isValid).toBe(true);
    expect(val.addedCount).toBe(2);
    expect(val.previewRows.map((r) => r.values.A)).toEqual([1, 2]);
    expect(val.previewRows[0]?.values.B).toBe("0");
    expect(val.previewRows[0]?.values.C).toBe("0");
    expect(val.previewRows[1]?.values.B).toBe("CSE");

    const plan = planDeduplicatedBulkInsert(
      [],
      val.previewRows.map((r) => ({
        departmentId: null,
        values: r.values,
        sourceRow: r.rowIndex,
      }))
    );
    expect(plan.itemsToInsert).toHaveLength(2);
    expect(plan.itemsToInsert.map((i) => i.sourceRow)).toEqual([2, 3]);
  });

  it("preserves floating RD calculation sidebars, summary sheet labels, and recalculates formula cached results on export", async () => {
    const wb = new ExcelJS.Workbook();
    const wsRd = wb.addWorksheet("RD Student Origin");
    wsRd.getRow(1).values = ["RD - REGION DIVERSITY"];
    wsRd.getRow(4).values = [
      "USN",
      "Department",
      "Level",
      "Year",
      "Sem",
      "Origin category",
      "State/UT",
      "Country",
      "Basis/source",
      "Document Reference",
      null,
      "RD calculations",
    ];
    wsRd.getRow(5).values = [
      "4MH23CS001",
      "CSE",
      "UG",
      "III",
      "V",
      "Indian",
      "Haryana",
      null,
      "Permanent Residential Address",
      "Criteria 4",
      null,
      "Total enrolled students",
      { formula: "COUNTA(A5:A504)", result: 2 },
    ];
    wsRd.getRow(6).values = [
      "4MH23CS002",
      "CSE",
      "UG",
      "III",
      "V",
      "Indian",
      "West Bengal",
      null,
      "Permanent Residential Address",
      "Criteria 4",
      null,
      "Students from other Indian states/UTs",
      { formula: 'COUNTIFS(F5:F504,"Indian",G5:G504,"<>",G5:G504,"<>Karnataka")', result: 2 },
    ];
    wsRd.getRow(7).values = [
      null, null, null, null, null, null, null, null, null, null, null,
      "Students from other countries",
      { formula: 'COUNTIF(F5:F504,"Foreign")', result: 0 },
    ];
    wsRd.getRow(8).values = [
      null, null, null, null, null, null, null, null, null, null, null,
      "Indian state diversity fraction",
      { formula: "IFERROR(M6/M5,0)", result: 1 },
    ];
    wsRd.getRow(9).values = [
      null, null, null, null, null, null, null, null, null, null, null,
      "Foreign student fraction",
      { formula: "IFERROR(M7/M5,0)", result: 0 },
    ];
    wsRd.getRow(10).values = [
      null, null, null, null, null, null, null, null, null, null, null,
      "RD raw score before any official normalization",
      { formula: "25*M8+5*M9", result: 25 },
    ];
    wsRd.getRow(12).getCell(12).value = "Validation";
    wsRd.getRow(13).getCell(12).value = "Confirm whether the current NIRF cycle defines other states by domicile.";

    const wsSummary = wb.addWorksheet("OI Summary");
    wsSummary.getRow(1).values = ["OI Summary"];
    wsSummary.getRow(4).values = ["Component / indicator", "Raw value / ratio", "Score", "Method / note"];
    wsSummary.getRow(5).values = [
      "RD - provisional raw score",
      { formula: "'RD Student Origin'!M10", result: 25 },
      null,
      "25 * other-state + 5 * foreign",
    ];

    const templateBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(templateBuf, {
      moduleCode: "CUST_OI",
      moduleName: "OI Export Test",
      weight: 10,
      scope: "verified-department-and-category-assignment",
      filename: "OI_EXPORT_TEST.xlsx",
    });

    const rdCat = parsed.categories.find((c) => c.name === "RD Student Origin")!;
    const exportedBuf = await ExcelEngine.exportFromOfficialTemplate(
      templateBuf,
      "CUST_OI",
      {
        [rdCat.id]: [
          { A: "4MH23CS001", B: "CSE", C: "UG", D: "III", E: "V", F: "Indian", G: "Karnataka", I: "Permanent Address", J: "Doc 1" },
          { A: "4MH23CS002", B: "CSE", C: "UG", D: "III", E: "V", F: "Indian", G: "Haryana", I: "Permanent Address", J: "Doc 2" },
          { A: "4MH23CS003", B: "CSE", C: "UG", D: "III", E: "V", F: "Foreign", H: "Nepal", I: "Passport", J: "Doc 3" },
        ],
      },
      parsed.categories,
      {
        restrictToProvidedCategories: false,
        clearExistingDataRows: true,
      }
    );

    const outWb = new ExcelJS.Workbook();
    await outWb.xlsx.load(new Uint8Array(exportedBuf).buffer);
    const outRd = outWb.getWorksheet("RD Student Origin")!;
    const outSummary = outWb.getWorksheet("OI Summary")!;

    // Sidebar calculation labels and validation note must stay intact
    expect(outRd.getRow(5).getCell(12).value).toBe("Total enrolled students");
    expect(outRd.getRow(6).getCell(12).value).toBe("Students from other Indian states/UTs");
    expect(outRd.getRow(7).getCell(12).value).toBe("Students from other countries");
    expect(outRd.getRow(8).getCell(12).value).toBe("Indian state diversity fraction");
    expect(outRd.getRow(9).getCell(12).value).toBe("Foreign student fraction");
    expect(outRd.getRow(10).getCell(12).value).toBe("RD raw score before any official normalization");
    expect(outRd.getRow(12).getCell(12).value).toBe("Validation");
    expect(outRd.getRow(13).getCell(12).value).toBe(
      "Confirm whether the current NIRF cycle defines other states by domicile."
    );

    // Exported formula cells must preserve formula strings AND update cached results live
    const m5 = outRd.getRow(5).getCell(13).value as { formula: string; result?: number };
    const m6 = outRd.getRow(6).getCell(13).value as { formula: string; result?: number };
    const m7 = outRd.getRow(7).getCell(13).value as { formula: string; result?: number };
    const m10 = outRd.getRow(10).getCell(13).value as { formula: string; result?: number };
    expect(m5.formula).toBe("COUNTA(A5:A504)");
    expect(m5.result).toBe(3);
    expect(m6.result).toBe(1);
    expect(m7.result).toBe(1);
    expect(m10.result).toBe(10);

    // Summary sheet labels and cross-sheet recalculated result must stay intact
    expect(outSummary.getRow(5).getCell(1).value).toBe("RD - provisional raw score");
    expect(outSummary.getRow(5).getCell(4).value).toBe("25 * other-state + 5 * foreign");
    const sumB5 = outSummary.getRow(5).getCell(2).value as { formula: string; result?: number };
    expect(sumB5.formula).toBe("'RD Student Origin'!M10");
    expect(sumB5.result).toBe(10);
  });

  it("never drops Academic Peer Contacts ('Department / discipline'), SS PhD Data ('MRF' + 'CSE'), or dept aliases on import", async () => {
    const wb = new ExcelJS.Workbook();
    const wsPeer = wb.addWorksheet("Academic Peer Contacts");
    wsPeer.getRow(4).values = [
      "Contact ID",
      "Name",
      "Designation",
      "Institution",
      "Department / discipline",
      "Institution type",
      "Status",
    ];
    wsPeer.getRow(5).values = [
      { text: "peer1@example.edu", hyperlink: "mailto:peer1@example.edu" },
      "Dr. Suresh L",
      "Professor and HOD",
      "RNS Institute of Technology",
      "Education",
      "Engineering college",
      "Verified",
    ];

    const wsPhd = wb.addWorksheet("SS PhD Data");
    wsPhd.getRow(4).values = [
      "Sl. No.",
      "Department / Research Centre",
      "Scholar",
      "Mode",
      "Programme",
      "Include",
    ];
    wsPhd.getRow(5).values = [1, "MRF", "Scholar 01", "Part-time", "CSE", "Yes"];

    const wsFac = wb.addWorksheet("Faculty Master");
    wsFac.getRow(4).values = ["Sl. No.", "Department (Administrative Mapping)", "Faculty Name"];
    wsFac.getRow(5).values = [1, "CSE-AI&ML", "Prof. Alpha"];
    wsFac.getRow(6).values = [2, "Dean-Academics", "Dr. Dean"];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "PR_MIX",
      moduleName: "PR and TLR Mix",
      weight: 20,
      scope: "verified-department-and-category-assignment",
      filename: "PR_MIX.xlsx",
    });

    const peerCat = parsed.categories.find((c) => c.name === "Academic Peer Contacts")!;
    expect(peerCat.fields.find((f) => f.label === "Department / discipline")?.department).toBe(false);

    // Pre-existing DB snapshots that previously marked "Department / discipline" as department: true must self-heal
    const sanitized = extractCustomModulesFromConfigRows([
      {
        value: {
          kind: "custom_modules",
          modules: [parsed.module],
          categories: [
            {
              ...peerCat,
              fields: peerCat.fields.map((f) =>
                f.label === "Department / discipline" ? { ...f, department: true } : f
              ),
            },
          ],
        },
      },
    ]);
    expect(sanitized.categories[0]?.fields.find((f) => f.label === "Department / discipline")?.department).toBe(false);

    const depts = [
      { id: "d-cse", code: "CSE", name: "Computer Science & Engineering" },
      { id: "d-aiml", code: "AIML", name: "Artificial Intelligence & Machine Learning" },
    ];

    // Academic Peer Contacts routes cleanly with zero dropped rows
    const peerVal = await ExcelEngine.validateImport(buf, "PR_MIX", null, peerCat.id, null, parsed.categories);
    expect(peerVal.addedCount).toBe(1);
    expect(
      resolveDepartmentTargetsForRow(peerVal.previewRows[0]!.values, undefined, depts, true)
    ).toHaveLength(2);

    // SS PhD Data with B="MRF", E="CSE" passes HOD validation for CSE and routes to CSE under All Departments
    const phdCat = parsed.categories.find((c) => c.name === "SS PhD Data")!;
    const phdHodVal = await ExcelEngine.validateImport(
      buf,
      "PR_MIX",
      "CSE",
      phdCat.id,
      "Computer Science & Engineering",
      parsed.categories
    );
    expect(phdHodVal.isValid).toBe(true);
    expect(phdHodVal.addedCount).toBe(1);
    const phdDeptKey = phdCat.fields.find((f) => f.department)?.key;
    expect(
      resolveDepartmentTargetsForRow(phdHodVal.previewRows[0]!.values, phdDeptKey, depts, true)
    ).toEqual([
      {
        departmentId: "d-cse",
        values: expect.objectContaining({ B: "MRF", E: "CSE" }),
      },
    ]);

    // Faculty Master resolves aliases (CSE-AI&ML -> AIML) and retains unmatched institutional entries (Dean-Academics -> null)
    const facCat = parsed.categories.find((c) => c.name === "Faculty Master")!;
    const facDeptKey = facCat.fields.find((f) => f.department)?.key;
    expect(
      resolveDepartmentTargetsForRow({ A: 1, B: "CSE-AI&ML", C: "Prof. Alpha" }, facDeptKey, depts, true)
    ).toEqual([{ departmentId: "d-aiml", values: { A: 1, B: "CSE-AI&ML", C: "Prof. Alpha" } }]);
    expect(
      resolveDepartmentTargetsForRow({ A: 2, B: "Dean-Academics", C: "Dr. Dean" }, facDeptKey, depts, true)
    ).toEqual([{ departmentId: null, values: { A: 2, B: "Dean-Academics", C: "Dr. Dean" } }]);

    // AIML HOD/Coordinator uploading SS PhD Data where scholars did PhD in "CSE" accepts all rows under AIML verbatim
    const wbAiml = new ExcelJS.Workbook();
    const wsAimlPhd = wbAiml.addWorksheet("SS PhD Data");
    wsAimlPhd.getRow(4).values = ["Sl. No.", "Department / Research Centre", "Scholar", "Mode", "Programme", "Include"];
    wsAimlPhd.getRow(5).values = [1, "CSE", "Prof. Working in AIML", "Part-time", "CSE", "Yes"];
    const aimlBuf = Buffer.from(await wbAiml.xlsx.writeBuffer());
    const parsedAiml = await ExcelEngine.parseUploadedExcelModule(aimlBuf, {
      moduleCode: "TLR_AIML",
      moduleName: "TLR AIML",
      weight: 30,
      scope: "verified-department-and-category-assignment",
      filename: "TLR_AIML.xlsx",
    });
    const aimlRes = await ExcelEngine.validateFullWorkbook(
      aimlBuf,
      "TLR_AIML",
      "department_admin",
      "AIML",
      "Artificial Intelligence & Machine Learning",
      [],
      parsedAiml.categories
    );
    expect(aimlRes.isValid).toBe(true);
    expect(aimlRes.rejectedCount).toBe(0);
    expect(aimlRes.addedCount).toBe(1);
    expect(aimlRes.sheetResults[0]?.previewRows[0]?.values.B).toBe("CSE");
  });

  it("isolates formula evaluations and overview counts strictly per selected cycle with zero cross-cycle leakage", async () => {
    const wb = new ExcelJS.Workbook();
    const wsFru = wb.addWorksheet("FRU Data");
    wsFru.getRow(4).values = [
      "Financial Year",
      "Capital Expenditure",
      "Exclude building?",
      "Operational Expenditure",
      "Exclude hostel?",
      "Engineering Student Count",
      "Capital per Student",
      "Operational per Student",
    ];
    wsFru.getRow(5).values = [
      "FY1",
      1000000,
      "Yes",
      500000,
      "Yes",
      100,
      { formula: "IFERROR(B5/F5,0)", result: 10000 },
      { formula: "IFERROR(D5/F5,0)", result: 5000 },
    ];
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "TLR_CYC",
      moduleName: "TLR Cycle Test",
      weight: 30,
      scope: "verified-department-and-category-assignment",
      filename: "TLR_CYC.xlsx",
    });

    const fruCat = parsed.categories[0]!;
    // Cycle 2025 has data -> calculated values reflect Cycle 2025 ONLY
    const eval2025 = SafeExcelEvaluator.evaluateModule("TLR_CYC", parsed.categories, {
      [fruCat.id]: [{ A: "FY1", B: 1000000, C: "Yes", D: 500000, E: "Yes", F: 100 }],
    });
    expect(eval2025.sheetRollups[0]?.recordCount).toBe(1);
    expect(eval2025.formulaResults.find((r) => r.cell.startsWith("G"))?.value).toBe(10000);

    // Cycle 2026 has 0 records -> must NOT leak Cycle 2025 records or cached template values
    const eval2026 = SafeExcelEvaluator.evaluateModule("TLR_CYC", parsed.categories, {});
    expect(eval2026.sheetRollups).toHaveLength(0);
    expect(eval2026.calculatedCount).toBe(0);
  });

  it("preserves TLR Dashboard FRU score row (R32) and evaluates formula-range 0s instead of Pending Inputs/dash", async () => {
    const wb = new ExcelJS.Workbook();
    const wsFru = wb.addWorksheet("FRU Data");
    wsFru.getRow(4).values = [
      "Financial Year",
      "Capital Expenditure",
      "Exclude building?",
      "Operational Expenditure",
      "Exclude hostel?",
      "Engineering Student Count",
      "Capital per Student",
      "Operational per Student",
    ];
    wsFru.getRow(5).values = ["Previous FY 1", 0, "yes", 0, "yes", 0, { formula: "IFERROR(B5/F5,0)" }, { formula: "IFERROR(D5/F5,0)" }];
    wsFru.getRow(6).values = ["Previous FY 2", 0, "yes", 0, "yes", 0, { formula: "IFERROR(B6/F6,0)" }, { formula: "IFERROR(D6/F6,0)" }];
    wsFru.getRow(7).values = ["Previous FY 3", 0, "yes", 0, "yes", 0, { formula: "IFERROR(B7/F7,0)" }, { formula: "IFERROR(D7/F7,0)" }];
    wsFru.getRow(9).values = ["BC – Average annual capital expenditure", { formula: "AVERAGE(G5:G7)" }, "Note"];
    wsFru.mergeCells("C9:H9");
    wsFru.getRow(11).values = ["FRU score", null, "Merged footer note on FRU Data"];
    wsFru.mergeCells("C11:H11");

    const wsDash = wb.addWorksheet("TLR Dashboard");
    wsDash.getRow(4).values = ["TLR Component", "Primary data / indicator", "Consolidated value", "Marks available", "Score / status"];
    wsDash.getRow(5).values = ["C. FQE", "FQE = FQ + FE", { formula: "IFERROR(0/1,0)" }, 20, "Calc"];
    wsDash.getRow(6).values = ["D. FRU", "BC – capital expenditure/student", { formula: "'FRU Data'!B9" }, 30, "Avg"];
    wsDash.getRow(7).values = ["FQE score", null, { formula: "C5" }, null, null];
    wsDash.getRow(8).values = ["FRU score", null, { formula: "'FRU Data'!B9" }, null, null];
    wsDash.getRow(9).values = ["TLR total (provisional)", null, { formula: "SUM(C7:C8)" }, null, null];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
      moduleCode: "TLR_FRU",
      moduleName: "TLR FRU Zero Test",
      weight: 30,
      scope: "verified-department-and-category-assignment",
      filename: "TLR_FRU.xlsx",
    });

    const fruCat = parsed.categories.find((c) => c.name === "FRU Data")!;
    const dashCat = parsed.categories.find((c) => c.name === "TLR Dashboard")!;

    const wbVal = await ExcelEngine.validateFullWorkbook(buf, "TLR_FRU", "super_admin", null, null, [], parsed.categories);
    const fruSheet = wbVal.sheetResults.find((s) => s.sheetName === "FRU Data")!;
    const dashSheet = wbVal.sheetResults.find((s) => s.sheetName === "TLR Dashboard")!;

    // FRU Data ignores trailing calculation footer banner "FRU score", while TLR Dashboard keeps ALL 5 rows including "FRU score"
    expect(fruSheet.addedCount).toBe(3);
    expect(dashSheet.addedCount).toBe(5);
    expect(dashSheet.previewRows.map((r) => r.values.A)).toEqual([
      "C. FQE",
      "D. FRU",
      "FQE score",
      "FRU score",
      "TLR total (provisional)",
    ]);

    const rep = SafeExcelEvaluator.evaluateModule("TLR_FRU", parsed.categories, {
      [fruCat.id]: fruSheet.previewRows.map((r) => ({ ...r.values, __sourceRow: r.rowIndex })),
      [dashCat.id]: dashSheet.previewRows.map((r) => ({ ...r.values, __sourceRow: r.rowIndex })),
    });
    const c6 = rep.formulaResults.find((f) => f.sheet === "TLR Dashboard" && f.cell === "C6");
    const c7 = rep.formulaResults.find((f) => f.sheet === "TLR Dashboard" && f.cell === "C7");
    const c8 = rep.formulaResults.find((f) => f.sheet === "TLR Dashboard" && f.cell === "C8");
    expect(c6?.value).toBe(0);
    expect(c6?.formattedValue).toBe("0");
    expect(c7?.value).toBe(0);
    expect(c7?.formattedValue).toBe("0");
    expect(c8?.value).toBe(0);
    expect(c8?.formattedValue).toBe("0");
  });
});
