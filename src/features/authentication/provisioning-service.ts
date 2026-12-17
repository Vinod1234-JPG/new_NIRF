import { UserRole, UserProfile } from "@/types/auth";

export interface ProvisionUserRequest {
  actor: UserProfile;
  targetRole: UserRole;
  targetDepartmentId?: string;
  fullName: string;
  email: string;
  phone?: string;
  designation?: string;
}

export interface ProvisionUserResult {
  success: boolean;
  error?: string;
  user?: Partial<UserProfile>;
}

export class ProvisioningService {
  /**
   * Enforce strict six-role provisioning hierarchy and department boundary invariants.
   * Super Admin manages Deans, HODs, Coordinators, and Faculty.
   * HOD manages Coordinators and Faculty inside their own department only.
   * Coordinator manages Faculty inside their own department only.
   * Dean and Faculty have zero user provisioning privileges.
   * Developer has Super Admin's rights and can also create Super Admin accounts.
   */
  static validateProvisioningRights(req: ProvisionUserRequest): { allowed: boolean; reason?: string } {
    const { actor, targetRole, targetDepartmentId } = req;

    if (!actor.isActive) {
      return { allowed: false, reason: "Inactive accounts cannot provision users." };
    }

    if (actor.role === "faculty") {
      return { allowed: false, reason: "Faculty accounts have zero user provisioning privileges." };
    }

    if (actor.role === "coordinator") {
      if (targetRole !== "faculty") {
        return {
          allowed: false,
          reason: "Coordinators can only create Faculty accounts inside their own department.",
        };
      }
      if (!actor.departmentId) {
        return { allowed: false, reason: "Coordinator has no assigned department." };
      }
      if (targetDepartmentId && targetDepartmentId !== actor.departmentId) {
        return {
          allowed: false,
          reason: "Cross-department violation: You cannot create faculty for another department.",
        };
      }
    }

    if (actor.role === "department_admin") {
      if (targetRole !== "coordinator" && targetRole !== "faculty") {
        return {
          allowed: false,
          reason: "Department Admins can only create Department NIRF Coordinators or Faculty.",
        };
      }

      if (!actor.departmentId) {
        return { allowed: false, reason: "Department Admin has no assigned department." };
      }

      if (targetDepartmentId && targetDepartmentId !== actor.departmentId) {
        return {
          allowed: false,
          reason: "Cross-department violation: You cannot create departmental users for another department.",
        };
      }
    }

    if (actor.role === "dean") {
      return { allowed: false, reason: "Dean has read-only user provisioning and cannot create accounts." };
    }

    // Developer has Super Admin's provisioning rights, and may also create
    // Super Admin accounts (owner decision, 2026-12-06). Nobody can create a
    // Developer account through the portal.
    if (actor.role === "super_admin" || actor.role === "developer") {
      if (targetRole === "developer") {
        return {
          allowed: false,
          reason: "Portal invite cannot provision Developer accounts.",
        };
      }
      if (targetRole === "super_admin" && actor.role !== "developer") {
        return {
          allowed: false,
          reason: "Only the Developer can create Super Admin accounts.",
        };
      }

      if (
        (targetRole === "department_admin" ||
          targetRole === "coordinator" ||
          targetRole === "faculty") &&
        !targetDepartmentId
      ) {
        return {
          allowed: false,
          reason: "Target department ID is required when creating departmental users.",
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Validate provisioning metadata and resolve department inheritance prior to Supabase Admin invite
   */
  static prepareProvisioningPayload(req: ProvisionUserRequest): ProvisionUserResult {
    const check = this.validateProvisioningRights(req);
    if (!check.allowed) {
      return { success: false, error: check.reason };
    }

    const resolvedDeptId =
      req.actor.role === "department_admin" || req.actor.role === "coordinator"
        ? req.actor.departmentId
        : req.targetRole === "dean" || req.targetRole === "super_admin"
        ? undefined
        : req.targetDepartmentId;

    const preparedUser: Partial<UserProfile> = {
      email: req.email.toLowerCase().trim(),
      fullName: req.fullName.trim(),
      phone: req.phone,
      designation: req.designation,
      role: req.targetRole,
      departmentId: resolvedDeptId,
      isActive: true,
    };

    return { success: true, user: preparedUser };
  }
}
