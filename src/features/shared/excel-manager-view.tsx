"use client";

import { usePlatform } from "@/context/platform-context";
import { InstitutionalDashboardHub } from "@/features/shared/institutional-dashboard-hub";

/** Excel & Database Manager (Reporting & Audit menu) for the Super Admin, Developer and Dean. */
export function ExcelManagerView() {
  const { member } = usePlatform();
  const mode = member?.role === "dean" ? "dean" : "super_admin";
  return <InstitutionalDashboardHub mode={mode} view="excel-manager" />;
}
