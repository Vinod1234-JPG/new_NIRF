import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PIPELINE_SETTINGS,
  describePipelineFlowForUploader,
  getReviewerTargetStage,
  getVisibleApprovalStagesForRole,
  isReviewerGateDisabled,
  normalizePipelineSettings,
  resolveInitialApprovalStage,
  resolveNextApprovalStage,
  resolveResubmitStage,
  resolveReturnStage,
  returnedStageForRole,
} from "@/features/portal/pipeline";

const ALL_ON = DEFAULT_PIPELINE_SETTINGS;

describe("Step-by-step approval workflow", () => {
  it("approves upward: Faculty -> Coordinator -> HOD -> Dean -> Super Admin -> Approved", () => {
    const start = resolveInitialApprovalStage("faculty", ALL_ON);
    expect(start).toBe("pending_coordinator");
    expect(resolveNextApprovalStage(start, ALL_ON)).toBe("pending_hod");
    expect(resolveNextApprovalStage("pending_hod", ALL_ON)).toBe("pending_dean");
    expect(resolveNextApprovalStage("pending_dean", ALL_ON)).toBe("pending_super_admin");
    expect(resolveNextApprovalStage("pending_super_admin", ALL_ON)).toBe("approved");
    expect(resolveNextApprovalStage("approved", ALL_ON)).toBeNull();
    expect(resolveNextApprovalStage("returned_hod", ALL_ON)).toBeNull();
  });

  it("starts uploads from higher roles at the next step above them", () => {
    expect(resolveInitialApprovalStage("coordinator", ALL_ON)).toBe("pending_hod");
    expect(resolveInitialApprovalStage("department_admin", ALL_ON)).toBe("pending_dean");
    expect(resolveInitialApprovalStage("dean", ALL_ON)).toBe("pending_super_admin");
    expect(resolveInitialApprovalStage("super_admin", ALL_ON)).toBe("approved");
    expect(resolveInitialApprovalStage("developer", ALL_ON)).toBe("approved");
  });

  it("returns a rejection ONE step down: Super Admin->Dean, Dean->HOD, HOD->Coordinator, Coordinator->Faculty", () => {
    expect(resolveReturnStage("pending_super_admin", "faculty", ALL_ON)).toBe("returned_dean");
    expect(resolveReturnStage("pending_dean", "faculty", ALL_ON)).toBe("returned_hod");
    expect(resolveReturnStage("pending_hod", "faculty", ALL_ON)).toBe("returned_coordinator");
    expect(resolveReturnStage("pending_coordinator", "faculty", ALL_ON)).toBe("returned_faculty");
  });

  it("lets a holder pass a returned item further down, but never below the submitter", () => {
    expect(resolveReturnStage("returned_dean", "faculty", ALL_ON)).toBe("returned_hod");
    expect(resolveReturnStage("returned_hod", "faculty", ALL_ON)).toBe("returned_coordinator");
    expect(resolveReturnStage("returned_coordinator", "faculty", ALL_ON)).toBe("returned_faculty");
    expect(resolveReturnStage("returned_faculty", "faculty", ALL_ON)).toBeNull();

    // Coordinator's own upload: HOD returns it to the Coordinator, who cannot pass it lower.
    expect(resolveReturnStage("pending_hod", "coordinator", ALL_ON)).toBe("returned_coordinator");
    expect(resolveReturnStage("returned_coordinator", "coordinator", ALL_ON)).toBeNull();
    // Dean's own upload rejected by Super Admin goes back to the Dean.
    expect(resolveReturnStage("pending_super_admin", "dean", ALL_ON)).toBe("returned_dean");
  });

  it("restarts the full chain when a returned item is fixed or resubmitted", () => {
    expect(resolveResubmitStage("faculty", ALL_ON)).toBe("pending_coordinator");
    expect(resolveResubmitStage("coordinator", ALL_ON)).toBe("pending_hod");
    expect(resolveResubmitStage(null, ALL_ON)).toBe("pending_coordinator");
  });

  it("maps each role to the returned stage it is responsible for", () => {
    expect(returnedStageForRole("faculty")).toBe("returned_faculty");
    expect(returnedStageForRole("coordinator")).toBe("returned_coordinator");
    expect(returnedStageForRole("department_admin")).toBe("returned_hod");
    expect(returnedStageForRole("dean")).toBe("returned_dean");
    expect(returnedStageForRole("super_admin")).toBeNull();
  });

  it("skips switched-OFF steps both upward and on the way back down", () => {
    const noDean = normalizePipelineSettings({ ...ALL_ON, deanApproval: false });
    expect(resolveNextApprovalStage("pending_hod", noDean)).toBe("pending_super_admin");
    expect(resolveReturnStage("pending_super_admin", "faculty", noDean)).toBe("returned_hod");
    expect(isReviewerGateDisabled("dean", noDean)).toBe(true);
    expect(getReviewerTargetStage("dean", noDean)).toBeNull();

    const noCoord = normalizePipelineSettings({ ...ALL_ON, coordinatorApproval: false });
    expect(resolveInitialApprovalStage("faculty", noCoord)).toBe("pending_hod");
    expect(resolveReturnStage("pending_hod", "faculty", noCoord)).toBe("returned_faculty");
    expect(describePipelineFlowForUploader("faculty", noCoord)).toBe(
      "HOD -> Dean -> Super Admin -> Approved"
    );

    const noSuperAdmin = normalizePipelineSettings({ ...ALL_ON, superAdminApproval: false });
    expect(resolveNextApprovalStage("pending_dean", noSuperAdmin)).toBe("approved");
    expect(getReviewerTargetStage("super_admin", noSuperAdmin)).toBeNull();

    const allOff = normalizePipelineSettings({
      coordinatorApproval: false,
      hodApproval: false,
      deanApproval: false,
      superAdminApproval: false,
    });
    expect(resolveInitialApprovalStage("faculty", allOff)).toBe("approved");
  });

  it("keeps the Super Admin gate ON for settings saved before it existed", () => {
    const legacy = normalizePipelineSettings({
      coordinatorApproval: true,
      hodApproval: true,
      deanApproval: true,
    });
    expect(legacy.superAdminApproval).toBe(true);
  });

  it("gives each reviewer the right queue", () => {
    expect(getReviewerTargetStage("coordinator", ALL_ON)).toBe("pending_coordinator");
    expect(getReviewerTargetStage("department_admin", ALL_ON)).toBe("pending_hod");
    expect(getReviewerTargetStage("dean", ALL_ON)).toBe("pending_dean");
    expect(getReviewerTargetStage("super_admin", ALL_ON)).toBe("pending_super_admin");
    expect(getReviewerTargetStage("faculty", ALL_ON)).toBeNull();
  });

  it("never shows unapproved lower-level work to higher dashboards", () => {
    expect(getVisibleApprovalStagesForRole("super_admin")).toEqual(["approved"]);
    expect(getVisibleApprovalStagesForRole("developer")).toEqual(["approved"]);
    expect(getVisibleApprovalStagesForRole("dean")).toEqual([
      "pending_dean",
      "pending_super_admin",
      "approved",
    ]);
    expect(getVisibleApprovalStagesForRole("department_admin")).toEqual([
      "pending_hod",
      "pending_dean",
      "pending_super_admin",
      "approved",
    ]);
    expect(getVisibleApprovalStagesForRole("faculty")).not.toContain("returned_faculty");
    expect(getVisibleApprovalStagesForRole("faculty", { includeReturned: true })).toContain(
      "returned_faculty"
    );
    expect(getVisibleApprovalStagesForRole("department_admin", { includeReturned: true })).toEqual(
      expect.arrayContaining(["returned_hod", "returned_dean"])
    );
    expect(
      getVisibleApprovalStagesForRole("department_admin", { includeReturned: true })
    ).not.toContain("returned_coordinator");
  });

  it("ships the additive migration for the step-by-step workflow", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261223000013_stepwise_approval_workflow.sql"),
      "utf8"
    );
    expect(sql).toContain("pending_super_admin");
    expect(sql).toContain("returned_faculty");
    expect(sql).toContain("records_read ON public.nirf_records");
    expect(sql).toContain("evidence_read ON public.nirf_evidence");
    expect(sql.toUpperCase()).not.toContain("TRUNCATE");
    expect(sql.toUpperCase()).not.toContain("DROP TABLE");
  });
});
