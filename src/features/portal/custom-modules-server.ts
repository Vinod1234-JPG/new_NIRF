import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  Category,
  PortalModule,
  filterModulesAndCategoriesForDepartment,
  isModuleVisibleToDepartment,
} from "./model";

export interface CustomModulesSnapshot {
  kind: "custom_modules";
  modules: PortalModule[];
  categories: Category[];
  updatedAt: string;
}

export function getAdminSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (
    !url ||
    !serviceKey ||
    url.includes("mock-local.supabase.co") ||
    url.includes("your-project.supabase.co") ||
    serviceKey.includes("your-service-role")
  ) {
    return null;
  }
  return createSupabaseAdmin(url, serviceKey);
}

export function extractCustomModulesFromConfigRows(
  rows: Array<{ id?: number; value: Record<string, unknown>; created_at?: string }>
): {
  modules: PortalModule[];
  categories: Category[];
  brandingRows: Array<{ id: number; value: Record<string, unknown>; created_at: string }>;
} {
  const brandingRows: Array<{
    id: number;
    value: Record<string, unknown>;
    created_at: string;
  }> = [];
  let latestCustom: CustomModulesSnapshot | null = null;

  for (const row of rows) {
    const val = row?.value;
    if (val && typeof val === "object" && val.kind === "custom_modules") {
      if (!latestCustom) {
        latestCustom = {
          kind: "custom_modules",
          modules: Array.isArray(val.modules) ? (val.modules as PortalModule[]) : [],
          categories: Array.isArray(val.categories) ? (val.categories as Category[]) : [],
          updatedAt: String(val.updatedAt || row.created_at || ""),
        };
      }
    } else if (typeof row.id === "number") {
      brandingRows.push({
        id: row.id,
        value: val || {},
        created_at: String(row.created_at || ""),
      });
    }
  }

  return {
    modules: latestCustom?.modules || [],
    categories: latestCustom?.categories || [],
    brandingRows,
  };
}

export async function loadCustomModulesSnapshot(
  client: SupabaseClient
): Promise<{ modules: PortalModule[]; categories: Category[] }> {
  const { data } = await client
    .from("nirf_config")
    .select("id,value,created_at")
    .contains("value", { kind: "custom_modules" })
    .order("id", { ascending: false })
    .limit(1);

  if (data && data.length > 0) {
    const val = data[0].value as Record<string, unknown>;
    return {
      modules: Array.isArray(val?.modules) ? (val.modules as PortalModule[]) : [],
      categories: Array.isArray(val?.categories) ? (val.categories as Category[]) : [],
    };
  }

  return { modules: [], categories: [] };
}

/** Filters custom modules & worksheets for department-scoped users (HOD / Coordinator). */
export function filterSnapshotForMembership(
  snapshot: { modules: PortalModule[]; categories: Category[] },
  membership: { role: string; department_id: string | null }
): { modules: PortalModule[]; categories: Category[] } {
  if (
    (membership.role === "department_admin" || membership.role === "coordinator") &&
    membership.department_id
  ) {
    return filterModulesAndCategoriesForDepartment(
      snapshot.modules,
      snapshot.categories,
      membership.department_id
    );
  }
  return snapshot;
}

/** Checks whether the membership is allowed to access a category's parent module. */
export async function isCategoryAllocatedToMembership(
  client: SupabaseClient,
  category: Category,
  membership: { role: string; department_id: string | null }
): Promise<boolean> {
  if (
    (membership.role !== "department_admin" && membership.role !== "coordinator") ||
    !membership.department_id
  ) {
    return true;
  }
  const snapshot = await loadCustomModulesSnapshot(client);
  const mod = snapshot.modules.find((m) => m.code === category.module);
  if (!mod) return true;
  return isModuleVisibleToDepartment(mod, membership.department_id);
}

export async function resolveCategoryMetadata(
  client: SupabaseClient,
  categoryId: string
): Promise<Category | undefined> {
  if (!categoryId) return undefined;
  const { categories: customCats } = await loadCustomModulesSnapshot(client);
  const customMatch = customCats.find((c) => c.id === categoryId);
  if (customMatch) return customMatch;

  // Fallback directly to nirf_categories row in database
  const { data } = await client
    .from("nirf_categories")
    .select("id,module,name,view_kind,scope,fields,capacity")
    .eq("id", categoryId)
    .maybeSingle();

  if (!data) return undefined;
  return {
    id: data.id,
    module: data.module,
    name: data.name,
    description: `${data.module} · ${data.name}`,
    view: data.view_kind,
    scope: data.scope,
    dimension: "",
    formulaCount: 0,
    fields: Array.isArray(data.fields) ? data.fields : [],
    capacity: Number(data.capacity || 500),
    isCustom: true,
  };
}

export interface SimpleDepartmentRef {
  id: string;
  code: string;
  name: string;
}

/** Resolve target department IDs for a workbook row when importing into "__ALL__" departments. */
export function resolveDepartmentTargetsForRow(
  rowValues: Record<string, unknown>,
  departmentFieldKey: string | undefined,
  departments: SimpleDepartmentRef[]
): Array<{ departmentId: string; values: Record<string, unknown> }> {
  if (departments.length === 0) return [];

  if (departmentFieldKey) {
    const rawDept = String(rowValues[departmentFieldKey] ?? "").trim();
    if (rawDept) {
      const normalized = rawDept.toLowerCase();
      const matched = departments.find(
        (d) =>
          d.code.toLowerCase() === normalized ||
          d.name.toLowerCase() === normalized
      );
      if (matched) {
        return [
          {
            departmentId: matched.id,
            values: { ...rowValues, [departmentFieldKey]: matched.code },
          },
        ];
      }
      return [];
    }
  }

  return departments.map((d) => ({
    departmentId: d.id,
    values: departmentFieldKey ? { ...rowValues, [departmentFieldKey]: d.code } : rowValues,
  }));
}
