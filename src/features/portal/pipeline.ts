import type { UserRole } from "@/types/auth";

export const APPROVAL_STAGES = [
  "pending_coordinator",
  "pending_hod",
  "pending_dean",
  "approved",
  "rejected",
] as const;

export type ApprovalStage = (typeof APPROVAL_STAGES)[number];

export interface PipelineSettings {
  coordinatorApproval: boolean;
  hodApproval: boolean;
  deanApproval: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_PIPELINE_SETTINGS: PipelineSettings = {
  coordinatorApproval: true,
  hodApproval: true,
  deanApproval: true,
};

export function normalizePipelineSettings(raw: unknown): PipelineSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_PIPELINE_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    coordinatorApproval:
      typeof obj.coordinatorApproval === "boolean"
        ? obj.coordinatorApproval
        : DEFAULT_PIPELINE_SETTINGS.coordinatorApproval,
    hodApproval:
      typeof obj.hodApproval === "boolean"
        ? obj.hodApproval
        : DEFAULT_PIPELINE_SETTINGS.hodApproval,
    deanApproval:
      typeof obj.deanApproval === "boolean"
        ? obj.deanApproval
        : DEFAULT_PIPELINE_SETTINGS.deanApproval,
    ...(typeof obj.updatedAt === "string" ? { updatedAt: obj.updatedAt } : {}),
    ...(typeof obj.updatedBy === "string" ? { updatedBy: obj.updatedBy } : {}),
  };
}

/**
 * Determines the first approval stage for a newly created, edited, or uploaded record
 * based on the uploader's role and active Super Admin pipeline toggles.
 *
 * Hierarchy:
 * - Faculty -> Coordinator (if ON) -> HOD (if ON) -> Dean (if ON) -> Approved
 * - Coordinator -> HOD (if ON) -> Dean (if ON) -> Approved
 * - HOD (department_admin) -> Dean (if ON) -> Approved
 * - Dean -> Approved immediately (no verifier above Dean)
 * - Super Admin / Developer -> Approved immediately
 */
export function resolveInitialApprovalStage(
  actorRole: UserRole | string,
  settings: PipelineSettings
): ApprovalStage {
  if (actorRole === "faculty") {
    if (settings.coordinatorApproval) return "pending_coordinator";
    if (settings.hodApproval) return "pending_hod";
    if (settings.deanApproval) return "pending_dean";
    return "approved";
  }

  if (actorRole === "coordinator") {
    if (settings.hodApproval) return "pending_hod";
    if (settings.deanApproval) return "pending_dean";
    return "approved";
  }

  if (actorRole === "department_admin") {
    if (settings.deanApproval) return "pending_dean";
    return "approved";
  }

  // Dean, Super Admin, and Developer uploads require no downstream approval
  return "approved";
}

/**
 * Advances a record from its current pending stage to the next enabled gate
 * (or directly to "approved" if no later gates are enabled).
 */
export function resolveNextApprovalStage(
  currentStage: ApprovalStage | string | null | undefined,
  settings: PipelineSettings
): ApprovalStage | null {
  if (currentStage === "pending_coordinator") {
    if (settings.hodApproval) return "pending_hod";
    if (settings.deanApproval) return "pending_dean";
    return "approved";
  }
  if (currentStage === "pending_hod") {
    if (settings.deanApproval) return "pending_dean";
    return "approved";
  }
  if (currentStage === "pending_dean") {
    return "approved";
  }
  return null;
}

/**
 * Returns which stage a given reviewer role can actively Approve or Reject
 * under the current pipeline toggles, or null when their gate is disabled (view-only).
 */
export function getReviewerTargetStage(
  role: UserRole | string | undefined,
  settings: PipelineSettings
): ApprovalStage | null {
  if (role === "coordinator") {
    return settings.coordinatorApproval ? "pending_coordinator" : null;
  }
  if (role === "department_admin") {
    return settings.hodApproval ? "pending_hod" : null;
  }
  if (role === "dean") {
    return settings.deanApproval ? "pending_dean" : null;
  }
  return null;
}

export function isReviewerGateDisabled(
  role: UserRole | string | undefined,
  settings: PipelineSettings
): boolean {
  if (role === "coordinator") return !settings.coordinatorApproval;
  if (role === "department_admin") return !settings.hodApproval;
  if (role === "dean") return !settings.deanApproval;
  return false;
}

/**
 * Returns the exact record stages visible in counts, analytics, formula eval, and
 * exports for each role so unapproved upstream submissions never leak into higher
 * dashboards prematurely.
 */
export function getVisibleApprovalStagesForRole(
  role: UserRole | string | undefined,
  opts?: { includeRejectedInSheet?: boolean }
): ApprovalStage[] {
  let stages: ApprovalStage[];
  if (role === "super_admin" || role === "developer") {
    stages = ["approved"];
  } else if (role === "dean") {
    stages = ["pending_dean", "approved"];
  } else if (role === "department_admin") {
    stages = ["pending_hod", "pending_dean", "approved"];
  } else if (role === "coordinator" || role === "faculty") {
    stages = ["pending_coordinator", "pending_hod", "pending_dean", "approved"];
  } else {
    stages = ["approved"];
  }

  if (
    opts?.includeRejectedInSheet &&
    (role === "faculty" || role === "coordinator" || role === "department_admin")
  ) {
    return [...stages, "rejected"];
  }
  return stages;
}

export function approvalStageBadgeMeta(stage: ApprovalStage | string | null | undefined): {
  label: string;
  shortLabel: string;
  toneClass: string;
} {
  switch (stage) {
    case "pending_coordinator":
      return {
        label: "Pending Coordinator Approval",
        shortLabel: "Pending Coordinator",
        toneClass: "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning",
      };
    case "pending_hod":
      return {
        label: "Pending HOD Verification",
        shortLabel: "Pending HOD",
        toneClass: "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning",
      };
    case "pending_dean":
      return {
        label: "Pending Dean Approval",
        shortLabel: "Pending Dean",
        toneClass: "bg-semantic-info-bg border-semantic-info-border text-semantic-info",
      };
    case "rejected":
      return {
        label: "Returned for Correction",
        shortLabel: "Returned",
        toneClass: "bg-semantic-error-bg border-semantic-error-border text-semantic-error",
      };
    default:
      return {
        label: "Approved (Published to Super Admin)",
        shortLabel: "Approved",
        toneClass: "bg-semantic-success-bg border-semantic-success-border text-semantic-success",
      };
  }
}

export function describePipelineFlowForUploader(
  actorRole: UserRole | string,
  settings: PipelineSettings
): string {
  const initial = resolveInitialApprovalStage(actorRole, settings);
  if (initial === "approved") {
    return "Direct publish to Approved (visible in Super Admin immediately)";
  }
  const chain: string[] = [];
  let cursor: ApprovalStage | null = initial;
  while (cursor && cursor !== "approved") {
    if (cursor === "pending_coordinator") chain.push("Coordinator");
    else if (cursor === "pending_hod") chain.push("HOD");
    else if (cursor === "pending_dean") chain.push("Dean");
    cursor = resolveNextApprovalStage(cursor, settings);
  }
  chain.push("Super Admin");
  return chain.join(" -> ");
}
