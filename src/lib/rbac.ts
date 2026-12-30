import type { UserRole } from "@/types/auth";

export interface RoleRouteRule {
  prefix: string;
  login: string;
  allowedRoles: readonly UserRole[];
}

export const ROLE_ROUTE_RULES: readonly RoleRouteRule[] = [
  {
    prefix: "/developer",
    login: "/developer/login",
    allowedRoles: ["developer"],
  },
  {
    prefix: "/super-admin",
    login: "/super-admin/login",
    // Developer has every Super Admin power (owner decision, 2026-12-06).
    allowedRoles: ["super_admin", "developer"],
  },
  {
    prefix: "/dean",
    login: "/dean/login",
    allowedRoles: ["dean"],
  },
  {
    prefix: "/department-admin",
    login: "/department-admin/login",
    allowedRoles: ["department_admin"],
  },
  {
    prefix: "/coordinator",
    login: "/coordinator/login",
    allowedRoles: ["department_admin", "coordinator"],
  },
  {
    prefix: "/faculty",
    login: "/faculty/login",
    allowedRoles: ["department_admin", "coordinator", "faculty"],
  },
  {
    prefix: "/analytics",
    login: "/auth/login",
    allowedRoles: ["super_admin", "developer", "dean", "department_admin", "coordinator", "faculty"],
  },
  {
    prefix: "/evidence",
    login: "/auth/login",
    allowedRoles: ["super_admin", "developer", "dean", "department_admin", "coordinator", "faculty"],
  },
  {
    prefix: "/approvals",
    login: "/auth/login",
    allowedRoles: ["super_admin", "developer", "dean", "department_admin", "coordinator", "faculty"],
  },
  {
    prefix: "/excel-manager",
    login: "/auth/login",
    allowedRoles: ["super_admin", "developer", "dean"],
  },
  {
    prefix: "/audit-logs",
    login: "/auth/login",
    allowedRoles: ["super_admin", "developer", "dean", "department_admin", "coordinator", "faculty"],
  },
  {
    prefix: "/workbooks",
    login: "/auth/login",
    allowedRoles: ["super_admin", "developer", "dean", "department_admin", "coordinator", "faculty"],
  },
  {
    prefix: "/portal",
    login: "/auth/login",
    allowedRoles: ["super_admin", "developer", "dean", "department_admin", "coordinator", "faculty"],
  },
];

const VALID_ROLES = new Set<UserRole>([
  "developer",
  "super_admin",
  "dean",
  "department_admin",
  "coordinator",
  "faculty",
]);

const ROLE_DEFAULT_DASHBOARD: Record<UserRole, string> = {
  developer: "/developer",
  super_admin: "/super-admin",
  dean: "/dean",
  department_admin: "/department-admin",
  coordinator: "/coordinator",
  faculty: "/faculty",
};

export function normalizeUserRole(raw: unknown): UserRole | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase() as UserRole;
  return VALID_ROLES.has(trimmed) ? trimmed : null;
}

export function getDashboardPathForRole(role: UserRole): string {
  return ROLE_DEFAULT_DASHBOARD[role] || "/auth/login";
}

export function matchProtectedRoute(pathname: string): RoleRouteRule | null {
  for (const rule of ROLE_ROUTE_RULES) {
    if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
      return rule;
    }
  }
  return null;
}

export function isRolePermittedForPath(role: UserRole, pathname: string): boolean {
  const cleanPath = pathname.split("?")[0] || "/";
  const matched = matchProtectedRoute(cleanPath);
  if (!matched) {
    return true;
  }
  return matched.allowedRoles.includes(role);
}

/**
 * Validates `?next=` post-login redirect targets to prevent open redirects,
 * login redirect loops, and redirecting into an unauthorized role route.
 */
export function sanitizeNextRedirectPath(
  rawNext: string | null | undefined,
  role?: UserRole | null
): string | null {
  if (!rawNext || typeof rawNext !== "string") return null;
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }
  const cleanPath = trimmed.split("?")[0] || "/";
  if (
    cleanPath === "/" ||
    cleanPath === "/unauthorized" ||
    cleanPath.startsWith("/auth") ||
    cleanPath.endsWith("/login") ||
    cleanPath.startsWith("/api")
  ) {
    return null;
  }
  if (role && !isRolePermittedForPath(role, cleanPath)) {
    return null;
  }
  return trimmed;
}
