import { RoleLoginCard } from "@/components/auth/role-login-card";

export default function DeveloperLoginPage() {
  return (
    <RoleLoginCard
      role="developer"
      roleTitle="Developer Console Login"
      roleBadge="Developer Portal"
      roleDescription="Access system configuration, 36-category schema definitions, 2,282 formula registry, and theme presets."
      dashboardPath="/developer"
      features={[
        "36-category schema, field & table configurator",
        "2,282 formula registry & circular defect inspector",
        "Theme presets, branding & configuration diff/rollback",
        "Developer-scoped audit history (zero default institutional data access)",
      ]}
    />
  );
}
