import { RoleLoginCard } from "@/components/auth/role-login-card";

export default function DeanLoginPage() {
  return (
    <RoleLoginCard
      role="dean"
      roleTitle="Dean Portal Login"
      roleBadge="Dean Quality · All Departments"
      roleDescription="One unified Dean portal connected to all institutional departments with full view, record editing, Excel uploading, and export access."
      dashboardPath="/dean"
      features={[
        "Connected to all departments from one single Dean dashboard",
        "Upload Excel workbooks, edit records, and manage department allocations",
        "View, add, edit, and filter all departments & staff accounts",
        "Full institutional analytics, audit visibility, and official template exports",
      ]}
    />
  );
}
