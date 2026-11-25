import { RoleLoginCard } from "@/components/auth/role-login-card";

export default function DeanLoginPage() {
  return (
    <RoleLoginCard
      role="dean"
      roleTitle="Dean Portal Login"
      roleBadge="Dean Quality Monitoring"
      roleDescription="Institution-wide read-only quality monitoring, identical data readings to Super Admin, activity visibility, and report downloads."
      dashboardPath="/dean"
      features={[
        "Identical institutional analytics & metrics as Super Admin",
        "Read-only drill-downs across all 5 NIRF modules & 36 categories",
        "Department comparisons & institution-wide audit logs",
        "Authorized institutional report & workbook downloads (no edits)",
      ]}
    />
  );
}
