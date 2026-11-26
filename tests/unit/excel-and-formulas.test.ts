import { describe, it, expect } from "vitest";
import { MASTER_WORKBOOKS } from "@/features/workbooks/manifest-data";
import { CalculationEngine, ModuleScores } from "@/formula-engine/calculation-engine";
import { ExcelEngine } from "@/lib/excel/excel-engine";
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
