import { RoleLoginCard } from "@/components/auth/role-login-card";

export default function SuperAdminLoginPage() {
  return (
    <RoleLoginCard
      role="super_admin"
      roleTitle="Super Admin Portal Login"
      roleBadge="Super Admin"
      roleDescription="Institution-wide administrative governance, department management, HOD/Dean/Coordinator invitations, and official template exports."
      dashboardPath="/super-admin"
      features={[
        "Shared institutional analytics & category drill-downs",
        "Department creation, cycles & user invitation management",
        "Direct record import, entry & editing with automatic audit",
        "Exact-template official Excel export generation",
      ]}
    />
  );
}
