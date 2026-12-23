import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AuthService } from "@/features/authentication/auth-service";
import { ProvisioningService } from "@/features/authentication/provisioning-service";
import { canWrite, filterModulesAndCategoriesForCoordinator } from "@/features/portal/model";
import {
  getDashboardPathForRole,
  isRolePermittedForPath,
  normalizeUserRole,
} from "@/lib/rbac";
import type { UserProfile } from "@/types/auth";

describe("Sixth Role (Faculty) — RBAC, Provisioning, Sheet Unlocking & SQL Migration", () => {
  const cseDeptId = "11111111-1111-1111-1111-111111111111";
  const iseDeptId = "22222222-2222-2222-2222-222222222222";

  const mockHod: UserProfile = {
    id: "u-hod-cse",
    email: "csehod@mitmysore.in",
    fullName: "CSE HOD",
    role: "department_admin",
    departmentId: cseDeptId,
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const mockCoordinator: UserProfile = {
    id: "u-coord-cse",
    email: "csecoord@mitmysore.in",
    fullName: "CSE Coordinator",
    role: "coordinator",
    departmentId: cseDeptId,
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const mockFaculty: UserProfile = {
    id: "u-fac-cse",
    email: "faculty.cse@mitmysore.in",
    fullName: "Dr. CSE Faculty",
    role: "faculty",
    departmentId: cseDeptId,
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  it("registers faculty cleanly across RBAC helpers and AuthService", () => {
    expect(normalizeUserRole("faculty")).toBe("faculty");
    expect(getDashboardPathForRole("faculty")).toBe("/faculty");
    expect(AuthService.getRoleLoginRoute("faculty")).toBe("/faculty/login");
    expect(AuthService.getRoleLandingRoute("faculty")).toBe("/faculty");
    expect(AuthService.canMutateRecords("faculty")).toBe(true);
    expect(canWrite("faculty")).toBe(true);
  });

  it("isolates faculty away from privileged admin workspaces while allowing unlocked sheets", () => {
    expect(isRolePermittedForPath("faculty", "/faculty")).toBe(true);
    expect(isRolePermittedForPath("faculty", "/workbooks/TLR_13")).toBe(true);
    expect(isRolePermittedForPath("faculty", "/analytics")).toBe(true);
    expect(isRolePermittedForPath("faculty", "/coordinator")).toBe(false);
    expect(isRolePermittedForPath("faculty", "/department-admin")).toBe(false);
    expect(isRolePermittedForPath("faculty", "/super-admin")).toBe(false);
    expect(isRolePermittedForPath("faculty", "/dean")).toBe(false);
    expect(isRolePermittedForPath("faculty", "/developer")).toBe(false);

    // Coordinators and HODs can inspect /faculty as well
    expect(isRolePermittedForPath("coordinator", "/faculty")).toBe(true);
    expect(isRolePermittedForPath("department_admin", "/faculty")).toBe(true);
  });

  it("allows Coordinator and HOD to provision Faculty strictly within their own department", () => {
    const crossDeptReject = ProvisioningService.prepareProvisioningPayload({
      actor: mockCoordinator,
      targetRole: "faculty",
      targetDepartmentId: iseDeptId,
      fullName: "Cross Dept Blocked",
      email: "blocked@mitmysore.in",
    });
    expect(crossDeptReject.success).toBe(false);

    const coordFac = ProvisioningService.prepareProvisioningPayload({
      actor: mockCoordinator,
      targetRole: "faculty",
      fullName: "Prof. Ananya",
      email: "ananya@mitmysore.in",
    });
    expect(coordFac.success).toBe(true);
    expect(coordFac.user?.role).toBe("faculty");
    expect(coordFac.user?.departmentId).toBe(cseDeptId);

    const coordEscalation = ProvisioningService.prepareProvisioningPayload({
      actor: mockCoordinator,
      targetRole: "coordinator",
      fullName: "Rogue Coord",
      email: "rogue@mitmysore.in",
    });
    expect(coordEscalation.success).toBe(false);

    const hodFac = ProvisioningService.prepareProvisioningPayload({
      actor: mockHod,
      targetRole: "faculty",
      fullName: "Prof. Karthik",
      email: "karthik@mitmysore.in",
    });
    expect(hodFac.success).toBe(true);
    expect(hodFac.user?.departmentId).toBe(cseDeptId);
  });

  it("forbids Faculty from provisioning any account", () => {
    for (const targetRole of ["faculty", "coordinator", "department_admin", "dean"] as const) {
      const attempt = ProvisioningService.prepareProvisioningPayload({
        actor: mockFaculty,
        targetRole,
        fullName: "Unauthorized",
        email: "unauth@mitmysore.in",
      });
      expect(attempt.success).toBe(false);
    }
  });

  it("unlocks only explicitly assigned Excel sheets for Faculty via filterModulesAndCategoriesForCoordinator", () => {
    const mods = [
      {
        code: "TLR_13",
        name: "TLR",
        weight: 30,
        count: 1,
        description: "",
        filename: "TLR.xlsx",
        departmentIds: [cseDeptId],
      },
      {
        code: "RP_11",
        name: "RP",
        weight: 30,
        count: 1,
        description: "",
        filename: "RP.xlsx",
        departmentIds: [cseDeptId],
      },
    ];
    const cats = [
      {
        id: "cat-1",
        module: "TLR_13",
        name: "Faculty Master",
        description: "",
        dimension: "FSR",
        formulaCount: 0,
        capacity: 100,
        scope: "verified-department-and-category-assignment" as const,
        view: "table" as const,
        fields: [],
      },
      {
        id: "cat-2",
        module: "RP_11",
        name: "Publications PU",
        description: "",
        dimension: "PU",
        formulaCount: 0,
        capacity: 100,
        scope: "verified-department-and-category-assignment" as const,
        view: "table" as const,
        fields: [],
      },
    ];

    const unlockedOne = filterModulesAndCategoriesForCoordinator(
      mods,
      cats,
      cseDeptId,
      ["cat-1"]
    );
    expect(unlockedOne.categories.map((c) => c.id)).toEqual(["cat-1"]);
    expect(unlockedOne.modules.map((m) => m.code)).toEqual(["TLR_13"]);

    const lockedAll = filterModulesAndCategoriesForCoordinator(
      mods,
      cats,
      cseDeptId,
      []
    );
    expect(lockedAll.categories).toEqual([]);
    expect(lockedAll.modules).toEqual([]);
  });

  it("sends valid inviteSchema keys (name, department) from FacultyManagementPanel", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/staff/faculty-management-panel.tsx"),
      "utf8"
    );
    expect(src).toContain("name: invName.trim()");
    expect(src).toContain("department: member?.department_id");
    expect(src).toContain("data.activationLink");
    expect(src).toContain("data.autoUnlockedCount");
    expect(src).not.toContain("departmentId: member?.department_id");

    const inviteRouteSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/portal/invite/route.ts"),
      "utf8"
    );
    expect(inviteRouteSrc).toContain("coordinator_faculty_create_selected");
    expect(inviteRouteSrc).toContain("pickedCategoryIds.has(catId)");
    expect(src).toContain("categoryIds: actorRole === \"coordinator\" ? invCatIds : undefined");
    expect(src).not.toContain("Auto-Unlock: All");
    expect(inviteRouteSrc).toContain("autoUnlockedCount");
  });

  it("includes additive non-destructive SQL migration 20261217000010_faculty_role.sql and AAL1 fallback for non-MFA admins", () => {
    const migPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261217000010_faculty_role.sql"
    );
    const fixPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261217000011_fix_nirf_role_aal_fallback.sql"
    );
    expect(fs.existsSync(migPath)).toBe(true);
    expect(fs.existsSync(fixPath)).toBe(true);
    const sql = fs.readFileSync(migPath, "utf8");
    const fixSql = fs.readFileSync(fixPath, "utf8");
    expect(sql).toContain("'faculty'");
    expect(sql).toContain("GRANT ALL ON public.nirf_queries TO service_role");
    expect(sql).toContain("auth.mfa_factors");
    expect(fixSql).toContain("auth.mfa_factors");
    expect(sql.toUpperCase()).not.toContain("TRUNCATE");
  });
});
