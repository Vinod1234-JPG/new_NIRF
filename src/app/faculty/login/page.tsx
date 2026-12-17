import { RoleLoginCard } from "@/components/auth/role-login-card";

export default function FacultyLoginPage() {
  return (
    <RoleLoginCard
      role="faculty"
      roleTitle="Department Faculty Login"
      roleBadge="Faculty Space"
      roleDescription="Access unlocked department Excel sheets, fill structured records, and upload updated .xlsx templates assigned by your Coordinator or HOD."
      dashboardPath="/faculty"
      features={[
        "Strict department and unlocked-worksheet access control",
        "Download single-sheet templates and re-upload filled .xlsx files",
        "Submit and edit department records through guided validation forms",
        "Track and fix flagged reviewer queries with direct row highlighting",
      ]}
    />
  );
}
