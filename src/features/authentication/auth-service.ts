import { UserRole, UserProfile } from "@/types/auth";

export interface AuthSession {
  user: {
    id: string;
    email: string;
  };
  profile: UserProfile;
}

export class AuthService {
  /**
   * Enforce strict six-role portal access boundaries.
   * Developer has every Super Admin power, including the Super Admin portal (owner decision, 2026-12-06).
   * Dean has access to Dean monitoring and institutional analytics.
   */
  static isRoutePermitted(role: UserRole, pathname: string): boolean {
    if (pathname.startsWith("/developer")) {
      return role === "developer";
    }
    if (pathname.startsWith("/super-admin")) {
      return role === "super_admin" || role === "developer";
    }
    if (pathname.startsWith("/dean")) {
      return role === "dean";
    }
    if (pathname.startsWith("/department-admin")) {
      return role === "department_admin";
    }
    if (pathname.startsWith("/coordinator")) {
      return role === "coordinator" || role === "department_admin";
    }
    if (pathname.startsWith("/faculty")) {
      return role === "faculty" || role === "coordinator" || role === "department_admin";
    }
    if (
      pathname.startsWith("/analytics") ||
      pathname.startsWith("/audit-logs") ||
      pathname.startsWith("/approvals") ||
      pathname.startsWith("/evidence") ||
      pathname.startsWith("/workbooks") ||
      pathname.startsWith("/portal")
    ) {
      return true;
    }
    return true;
  }

  /**
   * Resolve dedicated login route for a given role
   */
  static getRoleLoginRoute(role: UserRole): string {
    switch (role) {
      case "developer":
        return "/developer/login";
      case "super_admin":
        return "/super-admin/login";
      case "dean":
        return "/dean/login";
      case "department_admin":
        return "/department-admin/login";
      case "coordinator":
        return "/coordinator/login";
      case "faculty":
        return "/faculty/login";
      default:
        return "/auth/login";
    }
  }

  /**
   * Resolve default landing portal route for a given user role
   */
  static getRoleLandingRoute(role: UserRole): string {
    switch (role) {
      case "developer":
        return "/developer";
      case "super_admin":
        return "/super-admin";
      case "dean":
        return "/dean";
      case "department_admin":
        return "/department-admin";
      case "coordinator":
        return "/coordinator";
      case "faculty":
        return "/faculty";
      default:
        return "/auth/login";
    }
  }

  /**
   * Whether the role is permitted to mutate institutional records
   */
  static canMutateRecords(role?: UserRole | null): boolean {
    return (
      role === "super_admin" ||
      role === "developer" ||
      role === "dean" ||
      role === "department_admin" ||
      role === "coordinator" ||
      role === "faculty"
    );
  }

  /**
   * Verify if account is active and not suspended
   */
  static canAuthenticate(profile: UserProfile): { allowed: boolean; reason?: string } {
    if (!profile.isActive) {
      return { allowed: false, reason: "Account has been deactivated by administrator." };
    }
    return { allowed: true };
  }
}
