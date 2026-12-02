import { describe, it, expect } from "vitest";
import { ConfigurationEngine } from "@/features/developer/configuration-store";
import { ProvisioningService } from "@/features/authentication/provisioning-service";
import { AuthService } from "@/features/authentication/auth-service";
import { CalculationEngine, ModuleScores } from "@/formula-engine/calculation-engine";
import { ConsolidationEngine, DepartmentDataSlice } from "@/features/consolidation/consolidation-engine";
import { EvidenceService } from "@/features/evidence/evidence-service";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { categoryById, recordSchema } from "@/features/portal/model";
import ExcelJS from "exceljs";
import { MASTER_WORKBOOKS } from "@/features/workbooks/manifest-data";
import { UserProfile } from "@/types/auth";

describe("Complete Five-Role Dashboard-First System Integration", () => {
  const developer: UserProfile = {
    id: "dev-01",
    email: "lead.dev@mitmysore.ac.in",
    fullName: "Platform Developer",
    role: "developer",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const superAdmin: UserProfile = {
    id: "sa-01",
    email: "principal@mitmysore.ac.in",
    fullName: "Super Admin",
    role: "super_admin",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const cseHod: UserProfile = {
    id: "hod-cse-01",
    email: "cse.hod@mitmysore.ac.in",
    fullName: "CSE HOD",
    role: "department_admin",
    departmentId: "dept-cse-uuid",
    departmentCode: "CSE",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  it("Step 1: Developer configures branding preset but cannot access institutional portals", () => {
    expect(AuthService.isRoutePermitted(developer.role, "/developer")).toBe(true);
    expect(AuthService.isRoutePermitted(developer.role, "/super-admin")).toBe(false);
    expect(AuthService.isRoutePermitted(developer.role, "/dean")).toBe(false);

    const branding = ConfigurationEngine.getBranding();
    expect(branding.institutionName).toBe("Maharaja Institute of Technology Mysore");
    expect(MASTER_WORKBOOKS.TLR.sheetCount).toBe(7);
  });

  it("Step 2: Super Admin provisions unified Dean (all departments, full edit/upload) and Department HOD", () => {
    const deanRes = ProvisioningService.prepareProvisioningPayload({
      actor: superAdmin,
      targetRole: "dean",
      fullName: "Dean Academic Quality",
      email: "dean@mitmysore.ac.in",
    });
    expect(deanRes.success).toBe(true);
    expect(deanRes.user?.departmentId).toBeUndefined();
    expect(AuthService.canMutateRecords("dean")).toBe(true);

    const hodRes = ProvisioningService.prepareProvisioningPayload({
      actor: superAdmin,
      targetRole: "department_admin",
      targetDepartmentId: "dept-cse-uuid",
      fullName: "CSE HOD",
      email: "cse.hod@mitmysore.ac.in",
    });
    expect(hodRes.success).toBe(true);
  });

  it("Step 3: CSE HOD provisions multiple coordinators locked to CSE", () => {
    const coordRes = ProvisioningService.prepareProvisioningPayload({
      actor: cseHod,
      targetRole: "coordinator",
      fullName: "CSE Coordinator 1",
      email: "coord1.cse@mitmysore.ac.in",
    });
    expect(coordRes.success).toBe(true);
    expect(coordRes.user?.departmentId).toBe("dept-cse-uuid");

    const rogueRes = ProvisioningService.prepareProvisioningPayload({
      actor: cseHod,
      targetRole: "coordinator",
      targetDepartmentId: "dept-ece-uuid",
      fullName: "Rogue Coordinator",
      email: "rogue@mitmysore.ac.in",
    });
    expect(rogueRes.success).toBe(false);
    expect(rogueRes.error).toContain("Cross-department violation");
  });

  it("Step 4: Structured form validation matches exact catalog.json schema rules", () => {
    const ssCat = categoryById("tlr-ss-ug-pg-data")!;
    const schema = recordSchema(ssCat);

    // Reject negative approved intake (H)
    expect(schema.safeParse({ B: "CSE", C: "B.E. CSE", H: -5 }).success).toBe(false);
    // Reject non-source Level option (E only allows UG | PG)
    expect(schema.safeParse({ B: "CSE", E: "DIPLOMA" }).success).toBe(false);
    // Accept valid source row directly
    expect(
      schema.safeParse({
        B: "CSE",
        C: "Computer Science and Engineering",
        E: "UG",
        H: 180,
        I: 720,
      }).success
    ).toBe(true);
  });

  it("Step 5: Staged XLSX import validates original row headers and rejects cross-department rows", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("SS UG-PG Data");
    ws.addRow(["Title"]);
    ws.addRow(["Notes"]);
    ws.addRow(["Units"]);
    ws.addRow(["Sl. No.", "Department", "Programme Name", "Programme Code", "Level (UG/PG)"]);
    ws.addRow(["1", "CSE", "Computer Science", "CS", "UG"]);
    ws.addRow(["2", "ECE", "Electronics", "EC", "UG"]);

    const buf = await wb.xlsx.writeBuffer();
    const importResult = await ExcelEngine.validateImport(buf, "TLR", "CSE", "tlr-ss-ug-pg-data");

    expect(importResult.isValid).toBe(false);
    expect(importResult.addedCount).toBe(1);
    expect(importResult.rejectedCount).toBe(1);
    expect(importResult.errors[0].message).toContain("Cross-department record detected (ECE)");
  });

  it("Step 6: Evidence file validation enforces safe types and path isolation", () => {
    const validation = EvidenceService.validateEvidenceFile(
      "CSE_Faculty_Appointment_Letters.pdf",
      1024 * 1024 * 3,
      "application/pdf"
    );
    expect(validation.isValid).toBe(true);
    const storagePath = EvidenceService.createStoragePath("nirf-2026", "CSE", "CSE_Faculty_Appointment_Letters.pdf");
    expect(storagePath).toContain("nirf-2026/CSE/");
  });

  it("Step 7: Formula Engine calculates composite when valid, shows honest unavailable state when missing, and quarantines circular defects", () => {
    const partialScores: ModuleScores = {
      tlrScore: 82.5,
      rpScore: 74.0,
      goScore: 86.0,
      oiScore: 65.0,
      prScore: null,
    };
    const pendingRes = CalculationEngine.calculateCompositeScore(partialScores);
    expect(pendingRes.isCalculable).toBe(false);
    expect(pendingRes.overallScore).toBeNull();
    expect(pendingRes.status).toBe("PENDING_OFFICIAL_INPUTS");

    const fullRes = CalculationEngine.calculateCompositeScore({
      ...partialScores,
      prScore: 78.0,
    });
    expect(fullRes.isCalculable).toBe(true);
    expect(fullRes.overallScore).toBe(78.45);

    const defectCheck = CalculationEngine.evaluateQuarantinedFormula("RP_Summary_C16");
    expect(defectCheck.status).toBe("QUARANTINED_DEFECT");
  });

  it("Step 8: Institutional consolidation aggregates all committed slices cleanly without approval bottleneck", () => {
    const slices: DepartmentDataSlice[] = [
      {
        departmentCode: "CSE",
        studentStrengthUG: 680,
        studentStrengthPG: 40,
        doctoralScholars: 24,
        regularFacultyCount: 48,
        totalPlacements: 160,
        totalHigherStudies: 20,
        sponsoredResearchFunds: 3200000,
      },
      {
        departmentCode: "ECE",
        studentStrengthUG: 520,
        studentStrengthPG: 30,
        doctoralScholars: 18,
        regularFacultyCount: 38,
        totalPlacements: 120,
        totalHigherStudies: 15,
        sponsoredResearchFunds: 2100000,
      },
    ];

    const report = ConsolidationEngine.consolidate(slices, "2024-25");
    expect(report.participatingDepartments).toEqual(["CSE", "ECE"]);
    expect(report.totalStudents).toBe(1270);
    expect(report.totalFaculty).toBe(86);
    expect(report.facultyStudentRatio).toBe(15.3);
  });

  it("Step 9: Institutional export succeeds cleanly while restricted department export fails closed", async () => {
    const templateWb = new ExcelJS.Workbook();
    const ws = templateWb.addWorksheet("Faculty Master");
    ws.addRow(["ID", "Department", "Faculty Name"]);
    ws.addRow(["1", "CSE", "Faculty Row"]);
    const templateBuf = await templateWb.xlsx.writeBuffer();

    // Institutional export preserves workbook structure
    const instExport = await ExcelEngine.exportScopedWorkbook(templateBuf);
    const checkWb = new ExcelJS.Workbook();
    // @ts-expect-error - ArrayBuffer/Buffer compatibility
    await checkWb.xlsx.load(instExport);
    expect(checkWb.getWorksheet("Faculty Master")).toBeDefined();

    // Department export without verified package leak scrub proof must reject
    await expect(ExcelEngine.exportScopedWorkbook(templateBuf, "CSE")).rejects.toThrow(
      "Restricted department export is blocked"
    );
  });
});
