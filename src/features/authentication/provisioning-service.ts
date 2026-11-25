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
   * Enforce strict five-role provisioning hierarchy and department boundary invariants.
   * Super Admin manages Deans, HODs, and Coordinators.
   * HOD manages Coordinators inside their own department only.
   * Dean and Coordinator have zero user provisioning privileges.
   * Developer is an independent technical role with no institutional user-provisioning power by default.
   */
  static validateProvisioningRights(req: ProvisionUserRequest): { allowed: boolean; reason?: string } {
    const { actor, targetRole, targetDepartmentId } = req;

    if (!actor.isActive) {
      return { allowed: false, reason: "Inactive accounts cannot provision users." };
    }

    if (actor.role === "coordinator") {
      return { allowed: false, reason: "Coordinators have zero user provisioning privileges." };
    }

    if (actor.role === "dean") {
      return { allowed: false, reason: "Dean is a read-only institutional role and cannot provision users." };
    }

    if (actor.role === "developer") {
      return {
        allowed: false,
        reason: "Developer does not have institutional user provisioning privileges by default.",
      };
    }

    if (actor.role === "department_admin") {
      if (targetRole !== "coordinator") {
        return {
          allowed: false,
          reason: "Department Admins can only create Department NIRF Coordinators.",
        };
      }

      if (!actor.departmentId) {
        return { allowed: false, reason: "Department Admin has no assigned department." };
      }

      if (targetDepartmentId && targetDepartmentId !== actor.departmentId) {
        return {
          allowed: false,
          reason: "Cross-department violation: You cannot create coordinators for another department.",
        };
      }
    }

    if (actor.role === "super_admin") {
      if (targetRole === "developer" || targetRole === "super_admin") {
        return {
          allowed: false,
          reason: "Super Admins cannot provision Developer or Super Admin accounts via portal invite.",
        };
      }

      if (
        (targetRole === "department_admin" || targetRole === "coordinator") &&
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
      req.actor.role === "department_admin"
        ? req.actor.departmentId
        : req.targetRole === "dean"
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
