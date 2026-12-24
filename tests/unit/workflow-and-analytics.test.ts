import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { EvidenceService } from "@/features/evidence/evidence-service";
import { ConsolidationEngine, DepartmentDataSlice } from "@/features/consolidation/consolidation-engine";
import { ExcelEngine } from "@/lib/excel/excel-engine";

describe("Phases 08-11: Audit-First Invariants, Evidence Vault & Consolidation", () => {
  describe("Decommissioned Spreadsheet Editor & Human Approval Workflow", () => {
    it("confirms embedded spreadsheet editor and legacy workflow service are absent; approvals page uses the pipeline queue", () => {
      const root = path.resolve(__dirname, "../..");
      expect(fs.existsSync(path.join(root, "src/components/spreadsheet/spreadsheet-viewer.tsx"))).toBe(false);
      expect(fs.existsSync(path.join(root, "src/workflow-engine/workflow-service.ts"))).toBe(false);
      // Owner decisions 2026-12-23/24: step-by-step approval workflow, with an
      // "Approvals & Queries" page in every dashboard's left menu.
      const approvalsPage = fs.readFileSync(path.join(root, "src/app/approvals/page.tsx"), "utf8");
      expect(approvalsPage).toContain("ApprovalQueuePanel");
      expect(approvalsPage).toContain("QueriesTrackerPanel");
    });
  });

  describe("Phase 10: Evidence Vault & Storage Invariants", () => {
    it("accepts valid PDF within size limits", () => {
      const res = EvidenceService.validateEvidenceFile("appointment.pdf", 1024 * 1024 * 5, "application/pdf");
      expect(res.isValid).toBe(true);
    });

    it("rejects oversized evidence (>50MB)", () => {
      const res = EvidenceService.validateEvidenceFile("large_archive.zip", 55 * 1024 * 1024, "application/zip");
      expect(res.isValid).toBe(false);
      expect(res.error).toContain("exceeds maximum size limit of 50MB");
    });

    it("rejects unsafe file MIME types", () => {
      const res = EvidenceService.validateEvidenceFile("payload.exe", 1024, "application/x-msdownload");
      expect(res.isValid).toBe(false);
      expect(res.error).toContain("Invalid file type");
    });

    it("generates predictable sanitized storage paths", () => {
      const p = EvidenceService.createStoragePath("cycle-2026", "CSE", "Faculty Appointment Letter #1.pdf");
      expect(p).toContain("cycle-2026/CSE/");
      expect(p).toContain("Faculty_Appointment_Letter__1.pdf");
    });
  });

  describe("Phase 08 & 11: Restricted Export Security & Honest Consolidation", () => {
    it("restricted departmental export fails closed until package-wide leakage scrub proof exists", async () => {
      await expect(
        ExcelEngine.exportScopedWorkbook(Buffer.from("dummy"), "CSE")
      ).rejects.toThrow("Restricted department export is blocked");
    });

    it("consolidates committed departmental slices directly without human approval gates", () => {
      const slices: DepartmentDataSlice[] = [
        {
          departmentCode: "CSE",
          studentStrengthUG: 600,
          studentStrengthPG: 80,
          doctoralScholars: 20,
          regularFacultyCount: 45,
          totalPlacements: 140,
          totalHigherStudies: 15,
          sponsoredResearchFunds: 2500000,
        },
        {
          departmentCode: "ECE",
          studentStrengthUG: 480,
          studentStrengthPG: 60,
          doctoralScholars: 15,
          regularFacultyCount: 38,
          totalPlacements: 110,
          totalHigherStudies: 10,
          sponsoredResearchFunds: 1800000,
        },
      ];

      const report = ConsolidationEngine.consolidate(slices, "2024-25");
      expect(report.participatingDepartments).toEqual(["CSE", "ECE"]);
      expect(report.totalStudents).toBe(1220);
      expect(report.totalDoctoral).toBe(35);
      expect(report.totalFaculty).toBe(83);
      expect(report.facultyStudentRatio).toBe(15.1);
      expect(report.totalPlacementsHigherStudies).toBe(275);
      expect(report.totalResearchEarnings).toBe(4300000);
    });

    it("returns null FSR instead of inventing zero when faculty denominator is missing", () => {
      const report = ConsolidationEngine.consolidate(
        [
          {
            departmentCode: "NEW",
            studentStrengthUG: 120,
            studentStrengthPG: 0,
            doctoralScholars: 0,
            regularFacultyCount: 0,
            totalPlacements: 0,
            totalHigherStudies: 0,
            sponsoredResearchFunds: 0,
          },
        ],
        "2024-25"
      );
      expect(report.facultyStudentRatio).toBeNull();
    });
  });
});
