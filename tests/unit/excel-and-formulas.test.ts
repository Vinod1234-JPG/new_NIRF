import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { MASTER_WORKBOOKS } from "@/features/workbooks/manifest-data";
import { CalculationEngine, ModuleScores } from "@/formula-engine/calculation-engine";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { modules } from "@/features/portal/model";
import ExcelJS from "exceljs";

describe("Phases 07-09: Workbook Engine, Import/Export & Calculation Invariants", () => {
  describe("Phase 07: 36 Worksheets & Manifest Integrity", () => {
    it("MASTER_WORKBOOKS contains all 5 workbooks", () => {
      expect(Object.keys(MASTER_WORKBOOKS)).toEqual(["TLR", "RP", "GO", "OI", "PR"]);
    });

    it("sheet counts match exact baseline across all 5 workbooks", () => {
      expect(MASTER_WORKBOOKS.TLR.sheetCount).toBe(7);
      expect(MASTER_WORKBOOKS.RP.sheetCount).toBe(9);
      expect(MASTER_WORKBOOKS.GO.sheetCount).toBe(6);
      expect(MASTER_WORKBOOKS.OI.sheetCount).toBe(7);
      expect(MASTER_WORKBOOKS.PR.sheetCount).toBe(7);

      const totalSheets = Object.values(MASTER_WORKBOOKS).reduce((acc, wb) => acc + wb.sheetCount, 0);
      expect(totalSheets).toBe(36);
    });

    it("formula counts match exact baseline of 2,282 cells", () => {
      expect(MASTER_WORKBOOKS.TLR.formulaCount).toBe(535);
      expect(MASTER_WORKBOOKS.RP.formulaCount).toBe(25);
      expect(MASTER_WORKBOOKS.GO.formulaCount).toBe(1676);
      expect(MASTER_WORKBOOKS.OI.formulaCount).toBe(36);
      expect(MASTER_WORKBOOKS.PR.formulaCount).toBe(10);

      const totalFormulas = Object.values(MASTER_WORKBOOKS).reduce((acc, wb) => acc + wb.formulaCount, 0);
      expect(totalFormulas).toBe(2282);
    });
  });

  describe("Phase 08: Excel Import & Export Engine", () => {
    it("staged import detects and rejects cross-department rows", async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Faculty Master");
      ws.addRow(["ID", "Department", "Name"]);
      ws.addRow(["Header 2", "", ""]);
      ws.addRow(["Header 3", "", ""]);
      ws.addRow(["1", "CSE", "Prof. Alice"]);
      ws.addRow(["2", "ECE", "Prof. Bob"]); // Unauthorized for CSE coordinator!

      const buf = await wb.xlsx.writeBuffer();
      const result = await ExcelEngine.validateImport(buf, "TLR", "CSE");

      expect(result.isValid).toBe(false);
      expect(result.rejectedCount).toBe(1);
      expect(result.addedCount).toBe(1);
      expect(result.errors[0].message).toContain("Cross-department record detected (ECE)");
    });

    it("staged import passes when all rows belong to the authorized department", async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Faculty Master");
      ws.addRow(["ID", "Department", "Name"]);
      ws.addRow(["Header 2", "", ""]);
      ws.addRow(["Header 3", "", ""]);
      ws.addRow(["1", "CSE", "Prof. Alice"]);
      ws.addRow(["2", "CSE", "Prof. Charlie"]);

      const buf = await wb.xlsx.writeBuffer();
      const result = await ExcelEngine.validateImport(buf, "TLR", "CSE");

      expect(result.isValid).toBe(true);
      expect(result.rejectedCount).toBe(0);
      expect(result.addedCount).toBe(2);
    });

    it("generates a clean leak-free module template workbook that passes staged import round-trip", async () => {
      const buf = await ExcelEngine.generateCleanTemplateWorkbook(
        "TLR",
        {
          "tlr-ss-ug-pg-data": [
            { A: "1", B: "CSE", C: "B.E. Computer Science", E: "UG", H: 180, I: 720 },
          ],
        },
        "CSE"
      );

      const wb = new ExcelJS.Workbook();
      // @ts-expect-error - Buffer compatibility in ExcelJS
      await wb.xlsx.load(buf);
      expect(wb.worksheets.length).toBe(7);
      expect(wb.getWorksheet("SS UG-PG Data")).toBeDefined();

      const roundTrip = await ExcelEngine.validateImport(buf, "TLR", "CSE", "tlr-ss-ug-pg-data");
      expect(roundTrip.isValid).toBe(true);
      expect(roundTrip.addedCount).toBe(1);
      expect(roundTrip.rejectedCount).toBe(0);
    });

    it("normalizes authorized full department names and native Excel Date objects while still rejecting cross-department rows", async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("SS PhD Data");
      ws.addRow(["Title"]);
      ws.addRow(["Scope"]);
      ws.addRow(["Note"]);
      ws.addRow(["Sl. No.", "Department / Research Centre", "Scholar Name / Unique ID", "Mode", "Research Programme", "Date of Admission"]);
      ws.addRow(["1", "Computer Science & Engineering", "CSE-PHD-01", "Full-time", "CSE", new Date("2021-08-01")]);
      ws.addRow(["2", "CSE Research Centre", "CSE-PHD-02", "Full-time", "CSE", "2022-08-01"]);

      const buf = await wb.xlsx.writeBuffer();
      const res = await ExcelEngine.validateImport(
        buf,
        "TLR",
        "CSE",
        "tlr-ss-phd-data",
        "Computer Science and Engineering"
      );

      expect(res.isValid).toBe(true);
      expect(res.addedCount).toBe(2);
      expect(res.previewRows[0].values.B).toBe("CSE");
      expect(res.previewRows[0].values.F).toBe("2021-08-01");
      expect(res.previewRows[1].values.B).toBe("CSE");
    });

    it("accepts DD/MM/YYYY, DD-MM-YYYY, named month dates, placeholders, case-insensitive Yes/No, and formatted numbers in Faculty Master", async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Faculty Master");
      ws.addRow(["Title"]);
      ws.addRow(["Scope"]);
      ws.addRow(["Note"]);
      ws.addRow([
        "Sl. No.",
        "Department",
        "Faculty Name",
        "Employee ID",
        "Designation",
        "Appointment Type",
        "Full-time?",
        "Date of Joining",
        "Date of Relieving",
        "Highest Qualification",
        "Discipline",
        "Ph.D.",
        "M.Tech",
        "Sem1",
        "Sem2",
        "AY",
        "Experience",
      ]);
      ws.addRow([
        "1",
        "Department of CSE",
        "Prof. A",
        "EMP-01",
        "Assistant Professor",
        "Regular",
        "yes",
        "19/12/2023",
        "-",
        "M.Tech",
        "CS",
        "no",
        "YES",
        "y",
        "Yes",
        "2025-26",
        "2 yrs",
      ]);
      ws.addRow([
        "2",
        "Computer Science & Engg",
        "Prof. B",
        "EMP-02",
        "Professor",
        "Regular",
        "Yes",
        "15-07-2013",
        "Active",
        "Ph.D.",
        "CS",
        "Yes",
        "No",
        "Yes",
        "Yes",
        "2025-26",
        "12",
      ]);
      ws.addRow([
        "3",
        "CSE",
        "Prof. C",
        "EMP-03",
        "Assistant Professor",
        "Regular",
        "Yes",
        "24 Apr 2023",
        "N/A",
        "M.Tech",
        "CS",
        "No",
        "Yes",
        "Yes",
        "Yes",
        "2025-26",
        45279,
      ]);

      const buf = await wb.xlsx.writeBuffer();
      const res = await ExcelEngine.validateImport(
        buf,
        "TLR",
        "CSE",
        "tlr-faculty-master",
        "Computer Science and Engineering"
      );

      expect(res.isValid).toBe(true);
      expect(res.addedCount).toBe(3);
      expect(res.rejectedCount).toBe(0);
      expect(res.previewRows[0].values.H).toBe("2023-12-19");
      expect(res.previewRows[0].values.I).toBeUndefined();
      expect(res.previewRows[0].values.G).toBe("Yes");
      expect(res.previewRows[0].values.L).toBe("No");
      expect(res.previewRows[0].values.Q).toBe(2);
      expect(res.previewRows[1].values.H).toBe("2013-07-15");
      expect(res.previewRows[1].values.B).toBe("CSE");
      expect(res.previewRows[2].values.H).toBe("2023-04-24");
    });

    it("validates multi-sheet TLR workbooks, skips pre-numbered blank Sl. No. rows, and skips institutional sheets for HOD", async () => {
      const wb = new ExcelJS.Workbook();
      const wsGuide = wb.addWorksheet("Read Me");
      wsGuide.addRow(["Guide"]);

      const wsUg = wb.addWorksheet("SS UG-PG Data");
      wsUg.addRow(["Title"]);
      wsUg.addRow(["Scope"]);
      wsUg.addRow(["Note"]);
      wsUg.addRow(["Sl. No.", "Department", "Programme Name", "Code", "Level", "Degree", "AY", "Intake", "Enrolled"]);
      wsUg.addRow(["1", "CSE", "B.E. CSE", "CSE-UG1", "UG", "B.E.", "2025-26", 180, 705]);
      // Pre-numbered empty rows should be ignored cleanly
      for (let i = 2; i <= 15; i++) wsUg.addRow([String(i)]);

      const wsPhd = wb.addWorksheet("SS PhD Data");
      wsPhd.addRow(["Title"]);
      wsPhd.addRow(["Scope"]);
      wsPhd.addRow(["Note"]);
      wsPhd.addRow(["Sl. No.", "Research Centre", "Scholar", "Mode", "Programme", "Date", "AY", "Status", "Include"]);
      wsPhd.addRow(["1", "MRF", "Scholar 01", "Full-time", "Computer Science & Engineering", "15.08.2023", "2023-24", "Continuing", "yes"]);

      const wsFru = wb.addWorksheet("FRU Data");
      wsFru.addRow(["Title"]);
      wsFru.addRow(["Scope"]);
      wsFru.addRow(["Note"]);
      wsFru.addRow(["Financial Year", "Capital Expenditure", "Exclude Building?", "Operational Expenditure"]);
      wsFru.addRow(["2024-25", 1000000, "Yes", 2000000]);

      const buf = await wb.xlsx.writeBuffer();
      const fullRes = await ExcelEngine.validateFullWorkbook(
        buf,
        "TLR",
        "department_admin",
        "CSE",
        "Computer Science and Engineering"
      );

      expect(fullRes.isValid).toBe(true);
      expect(fullRes.addedCount).toBe(2);
      expect(fullRes.rejectedCount).toBe(0);
      expect(fullRes.sheetResults.find((s) => s.sheetName === "Read Me")?.status).toBe("skipped_readonly");
      expect(fullRes.sheetResults.find((s) => s.sheetName === "FRU Data")?.status).toBe("skipped_scope");
      expect(fullRes.sheetResults.find((s) => s.sheetName === "SS PhD Data")?.previewRows[0].values.B).toBe("CSE");
      expect(fullRes.sheetResults.find((s) => s.sheetName === "SS PhD Data")?.previewRows[0].values.F).toBe("2023-08-15");
    });

    it("parses Indian salary notations in GMS Median Salary, ignores horizontal merged note footers, and accepts Verified by Department='yes'", async () => {
      // GMS Median Salary with 3.5lpa, 8.36 LPA, 5k-15K, and tailing Sl. No. 999 empty row
      const wbGo = new ExcelJS.Workbook();
      const wsGms = wbGo.addWorksheet("GMS Median Salary");
      wsGms.addRow(["Title"]);
      wsGms.addRow(["Scope"]);
      wsGms.addRow(["Note"]);
      wsGms.addRow([
        "Sl. No.",
        "Department",
        "Programme",
        "Level (UG/PG)",
        "Graduating Academic Year",
        "Student USN",
        "Employer",
        "Annual Salary / CTC (INR)",
      ]);
      wsGms.addRow([1, "CSE", "B.E. CSE", "UG", "2024-25", "4MH21CS001", "Acme", "3.5lpa"]);
      wsGms.addRow([2, "CSE", "B.E. CSE", "UG", "2024-25", "4MH21CS002", "Beta", "8.36 LPA"]);
      wsGms.addRow([3, "CSE", "B.E. CSE", "UG", "2024-25", "4MH21CS003", "Gamma", "5k-15K"]);
      wsGms.addRow([4, "CSE", "B.E. CSE", "UG", "2024-25", "4MH21CS004", "Delta", "Based on Performance (3.5 - 4 LPA)"]);
      wsGms.addRow([5, "CSE", "B.E. CSE", "UG", "2024-25", "4MH21CS005", "Epsilon", "Based on Performance"]);
      wsGms.addRow([999]);
      wsGms.addRow([1000]);

      const goBuf = await wbGo.xlsx.writeBuffer();
      const goRes = await ExcelEngine.validateImport(goBuf, "GO", "CSE", "go-gms-median-salary");
      expect(goRes.isValid).toBe(true);
      expect(goRes.addedCount).toBe(5);
      expect(goRes.previewRows[0].values.H).toBe(350000);
      expect(goRes.previewRows[1].values.H).toBe(836000);
      expect(goRes.previewRows[2].values.H).toBe(10000);
      expect(goRes.previewRows[3].values.H).toBe(375000);
      expect(goRes.previewRows[4].values.H).toBeUndefined();

      // Quality QP with merged footer note + Publications PU with Verified by Department = "yes"
      const wbRp = new ExcelJS.Workbook();
      const wsQp = wbRp.addWorksheet("Quality QP");
      wsQp.addRow(["Title"]);
      wsQp.addRow(["Scope"]);
      wsQp.addRow(["Note"]);
      wsQp.addRow(["Year", "Total CC", "TOP25P", "Cret", "Source", "Profile", "Date"]);
      wsQp.addRow(["2024-25", "", "420", 0, "Scopus", "MITM", "2026-11-26"]);
      wsQp.addRow([
        "Method note: institutional bibliometric extraction",
        "Method note: institutional bibliometric extraction",
        "Method note: institutional bibliometric extraction",
        "Method note: institutional bibliometric extraction",
      ]);
      wsQp.mergeCells("A6:D6");

      const wsPu = wbRp.addWorksheet("Publications PU");
      wsPu.addRow(["Title"]);
      wsPu.addRow(["Scope"]);
      wsPu.addRow(["Note"]);
      wsPu.addRow([
        "Sl. No.",
        "Department",
        "Publication Title",
        "DOI",
        "Type",
        "Journal",
        "Authors",
        "MIT Authors",
        "Year",
        "Index",
        "ID",
        "Weight",
        "Included in P?",
        "Status",
        "Ref",
        "Verified by Department",
        "Date",
      ]);
      wsPu.addRow([
        1,
        "CSE",
        "Paper A",
        "10.1000/1",
        "Article",
        "Journal X",
        "Author A",
        "Dr. A",
        "2024",
        "Scopus",
        "EID-1",
        "1",
        "Yes",
        "Active",
        "Ref-1",
        "yes",
        "2026-11-26",
      ]);

      const rpBuf = await wbRp.xlsx.writeBuffer();
      const rpFull = await ExcelEngine.validateFullWorkbook(rpBuf, "RP", "super_admin", null);
      expect(rpFull.isValid).toBe(true);
      expect(rpFull.addedCount).toBe(2);
    });

    it("exports all 5 official templates cleanly with sheets and formulas preserved", async () => {
      for (const mod of modules) {
        const tplPath = path.join(process.cwd(), "src", "templates", "excels", mod.filename);
        expect(fs.existsSync(tplPath)).toBe(true);
        const tplBuf = fs.readFileSync(tplPath);
        const outBuf = await ExcelEngine.exportFromOfficialTemplate(tplBuf, mod.code, {});
        const checkRes = await ExcelEngine.validateFullWorkbook(outBuf, mod.code, "super_admin", null);
        expect(checkRes.isValid).toBe(true);
        expect(checkRes.rejectedCount).toBe(0);
      }
    }, 15000);
  });

  describe("Phase 09: Formula Engine & Calculation Invariants", () => {
    it("calculates accurate composite weighted NIRF score when all 5 components are present", () => {
      const scores: ModuleScores = {
        tlrScore: 80.0,
        rpScore: 70.0,
        goScore: 85.0,
        oiScore: 60.0,
        prScore: 75.0,
      };

      const result = CalculationEngine.calculateCompositeScore(scores);
      expect(result.isCalculable).toBe(true);
      expect(result.status).toBe("CALCULATED");
      // 80*0.3 (24) + 70*0.3 (21) + 85*0.2 (17) + 60*0.1 (6) + 75*0.1 (7.5) = 75.5
      expect(result.overallScore).toBe(75.5);
      expect(result.breakdown.tlrWeighted).toBe(24);
      expect(result.breakdown.rpWeighted).toBe(21);
      expect(result.breakdown.goWeighted).toBe(17);
      expect(result.breakdown.oiWeighted).toBe(6);
      expect(result.breakdown.prWeighted).toBe(7.5);
    });

    it("does NOT fabricate zero when official scores are missing", () => {
      const incompleteScores: ModuleScores = {
        tlrScore: 80.0,
        rpScore: 70.0,
        goScore: 85.0,
        oiScore: 60.0,
        prScore: null, // PR survey pending
      };

      const result = CalculationEngine.calculateCompositeScore(incompleteScores);
      expect(result.isCalculable).toBe(false);
      expect(result.overallScore).toBeNull();
      expect(result.status).toBe("PENDING_OFFICIAL_INPUTS");
      expect(result.notice).toContain("pending verified component scores");
    });

    it("quarantines known circular defects in RP Summary and GO Summary", () => {
      const rpC16 = CalculationEngine.evaluateQuarantinedFormula("RP_Summary_C16");
      expect(rpC16.status).toBe("QUARANTINED_DEFECT");
      expect(rpC16.error).toContain("circular self-reference");

      const goC17 = CalculationEngine.evaluateQuarantinedFormula("GO_Summary_C17");
      expect(goC17.status).toBe("QUARANTINED_DEFECT");
      expect(goC17.error).toContain("circular self-reference");

      const validCell = CalculationEngine.evaluateQuarantinedFormula("TLR_B5");
      expect(validCell.status).toBe("VALID");
    });

    it("custom MEDIANIFS backend helper computes median of filtered criteria", () => {
      const values = [300000, 450000, 600000, 800000, 1200000];
      const criteria = [true, true, true, false, true]; // [300k, 450k, 600k, 1200k] -> median is (450k + 600k)/2 = 525k
      const median = CalculationEngine.calculateMedianIfs(values, criteria);
      expect(median).toBe(525000);
    });
  });
});
