import type { UserRole } from "@/types/auth";

/**
 * Multi-stage approval workflow (owner decision 2026-12-23).
 *
 *   Faculty (Guide) -> Coordinator -> HOD -> Dean -> Super Admin -> Approved
 *
 * Approving moves an item up to the next enabled gate. Returning (rejecting) moves it
 * DOWN ONE LEVEL, with a message, to whoever sent it up:
 *   Super Admin -> Dean, Dean -> HOD, HOD -> Coordinator, Coordinator -> Faculty.
 *
 * Whoever holds a returned item can:
 *   - fix it (edit) and resubmit — the item restarts the FULL chain from the start
 *     of the original submitter's route;
 *   - resubmit it unchanged (same restart); or
 *   - return it one more level down with their own message (never below the submitter).
 * The original submitter (bottom of the chain) can only fix and resubmit.
 *
 * Super Admin can switch each gate ON/OFF. A disabled gate is skipped both on the way
 * up and on the way down.
 */
export const APPROVAL_STAGES = [
  "pending_coordinator",
  "pending_hod",
  "pending_dean",
  "pending_super_admin",
  "approved",
  "returned_faculty",
  "returned_coordinator",
  "returned_hod",
  "returned_dean",
] as const;

export type ApprovalStage = (typeof APPROVAL_STAGES)[number];

/** Stages that mean "waiting for someone above to approve". */
export const PENDING_STAGES: ApprovalStage[] = [
  "pending_coordinator",
  "pending_hod",
  "pending_dean",
  "pending_super_admin",
];

/** Stages that mean "sent back down with a message". */
export const RETURNED_STAGES: ApprovalStage[] = [
  "returned_faculty",
  "returned_coordinator",
  "returned_hod",
  "returned_dean",
];

export interface PipelineSettings {
  coordinatorApproval: boolean;
  hodApproval: boolean;
  deanApproval: boolean;
  superAdminApproval: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_PIPELINE_SETTINGS: PipelineSettings = {
  coordinatorApproval: true,
  hodApproval: true,
  deanApproval: true,
  superAdminApproval: true,
};

export function normalizePipelineSettings(raw: unknown): PipelineSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_PIPELINE_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const pick = (key: keyof Omit<PipelineSettings, "updatedAt" | "updatedBy">) =>
    typeof obj[key] === "boolean" ? (obj[key] as boolean) : DEFAULT_PIPELINE_SETTINGS[key];
  return {
    coordinatorApproval: pick("coordinatorApproval"),
    hodApproval: pick("hodApproval"),
    deanApproval: pick("deanApproval"),
    superAdminApproval: pick("superAdminApproval"),
    ...(typeof obj.updatedAt === "string" ? { updatedAt: obj.updatedAt } : {}),
    ...(typeof obj.updatedBy === "string" ? { updatedBy: obj.updatedBy } : {}),
  };
}

// ---------------------------------------------------------------------------
// Levels: 0 Faculty, 1 Coordinator, 2 HOD, 3 Dean, 4 Super Admin
// ---------------------------------------------------------------------------

type Level = 0 | 1 | 2 | 3 | 4;

const GATE_STAGE: Record<1 | 2 | 3 | 4, ApprovalStage> = {
  1: "pending_coordinator",
  2: "pending_hod",
  3: "pending_dean",
  4: "pending_super_admin",
};

const RETURNED_STAGE: Record<0 | 1 | 2 | 3, ApprovalStage> = {
  0: "returned_faculty",
  1: "returned_coordinator",
  2: "returned_hod",
  3: "returned_dean",
};

/** Workflow level of a role. Super Admin and Developer sit at the top (4). */
export function roleLevel(role: UserRole | string | null | undefined): Level {
  switch (role) {
    case "faculty":
      return 0;
    case "coordinator":
      return 1;
    case "department_admin":
      return 2;
    case "dean":
      return 3;
    case "super_admin":
    case "developer":
      return 4;
    default:
      // Unknown or missing submitter role: treat as the bottom of the chain.
      return 0;
  }
}

function gateEnabled(level: 1 | 2 | 3 | 4, s: PipelineSettings): boolean {
  if (level === 1) return s.coordinatorApproval;
  if (level === 2) return s.hodApproval;
  if (level === 3) return s.deanApproval;
  return s.superAdminApproval;
}

/** First enabled gate strictly above `fromLevel`, or "approved". */
function firstGateAbove(fromLevel: number, s: PipelineSettings): ApprovalStage {
  for (let l = fromLevel + 1; l <= 4; l++) {
    const lvl = l as 1 | 2 | 3 | 4;
    if (gateEnabled(lvl, s)) return GATE_STAGE[lvl];
  }
  return "approved";
}

/** Level of the person currently acting on a stage (pending gate or returned holder). */
export function stageHolderLevel(stage: ApprovalStage | string | null | undefined): Level | null {
  switch (stage) {
    case "returned_faculty":
      return 0;
    case "pending_coordinator":
    case "returned_coordinator":
      return 1;
    case "pending_hod":
    case "returned_hod":
      return 2;
    case "pending_dean":
    case "returned_dean":
      return 3;
    case "pending_super_admin":
      return 4;
    default:
      return null;
  }
}

export function isPendingStage(stage: string | null | undefined): boolean {
  return PENDING_STAGES.includes(stage as ApprovalStage);
}

export function isReturnedStage(stage: string | null | undefined): boolean {
  return RETURNED_STAGES.includes(stage as ApprovalStage);
}

/**
 * First stage for a new or edited item, based on who submitted it.
 * Faculty -> Coordinator -> HOD -> Dean -> Super Admin (skipping disabled gates).
 * A Super Admin's own upload is approved immediately.
 */
export function resolveInitialApprovalStage(
  actorRole: UserRole | string,
  settings: PipelineSettings
): ApprovalStage {
  const lvl = roleLevel(actorRole);
  if (lvl >= 4) return "approved";
  return firstGateAbove(lvl, settings);
}

/** Where an item goes when the reviewer at `currentStage` approves it. */
export function resolveNextApprovalStage(
  currentStage: ApprovalStage | string | null | undefined,
  settings: PipelineSettings
): ApprovalStage | null {
  if (!isPendingStage(currentStage)) return null;
  const lvl = stageHolderLevel(currentStage);
  if (lvl === null) return null;
  return firstGateAbove(lvl, settings);
}

/**
 * Where an item goes when the person at `currentStage` returns it one level down.
 * It lands with the next enabled reviewer below, never below the original submitter.
 * Returns null when nobody is below (the holder is the submitter).
 */
export function resolveReturnStage(
  currentStage: ApprovalStage | string | null | undefined,
  submitterRole: UserRole | string | null | undefined,
  settings: PipelineSettings
): ApprovalStage | null {
  const holder = stageHolderLevel(currentStage);
  if (holder === null) return null;
  const submitter = Math.min(roleLevel(submitterRole), 3) as 0 | 1 | 2 | 3;
  if (holder <= submitter) return null;
  for (let l = holder - 1; l > submitter; l--) {
    const lvl = l as 1 | 2 | 3;
    if (gateEnabled(lvl, settings)) return RETURNED_STAGE[lvl];
  }
  return RETURNED_STAGE[submitter];
}

/**
 * Where a returned item goes when its holder fixes it or resubmits it:
 * it restarts the full chain from the beginning of the original submitter's route.
 */
export function resolveResubmitStage(
  submitterRole: UserRole | string | null | undefined,
  settings: PipelineSettings
): ApprovalStage {
  return resolveInitialApprovalStage(
    roleLevel(submitterRole) >= 4 ? "dean" : String(submitterRole || "faculty"),
    settings
  );
}

/** Returned stage a role is responsible for, or null (Super Admin never receives returns). */
export function returnedStageForRole(role: UserRole | string | undefined): ApprovalStage | null {
  const lvl = roleLevel(role);
  if (lvl >= 4) return null;
  return RETURNED_STAGE[lvl as 0 | 1 | 2 | 3];
}

/**
 * The pending stage a reviewer role can Approve / Return, or null when their gate is
 * switched OFF (view-only) or they are not a reviewer.
 */
export function getReviewerTargetStage(
  role: UserRole | string | undefined,
  settings: PipelineSettings
): ApprovalStage | null {
  const lvl = role === "faculty" ? 0 : roleLevel(role);
  if (lvl === 0) return null;
  const gate = lvl as 1 | 2 | 3 | 4;
  return gateEnabled(gate, settings) ? GATE_STAGE[gate] : null;
}

export function isReviewerGateDisabled(
  role: UserRole | string | undefined,
  settings: PipelineSettings
): boolean {
  if (role === "faculty" || !role) return false;
  const lvl = roleLevel(role);
  if (lvl === 0) return false;
  return !gateEnabled(lvl as 1 | 2 | 3 | 4, settings);
}

/** How far up the chain a stage has got (returned stages sit with their holder). */
function stageVisibilityLevel(stage: ApprovalStage): number {
  if (stage === "approved") return 5;
  return stageHolderLevel(stage) ?? 5;
}

/**
 * Stages each role sees in counts, analytics, formulas and exports. A role sees items
 * that have reached its own level or beyond, so unapproved lower-level work never leaks
 * upward. Returned items are only listed in sheets (option), never counted as data.
 * Super Admin / Developer metrics and official exports use Approved data only.
 */
export function getVisibleApprovalStagesForRole(
  role: UserRole | string | undefined,
  opts?: { includeRejectedInSheet?: boolean; includeReturned?: boolean }
): ApprovalStage[] {
  if (role === "super_admin" || role === "developer" || !role) {
    return ["approved"];
  }
  const lvl = roleLevel(role);
  const includeReturned = Boolean(opts?.includeReturned || opts?.includeRejectedInSheet);
  return APPROVAL_STAGES.filter((stage) => {
    if (isReturnedStage(stage) && !includeReturned) return false;
    return stageVisibilityLevel(stage) >= lvl;
  });
}

const ROLE_LABEL: Record<number, string> = {
  0: "Faculty",
  1: "Coordinator",
  2: "HOD",
  3: "Dean",
  4: "Super Admin",
};

export function roleLevelLabel(role: UserRole | string | null | undefined): string {
  return ROLE_LABEL[roleLevel(role)];
}

export function approvalStageBadgeMeta(stage: ApprovalStage | string | null | undefined): {
  label: string;
  shortLabel: string;
  toneClass: string;
} {
  const warning = "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning";
  const info = "bg-semantic-info-bg border-semantic-info-border text-semantic-info";
  const error = "bg-semantic-error-bg border-semantic-error-border text-semantic-error";
  switch (stage) {
    case "pending_coordinator":
      return { label: "Pending Coordinator Approval", shortLabel: "Pending Coordinator", toneClass: warning };
    case "pending_hod":
      return { label: "Pending HOD Approval", shortLabel: "Pending HOD", toneClass: warning };
    case "pending_dean":
      return { label: "Pending Dean Approval", shortLabel: "Pending Dean", toneClass: info };
    case "pending_super_admin":
      return { label: "Pending Super Admin Approval", shortLabel: "Pending Super Admin", toneClass: info };
    case "returned_faculty":
      return { label: "Returned to Faculty for Correction", shortLabel: "Returned to Faculty", toneClass: error };
    case "returned_coordinator":
      return { label: "Returned to Coordinator", shortLabel: "Returned to Coordinator", toneClass: error };
    case "returned_hod":
      return { label: "Returned to HOD", shortLabel: "Returned to HOD", toneClass: error };
    case "returned_dean":
      return { label: "Returned to Dean", shortLabel: "Returned to Dean", toneClass: error };
    case "rejected":
      return { label: "Returned for Correction", shortLabel: "Returned", toneClass: error };
    default:
      return {
        label: "Approved by Super Admin",
        shortLabel: "Approved",
        toneClass: "bg-semantic-success-bg border-semantic-success-border text-semantic-success",
      };
  }
}

/** Human-readable route, e.g. "Coordinator -> HOD -> Dean -> Super Admin". */
export function describePipelineFlowForUploader(
  actorRole: UserRole | string,
  settings: PipelineSettings
): string {
  const initial = resolveInitialApprovalStage(actorRole, settings);
  if (initial === "approved") {
    return "Approved immediately (no approval step above)";
  }
  const chain: string[] = [];
  let cursor: ApprovalStage | null = initial;
  while (cursor && cursor !== "approved") {
    const lvl = stageHolderLevel(cursor);
    if (lvl !== null) chain.push(ROLE_LABEL[lvl]);
    cursor = resolveNextApprovalStage(cursor, settings);
  }
  return `${chain.join(" -> ")} -> Approved`;
}
