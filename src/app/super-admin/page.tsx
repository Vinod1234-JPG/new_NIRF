import { SuperAdminHub } from "@/features/super-admin/super-admin-hub";

export const metadata = {
  title: "Super Admin Institutional Portal | MIT Mysore NIRF",
  description:
    "Institution-wide NIRF analytics, department administration, and exact-template exports.",
};

export default function SuperAdminPage() {
  return <SuperAdminHub />;
}
