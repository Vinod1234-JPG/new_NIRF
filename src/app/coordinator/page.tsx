import { CoordinatorWorkspace } from "@/features/coordinator/coordinator-workspace";

export const metadata = {
  title: "Coordinator Data Collection Space | MIT Mysore NIRF",
  description:
    "Assigned department categories, guided web forms, staged XLSX import, and personal activity history.",
};

export default function CoordinatorPage() {
  return <CoordinatorWorkspace />;
}
