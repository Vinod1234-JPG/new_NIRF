import type { Field, RecordData, Role } from "@/features/portal/model";

export type QueryStatus = "open" | "resolved" | "closed";
export type QueryPriority = "normal" | "urgent";

export interface PortalQuery {
  id: string;
  module_code: string;
  category_id: string;
  category_name: string;
  cycle_id: string | null;
  department_id: string | null;
  record_id: string | null;
  field_key: string | null;
  field_label: string | null;
  row_summary: string;
  assigned_coordinator_id: string | null;
  created_by: string;
  created_by_name: string;
  created_by_role: string;
  message: string;
  priority: QueryPriority;
  status: QueryStatus;
  coordinator_reply: string | null;
  resolved_by: string | null;
  resolved_by_name: string | null;
  resolved_at: string | null;
  closed_by: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export function canRaiseQueryRole(role?: Role | string | null): boolean {
  return (
    role === "super_admin" ||
    role === "developer" ||
    role === "dean" ||
    role === "department_admin"
  );
}

export function canCloseOrReopenQueryRole(role?: Role | string | null): boolean {
  return canRaiseQueryRole(role);
}

export function reviewerRoleLabel(role: string): string {
  if (role === "dean") return "Dean";
  if (role === "department_admin") return "Department HOD";
  if (role === "super_admin" || role === "developer") return "Super Admin";
  return role;
}

export function queryStatusMeta(status: QueryStatus): {
  label: string;
  badgeClass: string;
} {
  if (status === "open") {
    return {
      label: "Open · Action Required",
      badgeClass:
        "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning",
    };
  }
  if (status === "resolved") {
    return {
      label: "Fixed · Verify",
      badgeClass:
        "bg-semantic-info-bg border-semantic-info-border text-semantic-info",
    };
  }
  return {
    label: "Closed",
    badgeClass:
      "bg-semantic-success-bg border-semantic-success-border text-semantic-success",
  };
}

export function buildQueryRedirectHref(q: {
  module_code: string;
  category_id: string;
  record_id?: string | null;
  field_key?: string | null;
  id?: string | null;
}): string {
  const qs = new URLSearchParams({
    category: q.category_id,
  });
  if (q.record_id) qs.set("record", q.record_id);
  if (q.field_key) qs.set("field", q.field_key);
  if (q.id) qs.set("query", q.id);
  return `/workbooks/${encodeURIComponent(q.module_code)}?${qs.toString()}`;
}

export function summarizeRecordForQuery(
  record: Pick<RecordData, "values" | "source_row"> | null | undefined,
  fields: Array<Pick<Field, "key" | "label">>
): string {
  if (!record || !record.values) return "";
  const parts: string[] = [];
  for (const f of fields) {
    const raw = record.values[f.key];
    if (raw === undefined || raw === null) continue;
    const txt = String(raw).trim();
    if (!txt) continue;
    parts.push(`${f.label}: ${txt}`);
    if (parts.length >= 3) break;
  }
  if (parts.length === 0 && typeof record.source_row === "number") {
    return `Excel Row ${record.source_row}`;
  }
  return parts.join(" · ").slice(0, 240);
}
