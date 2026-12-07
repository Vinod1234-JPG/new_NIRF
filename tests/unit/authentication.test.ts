import { describe, it, expect } from "vitest";
import { AuthService } from "@/features/authentication/auth-service";
import { sameOrigin } from "@/features/portal/server";
import { ProvisioningService, ProvisionUserRequest } from "@/features/authentication/provisioning-service";
import {
  getDashboardPathForRole,
  isRolePermittedForPath,
  matchProtectedRoute,
  normalizeUserRole,
  sanitizeNextRedirectPath,
} from "@/lib/rbac";
import { UserProfile } from "@/types/auth";
import { canWrite, recordSchema } from "@/features/portal/model";

describe("Phase 03: Five-Role Authentication & User Hierarchy Invariants", () => {
  const mockDeveloper: UserProfile = {
    id: "u-dev-1",
    email: "dev@mitmysore.ac.in",
    fullName: "Lead Developer",
    role: "developer",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const mockSuperAdmin: UserProfile = {
    id: "u-sa-1",
    email: "super.admin@mitmysore.ac.in",
    fullName: "Institutional Chair",
    role: "super_admin",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const mockDean: UserProfile = {
    id: "u-dean-1",
    email: "dean@mitmysore.ac.in",
    fullName: "Dean Quality",
    role: "dean",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const mockCseDeptAdmin: UserProfile = {
    id: "u-hod-cse",
    email: "cse.hod@mitmysore.ac.in",
    fullName: "CSE HOD",
    role: "department_admin",
    departmentId: "dept-cse-1",
    departmentCode: "CSE",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const mockCoordinator: UserProfile = {
    id: "u-coord-1",
    email: "cse.coord@mitmysore.ac.in",
    fullName: "CSE Coordinator",
    role: "coordinator",
    departmentId: "dept-cse-1",
    departmentCode: "CSE",
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  describe("1. Five-Role Route Protection & Developer Separation", () => {
    it("Developer has every Super Admin power but not the Dean/HOD/Coordinator portals", () => {
      expect(AuthService.isRoutePermitted("developer", "/developer")).toBe(true);
      expect(AuthService.isRoutePermitted("developer", "/super-admin")).toBe(true);
      expect(AuthService.isRoutePermitted("developer", "/dean")).toBe(false);
      expect(AuthService.isRoutePermitted("developer", "/department-admin")).toBe(false);
      expect(AuthService.isRoutePermitted("developer", "/coordinator")).toBe(false);
    });

    it("Super Admin and Dean have separate dedicated portal routes", () => {
      expect(AuthService.isRoutePermitted("super_admin", "/super-admin")).toBe(true);
      expect(AuthService.isRoutePermitted("super_admin", "/dean")).toBe(false);
      expect(AuthService.isRoutePermitted("dean", "/dean")).toBe(true);
      expect(AuthService.isRoutePermitted("dean", "/super-admin")).toBe(false);
      expect(AuthService.isRoutePermitted("dean", "/developer")).toBe(false);
    });

    it("Institutional write roles, including Developer, can mutate records", () => {
      expect(AuthService.canMutateRecords("dean")).toBe(true);
      expect(AuthService.canMutateRecords("developer")).toBe(true);
      expect(AuthService.canMutateRecords("super_admin")).toBe(true);
      expect(AuthService.canMutateRecords("department_admin")).toBe(true);
      expect(AuthService.canMutateRecords("coordinator")).toBe(true);
    });

    it("Department Admin accesses HOD and Coordinator views cleanly", () => {
      expect(AuthService.isRoutePermitted("department_admin", "/department-admin")).toBe(true);
      expect(AuthService.isRoutePermitted("department_admin", "/coordinator")).toBe(true);
      expect(AuthService.isRoutePermitted("department_admin", "/super-admin")).toBe(false);
      expect(AuthService.isRoutePermitted("coordinator", "/coordinator")).toBe(true);
      expect(AuthService.isRoutePermitted("coordinator", "/department-admin")).toBe(false);
    });

    it("Dedicated login routes exist for all five roles", () => {
      expect(AuthService.getRoleLoginRoute("developer")).toBe("/developer/login");
      expect(AuthService.getRoleLoginRoute("super_admin")).toBe("/super-admin/login");
      expect(AuthService.getRoleLoginRoute("dean")).toBe("/dean/login");
      expect(AuthService.getRoleLoginRoute("department_admin")).toBe("/department-admin/login");
      expect(AuthService.getRoleLoginRoute("coordinator")).toBe("/coordinator/login");
    });

    it("Inactive user authentication is rejected", () => {
      const inactiveUser = { ...mockCoordinator, isActive: false };
      const authCheck = AuthService.canAuthenticate(inactiveUser);
      expect(authCheck.allowed).toBe(false);
      expect(authCheck.reason).toContain("deactivated");
    });
  });

  describe("2. User Provisioning Hierarchy & Isolation Invariants", () => {
    it("Developer has Super Admin provisioning powers with the same limits", () => {
      const hod = ProvisioningService.prepareProvisioningPayload({
        actor: mockDeveloper,
        targetRole: "department_admin",
        targetDepartmentId: "dept-me-1",
        fullName: "ME HOD",
        email: "me.hod@mitmysore.ac.in",
      });
      expect(hod.success).toBe(true);

      const sa = ProvisioningService.prepareProvisioningPayload({
        actor: mockDeveloper,
        targetRole: "super_admin",
        targetDepartmentId: "dept-me-1",
        fullName: "New Super Admin",
        email: "sa2@mitmysore.ac.in",
      });
      expect(sa.success).toBe(true);
      expect(sa.user?.departmentId).toBeUndefined();

      const dev = ProvisioningService.prepareProvisioningPayload({
        actor: mockDeveloper,
        targetRole: "developer",
        fullName: "Dev 2",
        email: "dev2@mitmysore.ac.in",
      });
      expect(dev.success).toBe(false);
    });

    it("Super Admin still cannot create Super Admin or Developer accounts", () => {
      const superAdmin = { ...mockDeveloper, role: "super_admin" as const };
      for (const targetRole of ["super_admin", "developer"] as const) {
        const res = ProvisioningService.prepareProvisioningPayload({
          actor: superAdmin,
          targetRole,
          fullName: "Elevated",
          email: "elevated@mitmysore.ac.in",
        });
        expect(res.success).toBe(false);
      }
    });

    it("Coordinator and read-only Dean cannot provision institutional users", () => {
      for (const actor of [mockCoordinator, mockDean]) {
        const res = ProvisioningService.prepareProvisioningPayload({
          actor,
          targetRole: "coordinator",
          fullName: "Test User",
          email: "test@mitmysore.ac.in",
        });
        expect(res.success).toBe(false);
      }

      const deanProvision = ProvisioningService.prepareProvisioningPayload({
        actor: mockDean,
        targetRole: "department_admin",
        targetDepartmentId: "dept-me-1",
        fullName: "ME HOD",
        email: "me.hod@mitmysore.ac.in",
      });
      expect(deanProvision.success).toBe(false);
    });

    it("Dean can edit records (owner decision 2026-12-07); every role but none can write", () => {
      expect(canWrite("dean")).toBe(true);
      expect(canWrite("super_admin")).toBe(true);
      expect(canWrite("department_admin")).toBe(true);
      expect(canWrite("coordinator")).toBe(true);
      expect(canWrite(undefined)).toBe(false);
    });

    it("Web-form saves reject text in number columns of uploaded modules; imports keep cells verbatim", () => {
      const cat = {
        id: "custom-x",
        module: "X",
        name: "X",
        view: "records",
        scope: "verified-department-and-category-assignment",
        capacity: 10,
        isCustom: true,
        fields: [{ key: "H", label: "Approved Intake", type: "number", computed: false, options: [] }],
      } as unknown as Parameters<typeof recordSchema>[0];
      const strict = recordSchema(cat, { strictNumbers: true });
      expect(strict.safeParse({ H: "not-a-number" }).success).toBe(false);
      for (const ok of [60, "60", "1,20,000", "45%", "NA", "-"]) {
        expect(strict.safeParse({ H: ok }).success).toBe(true);
      }
      expect(recordSchema(cat).safeParse({ H: "Pending" }).success).toBe(true);
    });

    it("Department Admin can provision multiple coordinators locked to own department", () => {
      const res1 = ProvisioningService.prepareProvisioningPayload({
        actor: mockCseDeptAdmin,
        targetRole: "coordinator",
        targetDepartmentId: "dept-cse-1",
        fullName: "Coordinator 1",
        email: "coord1@mitmysore.ac.in",
      });
      expect(res1.success).toBe(true);
      expect(res1.user?.departmentId).toBe("dept-cse-1");

      const res2 = ProvisioningService.prepareProvisioningPayload({
        actor: mockCseDeptAdmin,
        targetRole: "coordinator",
        fullName: "Coordinator 2",
        email: "coord2@mitmysore.ac.in",
      });
      expect(res2.success).toBe(true);
      expect(res2.user?.departmentId).toBe("dept-cse-1");
    });

    it("Department Admin cannot provision users for another department", () => {
      const res = ProvisioningService.prepareProvisioningPayload({
        actor: mockCseDeptAdmin,
        targetRole: "coordinator",
        targetDepartmentId: "dept-ece-999",
        fullName: "ECE User",
        email: "ece@mitmysore.ac.in",
      });
      expect(res.success).toBe(false);
      expect(res.error).toContain("Cross-department violation");
    });

    it("Department Admin cannot escalate privileges", () => {
      const res = ProvisioningService.prepareProvisioningPayload({
        actor: mockCseDeptAdmin,
        targetRole: "dean",
        fullName: "Unauthorized Dean",
        email: "rogue@mitmysore.ac.in",
      });
      expect(res.success).toBe(false);
    });

    it("Super Admin provisions Dean (institutional) and HOD (department-bound)", () => {
      const deanRes = ProvisioningService.prepareProvisioningPayload({
        actor: mockSuperAdmin,
        targetRole: "dean",
        fullName: "Dean Academic Quality",
        email: "dean@mitmysore.ac.in",
      });
      expect(deanRes.success).toBe(true);
      expect(deanRes.user?.departmentId).toBeUndefined();

      const hodRes = ProvisioningService.prepareProvisioningPayload({
        actor: mockSuperAdmin,
        targetRole: "department_admin",
        targetDepartmentId: "dept-me-3",
        fullName: "ME HOD",
        email: "me.hod@mitmysore.ac.in",
      });
      expect(hodRes.success).toBe(true);
      expect(hodRes.user?.departmentId).toBe("dept-me-3");

      const missingDeptRes = ProvisioningService.prepareProvisioningPayload({
        actor: mockSuperAdmin,
        targetRole: "department_admin",
        fullName: "Missing Dept HOD",
        email: "missing@mitmysore.ac.in",
      });
      expect(missingDeptRes.success).toBe(false);
    });
  });

  describe("3. Edge Middleware RBAC Rules & Safe Post-Login Redirects", () => {
    it("matches all protected institutional and role portals accurately", () => {
      expect(matchProtectedRoute("/analytics")?.login).toBe("/auth/login");
      expect(matchProtectedRoute("/evidence")?.login).toBe("/auth/login");
      expect(matchProtectedRoute("/audit-logs")?.login).toBe("/auth/login");
      expect(matchProtectedRoute("/workbooks/TLR")?.login).toBe("/auth/login");
      expect(matchProtectedRoute("/portal/tlr-faculty-master")?.login).toBe("/auth/login");
      expect(matchProtectedRoute("/super-admin")?.login).toBe("/super-admin/login");
      expect(matchProtectedRoute("/developer")?.login).toBe("/developer/login");
      expect(matchProtectedRoute("/")).toBeNull();
      expect(matchProtectedRoute("/unauthorized")).toBeNull();
    });

    it("enforces role permissions on shared and role-specific routes", () => {
      expect(isRolePermittedForPath("super_admin", "/analytics")).toBe(true);
      expect(isRolePermittedForPath("coordinator", "/workbooks/TLR")).toBe(true);
      expect(isRolePermittedForPath("dean", "/super-admin")).toBe(false);
      expect(isRolePermittedForPath("coordinator", "/department-admin")).toBe(false);
      expect(isRolePermittedForPath("developer", "/analytics")).toBe(true);
      expect(isRolePermittedForPath("developer", "/super-admin")).toBe(true);
      expect(isRolePermittedForPath("developer", "/developer")).toBe(true);
      expect(normalizeUserRole("SUPER_ADMIN")).toBe("super_admin");
      expect(normalizeUserRole("unknown")).toBeNull();
      expect(getDashboardPathForRole("dean")).toBe("/dean");
    });

    it("sanitizes ?next= paths against open redirects, login loops, and unauthorized roles", () => {
      expect(sanitizeNextRedirectPath("https://evil.example/phish", "super_admin")).toBeNull();
      expect(sanitizeNextRedirectPath("//evil.example/phish", "super_admin")).toBeNull();
      expect(sanitizeNextRedirectPath("/auth/login", "super_admin")).toBeNull();
      expect(sanitizeNextRedirectPath("/unauthorized", "super_admin")).toBeNull();
      expect(sanitizeNextRedirectPath("/super-admin", "dean")).toBeNull();
      expect(sanitizeNextRedirectPath("/analytics?cycle=2026", "dean")).toBe("/analytics?cycle=2026");
      expect(sanitizeNextRedirectPath("/workbooks/TLR", "coordinator")).toBe("/workbooks/TLR");
    });

    it("sameOrigin blocks cross-site Sec-Fetch-Site and mismatched Origins while allowing proxy host matches", () => {
      const sameOriginReq = new Request("https://new-nirf.vercel.app/api/portal", {
        method: "POST",
        headers: { origin: "https://new-nirf.vercel.app", "sec-fetch-site": "same-origin" },
      });
      expect(sameOrigin(sameOriginReq)).toBe(true);

      const crossFetchReq = new Request("https://new-nirf.vercel.app/api/portal", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      });
      expect(sameOrigin(crossFetchReq)).toBe(false);

      const badOriginReq = new Request("https://new-nirf.vercel.app/api/portal", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      });
      expect(sameOrigin(badOriginReq)).toBe(false);

      const forwardedProxyReq = new Request("http://127.0.0.1:3000/api/portal", {
        method: "POST",
        headers: {
          origin: "https://new-nirf.vercel.app",
          "x-forwarded-host": "new-nirf.vercel.app",
          "x-forwarded-proto": "https",
        },
      });
      expect(sameOrigin(forwardedProxyReq)).toBe(true);
    });
  });
});
