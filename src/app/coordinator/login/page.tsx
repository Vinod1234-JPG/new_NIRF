import { RoleLoginCard } from "@/components/auth/role-login-card";

export default function CoordinatorLoginPage() {
  return (
    <RoleLoginCard
      role="coordinator"
      roleTitle="NIRF Coordinator Login"
      roleBadge="Coordinator Space"
      roleDescription="Assigned department categories, guided web form entry/editing, staged XLSX import validation, and personal activity history."
      dashboardPath="/coordinator"
      features={[
        "Structured web forms backed by exact original source fields",
        "Collaborate on centralized shared department records",
        "Staged Excel import validation with row/cell error previews",
        "Personal audit trail & supporting evidence metadata",
      ]}
    />
  );
}
