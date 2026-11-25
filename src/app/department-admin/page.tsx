import { DepartmentAdminHub } from "@/features/department-admin/dept-admin-hub";

export const metadata = {
  title: "Department Administration (HOD) Portal | MIT Mysore NIRF",
  description:
    "Department-scoped NIRF dashboard, coordinator provisioning, category assignments, and record management.",
};

export default function DepartmentAdminPage() {
  return <DepartmentAdminHub />;
}
