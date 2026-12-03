import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  Category,
  PortalModule,
  filterModulesAndCategoriesForCoordinator,
  filterModulesAndCategoriesForDepartment,
  isModuleVisibleToDepartment,
  matchesAuthorizedDepartment,
  sortCategoriesOrderWise,
  sortModulesOrderWise,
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
  foundCustom: boolean;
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
    foundCustom: Boolean(latestCustom),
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

/**
 * Persists the active custom_modules snapshot and prunes superseded historical snapshots
 * so nirf_config stays small and bootstrap queries never time out for HODs or Coordinators.
 */
export async function saveCustomModulesSnapshot(
  adminClient: SupabaseClient,
  userId: string,
  modules: PortalModule[],
  categories: Category[]
): Promise<{ error: string | null }> {
  const orderedModules = sortModulesOrderWise(modules);
  const orderedCategories = sortCategoriesOrderWise(categories, orderedModules);
  const { data: inserted, error } = await adminClient
    .from("nirf_config")
    .insert({
      value: {
        kind: "custom_modules",
        modules: orderedModules,
        categories: orderedCategories,
        updatedAt: new Date().toISOString(),
      },
      created_by: userId,
    })
    .select("id")
    .single();

  if (error) {
    return { error: error.message };
  }

  if (inserted?.id) {
    await adminClient
      .from("nirf_config")
      .delete()
      .contains("value", { kind: "custom_modules" })
      .lt("id", inserted.id);
  }

  return { error: null };
}

/** Filters custom modules & worksheets for department-scoped users (HOD / Coordinator). */
export function filterSnapshotForMembership(
  snapshot: { modules: PortalModule[]; categories: Category[] },
  membership: { role: string; department_id: string | null },
  assignedCategoryIds?: string[]
): { modules: PortalModule[]; categories: Category[] } {
  const orderedMods = sortModulesOrderWise(snapshot.modules);
  const orderedCats = sortCategoriesOrderWise(snapshot.categories, orderedMods);
  if (membership.role === "coordinator" && membership.department_id) {
    return filterModulesAndCategoriesForCoordinator(
      orderedMods,
      orderedCats,
      membership.department_id,
      assignedCategoryIds || []
    );
  }
  if (membership.role === "department_admin" && membership.department_id) {
    return filterModulesAndCategoriesForDepartment(
      orderedMods,
      orderedCats,
      membership.department_id
    );
  }
  return { modules: orderedMods, categories: orderedCats };
}

/** Checks whether the membership is allowed to access a category's parent module (and assignment for coordinator). */
export async function isCategoryAllocatedToMembership(
  client: SupabaseClient,
  category: Category,
  membership: { user_id?: string; role: string; department_id: string | null }
): Promise<boolean> {
  if (
    (membership.role !== "department_admin" && membership.role !== "coordinator") ||
    !membership.department_id
  ) {
    return true;
  }
  const snapshot = await loadCustomModulesSnapshot(client);
  const mod = snapshot.modules.find((m) => m.code === category.module);
  if (mod && !isModuleVisibleToDepartment(mod, membership.department_id)) {
    return false;
  }
  if (membership.role === "coordinator") {
    if (category.scope !== "verified-department-and-category-assignment") {
      return false;
    }
    if (membership.user_id) {
      const { data } = await client
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id)
        .eq("category_id", category.id)
        .maybeSingle();
      return Boolean(data);
    }
  }
  return true;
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
      const matched =
        departments.find(
          (d) =>
            d.code.toLowerCase() === normalized ||
            d.name.toLowerCase() === normalized
        ) ||
        departments.find((d) =>
          matchesAuthorizedDepartment(rawDept, d.code, d.name)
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

/** Save/update/soft-delete a validated record using admin privileges for institution-wide roles like Dean. */
export async function savePortalRecordServer(params: {
  adminClient: SupabaseClient;
  userId: string;
  actorRole: string;
  category: Category;
  cycleId: string;
  departmentId: string | null;
  values: Record<string, unknown>;
  id?: string | null;
  revision?: number | null;
  deleted?: boolean;
}): Promise<{ data?: Record<string, unknown>; error?: string }> {
  const {
    adminClient,
    userId,
    actorRole,
    category,
    cycleId,
    departmentId,
    values,
    id,
    revision,
    deleted,
  } = params;

  if (["guidance", "analytics"].includes(category.view)) {
    return { error: "Category is read-only" };
  }
  if (category.scope === "institutional" && departmentId) {
    return { error: "Institutional category cannot be assigned to a department" };
  }
  if (
    category.scope === "verified-department-and-category-assignment" &&
    !departmentId
  ) {
    return { error: "Choose the owning department" };
  }

  let deptCode: string | null = null;
  let deptName: string | null = null;
  if (departmentId) {
    const { data: deptRow } = await adminClient
      .from("nirf_departments")
      .select("code,name")
      .eq("id", departmentId)
      .maybeSingle();
    if (!deptRow) return { error: "Department not found" };
    deptCode = deptRow.code;
    deptName = deptRow.name;
  }

  for (const field of category.fields) {
    if (
      field.department &&
      !/\b(verified|verification|coordinator|remark|remarks|hod|contact|email|phone|reference|ref|document|source)\b/i.test(
        field.label
      ) &&
      deptCode &&
      values[field.key]
    ) {
      const rawDept = String(values[field.key]);
      if (
        rawDept !== deptCode &&
        !matchesAuthorizedDepartment(rawDept, deptCode, deptName)
      ) {
        return { error: "Department value does not match authorized scope" };
      }
    }
  }

  let oldRow: Record<string, unknown> | null = null;
  let savedRow: Record<string, unknown> | null = null;

  if (!id) {
    if (deleted) return { error: "Cannot delete a missing record" };
    const { data, error } = await adminClient
      .from("nirf_records")
      .insert({
        category_id: category.id,
        cycle_id: cycleId,
        department_id: departmentId,
        values,
        created_by: userId,
        updated_by: userId,
      })
      .select("*")
      .single();
    if (error || !data) {
      return { error: error?.message || "Failed to insert record" };
    }
    savedRow = data;
  } else {
    const { data: existing, error: fetchErr } = await adminClient
      .from("nirf_records")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (
      fetchErr ||
      !existing ||
      existing.category_id !== category.id ||
      existing.cycle_id !== cycleId ||
      (existing.department_id || null) !== (departmentId || null)
    ) {
      return { error: "Record unavailable" };
    }
    if (existing.revision !== revision) {
      return { error: "Revision conflict. Reload the current record." };
    }
    oldRow = existing;

    const { data, error } = await adminClient
      .from("nirf_records")
      .update({
        values,
        revision: Number(existing.revision || 0) + 1,
        updated_by: userId,
        updated_at: new Date().toISOString(),
        deleted_at: deleted ? new Date().toISOString() : null,
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !data) {
      return { error: error?.message || "Failed to update record" };
    }
    savedRow = data;
  }

  if (!savedRow) {
    return { error: "Failed to save record" };
  }

  const auditAction = deleted
    ? "record.deleted"
    : !id
    ? "record.created"
    : oldRow?.deleted_at
    ? "record.restored"
    : "record.updated";

  await adminClient.from("nirf_audit").insert({
    actor_id: userId,
    actor_role: actorRole,
    department_id: departmentId,
    category_id: category.id,
    record_id: String(savedRow.id || ""),
    action: auditAction,
    before_values: oldRow ? oldRow.values : null,
    after_values: savedRow.values,
    revision: Number(savedRow.revision || 1),
  });

  return { data: savedRow };
}

/**
 * Lazily hydrates missing formulaSpecs and percent/computed metadata from Supabase Storage
 * for existing modules uploaded before formula extraction was introduced.
 */
export async function hydrateMissingFormulaSpecs(
  adminClient: SupabaseClient | null,
  userId: string,
  snapshot: { modules: PortalModule[]; categories: Category[] },
  targetModuleCodes?: string[]
): Promise<{ modules: PortalModule[]; categories: Category[] }> {
  if (!adminClient || snapshot.modules.length === 0) return snapshot;

  const targetSet =
    targetModuleCodes && targetModuleCodes.length > 0
      ? new Set(targetModuleCodes.map((c) => c.toUpperCase()))
      : null;

  const modsNeedingHydration = snapshot.modules
    .filter((m) => {
      if (targetSet && !targetSet.has(m.code.toUpperCase())) return false;
      if (!m.storageBucket || !m.storagePath) return false;
      const modCats = snapshot.categories.filter((c) => c.module === m.code);
      return modCats.some((c) => c.formulaSpecs === undefined);
    })
    .slice(0, 4);

  if (modsNeedingHydration.length === 0) return snapshot;

  const { ExcelEngine } = await import("@/lib/excel/excel-engine");
  let changed = false;
  const updatedCatsById = new Map<string, Category>();

  for (const mod of modsNeedingHydration) {
    try {
      const { data: blob } = await adminClient.storage
        .from(mod.storageBucket!)
        .download(mod.storagePath!);
      if (!blob) continue;
      const buf = Buffer.from(await blob.arrayBuffer());
      const parsed = await ExcelEngine.parseUploadedExcelModule(buf, {
        moduleCode: mod.code,
        moduleName: mod.name,
        description: mod.description,
        weight: mod.weight,
        scope:
          mod.departmentIds && mod.departmentIds.length === 0
            ? "institutional"
            : "verified-department-and-category-assignment",
        filename: mod.filename,
      });

      const parsedByName = new Map(
        parsed.categories.map((pc) => [pc.name.trim().toLowerCase(), pc])
      );
      for (const existingCat of snapshot.categories.filter((c) => c.module === mod.code)) {
        const match =
          parsedByName.get(existingCat.name.trim().toLowerCase()) ||
          parsed.categories.find((pc) => pc.id === existingCat.id);
        const mergedFields = existingCat.fields.map((ef) => {
          const pf = match?.fields.find((f) => f.key === ef.key);
          if (!pf) return ef;
          return {
            ...ef,
            computed: ef.computed || pf.computed,
            isPercent: ef.isPercent || pf.isPercent,
          };
        });
        updatedCatsById.set(existingCat.id, {
          ...existingCat,
          formulaCount: match ? match.formulaCount : existingCat.formulaCount,
          formulaSpecs: match?.formulaSpecs || [],
          headerRow: match?.headerRow ?? existingCat.headerRow,
          sheetOrder: match?.sheetOrder ?? existingCat.sheetOrder,
          fields: mergedFields,
        });
        changed = true;
      }
    } catch {
      // Mark checked cleanly even if a historical blob could not be hydrated
    }
  }

  if (!changed) return snapshot;

  const nextCategories = snapshot.categories.map(
    (c) => updatedCatsById.get(c.id) || c
  );
  await saveCustomModulesSnapshot(adminClient, userId, snapshot.modules, nextCategories).catch(
    () => undefined
  );
  return { modules: snapshot.modules, categories: nextCategories };
}

/**
 * Fetches all matching rows across PostgREST 1,000-row page limits using deterministic range paging.
 */
export async function fetchAllRecordsPaginated<T = Record<string, unknown>>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
  maxTotal = 20000
): Promise<{ data: T[]; error: string | null }> {
  const pageSize = 1000;
  const all: T[] = [];
  for (let offset = 0; offset < maxTotal; offset += pageSize) {
    const to = Math.min(maxTotal - 1, offset + pageSize - 1);
    const res = await buildQuery(offset, to);
    if (res.error) {
      return { data: all, error: res.error.message || "Failed to load records" };
    }
    const batch = res.data || [];
    all.push(...batch);
    if (batch.length < pageSize) break;
  }
  return { data: all, error: null };
}

/**
 * Bulk-inserts validated rows in exact Excel sheet order with monotonically increasing created_at
 * timestamps so tables without a Sl. No. column always preserve original workbook sequence.
 */
export async function bulkInsertPortalRecordsOrdered(params: {
  adminClient: SupabaseClient;
  userId: string;
  actorRole: string;
  category: Category;
  cycleId: string;
  items: Array<{ departmentId: string | null; values: Record<string, unknown> }>;
}): Promise<{ inserted: number; error: string | null }> {
  const { adminClient, userId, actorRole, category, cycleId, items } = params;
  if (items.length === 0) return { inserted: 0, error: null };

  const baseMs = Date.now();
  const chunkSize = 100;
  let inserted = 0;

  for (let offset = 0; offset < items.length; offset += chunkSize) {
    const slice = items.slice(offset, offset + chunkSize);
    const rows = slice.map((item, idx) => {
      const ts = new Date(baseMs + (offset + idx) * 5).toISOString();
      return {
        category_id: category.id,
        cycle_id: cycleId,
        department_id: category.scope === "institutional" ? null : item.departmentId,
        values: item.values,
        created_by: userId,
        updated_by: userId,
        created_at: ts,
        updated_at: ts,
      };
    });

    const { error } = await adminClient.from("nirf_records").insert(rows);
    if (error) {
      return { inserted, error: error.message };
    }
    inserted += slice.length;
  }

  await adminClient
    .from("nirf_audit")
    .insert({
      actor_id: userId,
      actor_role: actorRole,
      department_id: items[0]?.departmentId || null,
      category_id: category.id,
      action: "workbook.imported",
    })
    .then(
      () => undefined,
      () => undefined
    );

  return { inserted, error: null };
}
