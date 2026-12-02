import { DeanHub } from "@/features/dean/dean-hub";

export const metadata = {
  title: "Dean Quality All-Departments Portal | MIT Mysore NIRF",
  description:
    "Unified institution-wide Dean portal connected to all departments with full view, edit, Excel upload, and export access.",
};

export default function DeanPortalPage() {
  return <DeanHub />;
}
