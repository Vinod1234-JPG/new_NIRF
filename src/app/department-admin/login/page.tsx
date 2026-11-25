import { RoleLoginCard } from "@/components/auth/role-login-card";

export default function DepartmentAdminLoginPage() {
  return (
    <RoleLoginCard
      role="department_admin"
      roleTitle="Department Admin / HOD Login"
      roleBadge="HOD Portal"
      roleDescription="Department-scoped analytics, multi-coordinator invitations, category assignments, XLSX imports, and record management."
      dashboardPath="/department-admin"
      features={[
        "Strict own-department analytical dashboard & coverage",
        "Invite unlimited department NIRF coordinators",
        "Assign departmental categories to coordinators",
        "Direct form-based record entry, editing & department audit logs",
      ]}
    />
  );
}
