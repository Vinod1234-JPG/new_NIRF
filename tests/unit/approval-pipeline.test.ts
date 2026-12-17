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
} from "@/features/portal/pipeline";

describe("Configurable Approval & Upload Pipeline", () => {
  it("routes full hierarchy cleanly when all approval toggles are ON", () => {
    const s = DEFAULT_PIPELINE_SETTINGS;
    // Faculty -> Coordinator -> HOD -> Dean -> Approved (Super Admin)
    const facStart = resolveInitialApprovalStage("faculty", s);
    expect(facStart).toBe("pending_coordinator");
    expect(resolveNextApprovalStage(facStart, s)).toBe("pending_hod");
    expect(resolveNextApprovalStage("pending_hod", s)).toBe("pending_dean");
    expect(resolveNextApprovalStage("pending_dean", s)).toBe("approved");
    expect(resolveNextApprovalStage("approved", s)).toBeNull();

    // Coordinator -> HOD -> Dean -> Approved
    expect(resolveInitialApprovalStage("coordinator", s)).toBe("pending_hod");
    // HOD -> Dean -> Approved
    expect(resolveInitialApprovalStage("department_admin", s)).toBe("pending_dean");
    // Dean / Super Admin -> Approved immediately (verified by none)
    expect(resolveInitialApprovalStage("dean", s)).toBe("approved");
    expect(resolveInitialApprovalStage("super_admin", s)).toBe("approved");
    expect(resolveInitialApprovalStage("developer", s)).toBe("approved");
  });

  it("skips Coordinator approval directly to HOD when Super Admin toggles Coordinator OFF (Coordinator becomes View-Only)", () => {
    const s = normalizePipelineSettings({
      coordinatorApproval: false,
      hodApproval: true,
      deanApproval: true,
    });

    expect(resolveInitialApprovalStage("faculty", s)).toBe("pending_hod");
    expect(getReviewerTargetStage("coordinator", s)).toBeNull();
    expect(isReviewerGateDisabled("coordinator", s)).toBe(true);
    expect(getReviewerTargetStage("department_admin", s)).toBe("pending_hod");
    expect(isReviewerGateDisabled("department_admin", s)).toBe(false);
    expect(describePipelineFlowForUploader("faculty", s)).toBe("HOD -> Dean -> Super Admin");
  });

  it("skips HOD or Dean gates cleanly and marks their dashboards View-Only when toggled OFF", () => {
    const noHod = normalizePipelineSettings({
      coordinatorApproval: true,
      hodApproval: false,
      deanApproval: true,
    });
    expect(resolveInitialApprovalStage("coordinator", noHod)).toBe("pending_dean");
    expect(resolveNextApprovalStage("pending_coordinator", noHod)).toBe("pending_dean");
    expect(isReviewerGateDisabled("department_admin", noHod)).toBe(true);
    expect(getReviewerTargetStage("department_admin", noHod)).toBeNull();

    const noDean = normalizePipelineSettings({
      coordinatorApproval: true,
      hodApproval: true,
      deanApproval: false,
    });
    expect(resolveInitialApprovalStage("department_admin", noDean)).toBe("approved");
    expect(resolveNextApprovalStage("pending_hod", noDean)).toBe("approved");
    expect(isReviewerGateDisabled("dean", noDean)).toBe(true);
    expect(getReviewerTargetStage("dean", noDean)).toBeNull();

    const allOff = normalizePipelineSettings({
      coordinatorApproval: false,
      hodApproval: false,
      deanApproval: false,
    });
    expect(resolveInitialApprovalStage("faculty", allOff)).toBe("approved");
    expect(resolveInitialApprovalStage("coordinator", allOff)).toBe("approved");
    expect(resolveInitialApprovalStage("department_admin", allOff)).toBe("approved");
  });

  it("isolates visibility across dashboards so unapproved records do not leak upward", () => {
    expect(getVisibleApprovalStagesForRole("super_admin")).toEqual(["approved"]);
    expect(getVisibleApprovalStagesForRole("developer")).toEqual(["approved"]);
    expect(getVisibleApprovalStagesForRole("dean")).toEqual(["pending_dean", "approved"]);
    expect(getVisibleApprovalStagesForRole("department_admin")).toEqual([
      "pending_hod",
      "pending_dean",
      "approved",
    ]);
    expect(getVisibleApprovalStagesForRole("coordinator")).toEqual([
      "pending_coordinator",
      "pending_hod",
      "pending_dean",
      "approved",
    ]);
    expect(getVisibleApprovalStagesForRole("faculty")).toEqual([
      "pending_coordinator",
      "pending_hod",
      "pending_dean",
      "approved",
    ]);
    expect(
      getVisibleApprovalStagesForRole("super_admin", { includeRejectedInSheet: true })
    ).toEqual(["approved"]);
    expect(
      getVisibleApprovalStagesForRole("faculty", { includeRejectedInSheet: true })
    ).toContain("rejected");
  });

  it("ships additive non-destructive SQL migration 20261217000012_approval_pipeline.sql", () => {
    const migPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261217000012_approval_pipeline.sql"
    );
    expect(fs.existsSync(migPath)).toBe(true);
    const sql = fs.readFileSync(migPath, "utf8");
    expect(sql).toContain("approval_stage text NOT NULL DEFAULT 'approved'");
    expect(sql).toContain("nirf_overview_by_stage");
    expect(sql).toContain("records_read ON public.nirf_records");
    expect(sql.toUpperCase()).not.toContain("TRUNCATE");
  });
});
