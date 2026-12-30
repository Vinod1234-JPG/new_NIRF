import { ExcelManagerView } from "@/features/shared/excel-manager-view";

export const metadata = {
  title: "Excel & Database Manager | MIT Mysore NIRF",
  description:
    "Super Admin and Dean: every uploaded Excel by department, its sheets and records, with update and remove controls.",
};

export default function ExcelManagerPage() {
  return <ExcelManagerView />;
}
