import { facultySheetIds, fillSheetsForBrowser, isCalculationSheet } from "@/features/portal/calculation-sheets";
import { correctTemplateColumns } from "@/formula-engine/template-corrections";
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
  countDatesInText,
} from "./model";
import {
  type ApprovalStage,
  type PipelineSettings,
  DEFAULT_PIPELINE_SETTINGS,
  isReturnedStage,
  normalizePipelineSettings,
  resolveResubmitStage,
} from "./pipeline";

export interface CustomModulesSnapshot {
  kind: "custom_modules";
  modules: PortalModule[];
  categories: Category[];
  updatedAt: string;
}

let cachedCustomModulesSnapshot: {
  configId: number;
  checkedAt: number;
  snapshot: { modules: PortalModule[]; categories: Category[] };
} | null = null;

let inFlightCustomModulesSnapshot: Promise<{
  modules: PortalModule[];
  categories: Category[];
  configId?: number | null;
}> | null = null;

let cachedBrandingConfigRows: {
  fetchedAt: number;
  limit: number;
  rows: Array<{ id: number; value: Record<string, unknown>; created_at: string }>;
} | null = null;

let cachedPipelineSettings: {
  fetchedAt: number;
  settings: PipelineSettings;
} | null = null;

let cachedAdminClient: { key: string; client: SupabaseClient } | null = null;

/** Trims non-row-level formulaSpecs (up to 100/sheet) from bootstrap payloads while retaining server evaluation data. */
export function stripServerOnlyFormulaSpecs(
  categories: Category[],
  /** Every worksheet, to name the data sheets behind a calculation sheet that this person cannot open. */
  allCategories: Category[] = categories
): Category[] {
  return categories.map((c) => {
    if (!c.formulaSpecs || c.formulaSpecs.length === 0) return c;
    const rowFieldSpecs = c.formulaSpecs.filter((sp) => Boolean(sp.fieldKey));
    if (rowFieldSpecs.length === c.formulaSpecs.length) return c;
    const fillSheets = fillSheetsForBrowser(c, allCategories);
    return {
      ...c,
      formulaSpecs: rowFieldSpecs,
      ...(fillSheets ? { fillSheets } : {}),
    };
  });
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
  const cacheKey = `${url}::${serviceKey.slice(-12)}`;
  if (cachedAdminClient && cachedAdminClient.key === cacheKey) {
    return cachedAdminClient.client;
  }
  const client = createSupabaseAdmin(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  cachedAdminClient = { key: cacheKey, client };
  return client;
}

function sanitizeSnapshotCategories(rawCats: Category[]): Category[] {
  return correctTemplateColumns(rawCats).map((cat) => {
    if (!Array.isArray(cat.fields)) return cat;
    const hasNonOwningDiscipline = cat.fields.some(
      (f) => f.department && /\bdiscipline\b/i.test(f.label)
    );
    if (!hasNonOwningDiscipline) return cat;
    return {
      ...cat,
      fields: cat.fields.map((f) =>
        f.department && /\bdiscipline\b/i.test(f.label) ? { ...f, department: false } : f
      ),
    };
  });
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
          categories: sanitizeSnapshotCategories(
            Array.isArray(val.categories) ? (val.categories as Category[]) : []
          ),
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
  client: SupabaseClient,
  options?: {
    maxAgeMs?: number;
    /** Throw when the list cannot be read. Use before any write that saves or removes modules. */
    strict?: boolean;
  }
): Promise<{ modules: PortalModule[]; categories: Category[]; configId?: number | null }> {
  const maxAgeMs = options?.maxAgeMs ?? 15_000;
  const now = Date.now();

  if (cachedCustomModulesSnapshot && maxAgeMs > 0 && now - cachedCustomModulesSnapshot.checkedAt < maxAgeMs) {
    return {
      ...cachedCustomModulesSnapshot.snapshot,
      configId: cachedCustomModulesSnapshot.configId,
    };
  }

  if (maxAgeMs > 0 && inFlightCustomModulesSnapshot) {
    return inFlightCustomModulesSnapshot;
  }

  const fetchPromise = (async () => {
    if (cachedCustomModulesSnapshot) {
      const { data: idRows, error: idErr } = await client
        .from("nirf_config")
        .select("id")
        .contains("value", { kind: "custom_modules" })
        .order("id", { ascending: false })
        .limit(1);

      if (!idErr) {
        if (!idRows || idRows.length === 0) {
          cachedCustomModulesSnapshot = null;
          return { modules: [], categories: [], configId: null };
        }
        if (idRows[0].id === cachedCustomModulesSnapshot.configId) {
          cachedCustomModulesSnapshot.checkedAt = Date.now();
          return {
            ...cachedCustomModulesSnapshot.snapshot,
            configId: cachedCustomModulesSnapshot.configId,
          };
        }
      }
    }

    const { data, error } = await client
      .from("nirf_config")
      .select("id,value,created_at")
      .contains("value", { kind: "custom_modules" })
      .order("id", { ascending: false })
      .limit(1);

    // A failed read must not look like "there are no modules".
    if (error && options?.strict) {
      throw new Error("The list of Excel modules could not be loaded. Nothing was changed. Try again.");
    }

    if (data && data.length > 0) {
      const val = data[0].value as Record<string, unknown>;
      const snapshot = {
        modules: Array.isArray(val?.modules) ? (val.modules as PortalModule[]) : [],
        categories: sanitizeSnapshotCategories(
          Array.isArray(val?.categories) ? (val.categories as Category[]) : []
        ),
      };
      cachedCustomModulesSnapshot = {
        configId: Number(data[0].id),
        checkedAt: Date.now(),
        snapshot,
      };
      return { ...snapshot, configId: Number(data[0].id) };
    }

    cachedCustomModulesSnapshot = null;
    return { modules: [], categories: [], configId: null };
  })();

  if (maxAgeMs > 0) {
    inFlightCustomModulesSnapshot = fetchPromise;
    try {
      return await fetchPromise;
    } finally {
      if (inFlightCustomModulesSnapshot === fetchPromise) {
        inFlightCustomModulesSnapshot = null;
      }
    }
  }

  return fetchPromise;
}

/** Loads latest portal branding config rows without downloading large custom_modules JSONB blobs. */
export async function loadBrandingConfigRows(
  client: SupabaseClient,
  limit = 10
): Promise<Array<{ id: number; value: Record<string, unknown>; created_at: string }>> {
  const now = Date.now();
  if (
    cachedBrandingConfigRows &&
    cachedBrandingConfigRows.limit >= limit &&
    now - cachedBrandingConfigRows.fetchedAt < 30_000
  ) {
    return cachedBrandingConfigRows.rows.slice(0, limit);
  }

  const { data, error } = await client
    .from("nirf_config")
    .select("id,value,created_at")
    .or("value->>kind.is.null,and(value->>kind.neq.custom_modules,value->>kind.neq.pipeline_settings)")
    .order("id", { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  const rows = data
    .filter((row) => {
      const v = row?.value as Record<string, unknown> | undefined;
      return !v || (v.kind !== "custom_modules" && v.kind !== "pipeline_settings");
    })
    .map((row) => ({
      id: Number(row.id),
      value: (row.value as Record<string, unknown>) || {},
      created_at: String(row.created_at || ""),
    }));

  cachedBrandingConfigRows = { fetchedAt: Date.now(), limit, rows };
  return rows;
}

export async function loadPipelineSettings(
  client: SupabaseClient,
  opts?: { forceFresh?: boolean }
): Promise<PipelineSettings> {
  const now = Date.now();
  if (!opts?.forceFresh && cachedPipelineSettings && now - cachedPipelineSettings.fetchedAt < 5_000) {
    return cachedPipelineSettings.settings;
  }
  const reader = getAdminSupabaseClient() || client;
  const { data, error } = await reader
    .from("nirf_config")
    .select("value")
    .contains("value", { kind: "pipeline_settings" })
    .order("id", { ascending: false })
    .limit(1);

  if (error || !data || data.length === 0) {
    const fallback = { ...DEFAULT_PIPELINE_SETTINGS };
    if (!error) {
      cachedPipelineSettings = { fetchedAt: now, settings: fallback };
    }
    return fallback;
  }

  const normalized = normalizePipelineSettings(data[0].value);
  cachedPipelineSettings = { fetchedAt: now, settings: normalized };
  return normalized;
}

export async function savePipelineSettings(
  adminClient: SupabaseClient,
  userId: string,
  settings: PipelineSettings
): Promise<{ settings: PipelineSettings; error: string | null }> {
  const nowIso = new Date().toISOString();
  const payload = {
    kind: "pipeline_settings",
    coordinatorApproval: Boolean(settings.coordinatorApproval),
    hodApproval: Boolean(settings.hodApproval),
    deanApproval: Boolean(settings.deanApproval),
    superAdminApproval: Boolean(settings.superAdminApproval),
    updatedAt: nowIso,
    updatedBy: userId,
  };
  const { data: inserted, error } = await adminClient
    .from("nirf_config")
    .insert({ value: payload, created_by: userId })
    .select("id")
    .single();

  if (error) {
    return { settings: normalizePipelineSettings(payload), error: error.message };
  }

  if (inserted?.id) {
    await adminClient
      .from("nirf_config")
      .delete()
      .contains("value", { kind: "pipeline_settings" })
      .lt("id", inserted.id);
  }

  const normalized = normalizePipelineSettings(payload);
  cachedPipelineSettings = { fetchedAt: Date.now(), settings: normalized };
  return { settings: normalized, error: null };
}

export function invalidateCustomModulesSnapshotCache(): void {
  cachedCustomModulesSnapshot = null;
  inFlightCustomModulesSnapshot = null;
  cachedBrandingConfigRows = null;
  cachedPipelineSettings = null;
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
    cachedCustomModulesSnapshot = {
      configId: Number(inserted.id),
      checkedAt: Date.now(),
      snapshot: { modules: orderedModules, categories: sanitizeSnapshotCategories(orderedCategories) },
    };
    await adminClient
      .from("nirf_config")
      .delete()
      .contains("value", { kind: "custom_modules" })
      .lt("id", inserted.id);
  }

  return { error: null };
}

/** Filters custom modules & worksheets for department-scoped users (HOD / Coordinator / Faculty). */
export function filterSnapshotForMembership(
  snapshot: { modules: PortalModule[]; categories: Category[] },
  membership: { role: string; department_id: string | null },
  assignedCategoryIds?: string[]
): { modules: PortalModule[]; categories: Category[] } {
  const orderedMods = sortModulesOrderWise(snapshot.modules);
  const orderedCats = sortCategoriesOrderWise(snapshot.categories, orderedMods);
  if ((membership.role === "coordinator" || membership.role === "faculty") && membership.department_id) {
    return filterModulesAndCategoriesForCoordinator(
      orderedMods,
      orderedCats,
      membership.department_id,
      membership.role === "faculty"
        ? facultySheetIds(orderedCats, assignedCategoryIds || [])
        : assignedCategoryIds || []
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

/** Checks whether the membership is allowed to access a category's parent module (and assignment for coordinator/faculty). */
export async function isCategoryAllocatedToMembership(
  client: SupabaseClient,
  category: Category,
  membership: { user_id?: string; role: string; department_id: string | null }
): Promise<boolean> {
  if (
    membership.role === "department_admin" ||
    membership.role === "coordinator" ||
    membership.role === "faculty"
  ) {
    if (!membership.department_id) {
      return false;
    }
    const snapshot = await loadCustomModulesSnapshot(client);
    const mod = snapshot.modules.find((m) => m.code === category.module);
    if (mod && !isModuleVisibleToDepartment(mod, membership.department_id)) {
      return false;
    }
    if (membership.role === "coordinator" || membership.role === "faculty") {
      if (category.scope !== "verified-department-and-category-assignment") {
        return false;
      }
      if (!membership.user_id) {
        return false;
      }
      if (membership.role === "faculty" && isCalculationSheet(category)) {
        return false;
      }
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
    .select("*")
    .eq("id", categoryId)
    .maybeSingle();

  // Worksheets of a removed (archived) module are closed.
  if (!data || data.archived_at) return undefined;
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

/** Resolve target department IDs for a workbook row when importing into "__ALL__" or scoped departments. */
export function resolveDepartmentTargetsForRow(
  rowValues: Record<string, unknown>,
  departmentFieldKey: string | undefined,
  departments: SimpleDepartmentRef[],
  preserveRawDeptText = false
): Array<{ departmentId: string | null; values: Record<string, unknown> }> {
  if (departments.length === 0) return [];

  const findMatchedDept = (candidate: string): SimpleDepartmentRef | undefined => {
    const normalized = candidate.toLowerCase();
    return (
      departments.find(
        (d) =>
          d.code.toLowerCase() === normalized ||
          d.name.toLowerCase() === normalized
      ) ||
      departments.find((d) =>
        matchesAuthorizedDepartment(candidate, d.code, d.name)
      )
    );
  };

  if (departmentFieldKey) {
    const rawDept = String(rowValues[departmentFieldKey] ?? "").trim();
    if (rawDept) {
      let matched = findMatchedDept(rawDept);
      // Secondary fallback: sheets like SS PhD Data put "MRF" in "Department / Research Centre"
      // and put "CSE" / department name in a Programme column.
      if (!matched) {
        for (const [k, v] of Object.entries(rowValues)) {
          if (k === departmentFieldKey || typeof v !== "string") continue;
          const alt = v.trim();
          if (!alt || alt.length > 80) continue;
          matched = findMatchedDept(alt);
          if (matched) break;
        }
      }
      if (matched) {
        return [
          {
            departmentId: matched.id,
            values: preserveRawDeptText
              ? rowValues
              : { ...rowValues, [departmentFieldKey]: matched.code },
          },
        ];
      }
      if (preserveRawDeptText) {
        if (departments.length === 1) {
          return [{ departmentId: departments[0].id, values: rowValues }];
        }
        return [{ departmentId: null, values: rowValues }];
      }
      return [];
    }
  }

  return departments.map((d) => ({
    departmentId: d.id,
    values:
      !preserveRawDeptText && departmentFieldKey
        ? { ...rowValues, [departmentFieldKey]: d.code }
        : rowValues,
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
  /** Removing or restoring a row: what is stored stays exactly as it is, also a wrongly typed value. */
  keepValues?: boolean;
  approvalStage?: ApprovalStage;
  /** When set, fixing a returned record restarts the full chain for its original submitter. */
  pipelineSettings?: PipelineSettings;
  /** Excel row the values belong to, for a box with a fixed place on a summary sheet. */
  sourceRow?: number;
}): Promise<{ data?: Record<string, unknown>; error?: string }> {
  const {
    adminClient,
    userId,
    actorRole,
    category,
    cycleId,
    departmentId,
    values: submittedValues,
    id,
    revision,
    deleted,
    keepValues,
    approvalStage = "approved",
    pipelineSettings,
    sourceRow,
  } = params;
  const place = sourceRow ? { source_row: sourceRow } : {};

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

  let values = submittedValues;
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

  if (!category.isCustom) {
    for (const field of category.fields) {
      if (
        field.department &&
        !/\b(verified|verification|coordinator|remark|remarks|hod|contact|email|phone|reference|ref|document|source|discipline)\b/i.test(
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
  }

  let oldRow: Record<string, unknown> | null = null;
  let savedRow: Record<string, unknown> | null = null;

  if (!id) {
    if (deleted) return { error: "Cannot delete a missing record" };

    // Double-submit idempotency guard: if the same user submitted an identical row in the last 15s, return it instead of duplicating
    const targetSig = canonicalRecordSignature(values);
    const windowIso = new Date(Date.now() - 15000).toISOString();
    let recentQuery = adminClient
      .from("nirf_records")
      .select("*")
      .eq("category_id", category.id)
      .eq("cycle_id", cycleId)
      .eq("created_by", userId)
      .is("deleted_at", null)
      .gte("created_at", windowIso)
      .order("created_at", { ascending: false })
      .limit(20);
    recentQuery =
      departmentId === null
        ? recentQuery.is("department_id", null)
        : recentQuery.eq("department_id", departmentId);
    const { data: recentRows } = await recentQuery;
    const duplicateHit = (recentRows || []).find(
      (r) => canonicalRecordSignature((r.values as Record<string, unknown>) || {}) === targetSig
    );
    if (duplicateHit) {
      return { data: duplicateHit as Record<string, unknown> };
    }

    const nowIso = new Date().toISOString();
    let { data, error } = await adminClient
      .from("nirf_records")
      .insert({
        category_id: category.id,
        cycle_id: cycleId,
        department_id: departmentId,
        values,
        ...place,
        created_by: userId,
        updated_by: userId,
        approval_stage: approvalStage,
        submitted_by: userId,
        submitted_role: actorRole,
        rejection_reason: null,
        approval_updated_at: nowIso,
        approval_updated_by: userId,
      })
      .select("*")
      .single();
    if (error && /approval_stage|submitted_by/i.test(error.message || "")) {
      const legacy = await adminClient
        .from("nirf_records")
        .insert({
          category_id: category.id,
          cycle_id: cycleId,
          department_id: departmentId,
          values,
          ...place,
          created_by: userId,
          updated_by: userId,
        })
        .select("*")
        .single();
      data = legacy.data;
      error = legacy.error;
    }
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
    if (keepValues) values = existing.values;

    const nowIso = new Date().toISOString();
    const nextPatch: Record<string, unknown> = {
      values,
      ...place,
      revision: Number(existing.revision || 0) + 1,
      updated_by: userId,
      updated_at: nowIso,
      deleted_at: deleted ? nowIso : null,
    };
    if (!deleted && pipelineSettings && isReturnedStage(existing.approval_stage)) {
      // Fixing a returned record: restart the full chain, keep the original submitter.
      nextPatch.approval_stage = resolveResubmitStage(existing.submitted_role, pipelineSettings);
      nextPatch.rejection_reason = null;
      nextPatch.approval_updated_at = nowIso;
      nextPatch.approval_updated_by = userId;
    } else if (!deleted) {
      nextPatch.approval_stage = approvalStage;
      nextPatch.submitted_by = userId;
      nextPatch.submitted_role = actorRole;
      nextPatch.rejection_reason = null;
      nextPatch.approval_updated_at = nowIso;
      nextPatch.approval_updated_by = userId;
    }
    let { data, error } = await adminClient
      .from("nirf_records")
      .update(nextPatch)
      .eq("id", id)
      // Compare-and-swap: only update if nobody saved since this revision was read.
      .eq("revision", existing.revision)
      .select("*")
      .maybeSingle();
    if (error && /approval_stage|submitted_by/i.test(error.message || "")) {
      const legacy = await adminClient
        .from("nirf_records")
        .update({
          values,
          ...place,
          revision: Number(existing.revision || 0) + 1,
          updated_by: userId,
          updated_at: nowIso,
          deleted_at: deleted ? nowIso : null,
        })
        .eq("id", id)
        .eq("revision", existing.revision)
        .select("*")
        .maybeSingle();
      data = legacy.data;
      error = legacy.error;
    }
    if (error) {
      return { error: error.message || "Failed to update record" };
    }
    if (!data) {
      return { error: "Revision conflict. Reload the current record." };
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
  return { modules: snapshot.modules, categories: sanitizeSnapshotCategories(nextCategories) };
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

/** Canonical deterministic fingerprint for a row's non-empty field values (prevents duplicate imports). */
export function canonicalRecordSignature(values: Record<string, unknown>): string {
  const entries = Object.keys(values || {})
    .sort()
    .map((k) => {
      const v = values[k];
      if (v === null || v === undefined || v === "") return null;
      const text = typeof v === "number" ? String(v) : String(v).trim();
      return text === "" ? null : [k, text];
    })
    .filter((entry): entry is [string, string] => entry !== null);
  return JSON.stringify(entries);
}

/**
 * Pure multiset planner for idempotent bulk imports:
 * - Skips incoming rows that already match existing DB rows (preventing 1,1,2,2 duplicates on re-import).
 * - If DB already has MORE copies of an incoming signature than the Excel sheet itself, flags the extra
 *   duplicate DB IDs for archival cleanup.
 */
export function planDeduplicatedBulkInsert<
  TIncoming extends { departmentId: string | null; values: Record<string, unknown> },
  TExisting extends { id: string; department_id: string | null; values: Record<string, unknown> }
>(existingRows: TExisting[], incomingItems: TIncoming[]): {
  itemsToInsert: TIncoming[];
  skippedDuplicates: number;
  excessDuplicateIds: string[];
  /** Old single-date copies of incoming multi-date rows; archive them when inserting. */
  supersededIds: string[];
} {
  const existingByKey = new Map<string, TExisting[]>();
  for (const row of existingRows) {
    const sig = canonicalRecordSignature(row.values || {});
    if (!sig || sig === "[]") continue;
    const key = `${row.department_id || "INST"}::${sig}`;
    const list = existingByKey.get(key) || [];
    list.push(row);
    existingByKey.set(key, list);
  }

  const incomingCounts = new Map<string, number>();
  for (const item of incomingItems) {
    const sig = canonicalRecordSignature(item.values || {});
    const key = `${item.departmentId || "INST"}::${sig}`;
    incomingCounts.set(key, (incomingCounts.get(key) || 0) + 1);
  }

  const excessDuplicateIds: string[] = [];
  for (const [key, inCount] of incomingCounts.entries()) {
    const existingList = existingByKey.get(key);
    if (existingList && existingList.length > inCount) {
      for (let i = inCount; i < existingList.length; i++) {
        excessDuplicateIds.push(existingList[i].id);
      }
      existingList.length = inCount;
    }
  }

  const remainingExistingCounts = new Map<string, number>();
  for (const [key, list] of existingByKey.entries()) {
    remainingExistingCounts.set(key, list.length);
  }

  const itemsToInsert: TIncoming[] = [];
  let skippedDuplicates = 0;

  for (const item of incomingItems) {
    const sig = canonicalRecordSignature(item.values || {});
    const key = `${item.departmentId || "INST"}::${sig}`;
    const avail = remainingExistingCounts.get(key) || 0;
    if (avail > 0) {
      remainingExistingCounts.set(key, avail - 1);
      skippedDuplicates++;
    } else {
      itemsToInsert.push(item);
    }
  }

  const supersededIds = findSupersededSingleDateRows(existingByKey, itemsToInsert, new Set(incomingCounts.keys()));
  return { itemsToInsert, skippedDuplicates, excessDuplicateIds, supersededIds };
}

/** ISO dates (YYYY-MM-DD) a date-like text piece could mean, e.g. "15/2/2025" -> 2025-02-15. */
function isoCandidatesInText(raw: string): Set<string> {
  const out = new Set<string>();
  const pad = (n: number) => String(n).padStart(2, "0");
  const add = (y: number, m: number, d: number) => {
    if (y < 100) y += 2000;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) out.add(`${y}-${pad(m)}-${pad(d)}`);
  };
  for (const m of raw.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) add(+m[1], +m[2], +m[3]);
  for (const m of raw.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/g)) {
    add(+m[3], +m[2], +m[1]); // day/month/year
    add(+m[3], +m[1], +m[2]); // month/day/year
  }
  return out;
}

/**
 * Rows imported before multi-date cells were kept whole hold only the first date
 * ("2025-02-15" for "15/2/2025, 06/09/2025"). When a re-upload brings the full cell, the old
 * row is the same record and is returned here to be archived, so the sheet is not duplicated.
 * Every other field must match exactly.
 */
function findSupersededSingleDateRows<
  TExisting extends { id: string; department_id: string | null; values: Record<string, unknown> },
>(
  unmatchedExisting: Map<string, TExisting[]>,
  itemsToInsert: Array<{ departmentId: string | null; values: Record<string, unknown> }>,
  exactKeys: Set<string>
): string[] {
  const pool: TExisting[] = [];
  for (const list of unmatchedExisting.values()) pool.push(...list);
  // A row that exactly matches any incoming row is kept as it is.
  const used = new Set<string>();
  const superseded: string[] = [];
  const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

  for (const item of itemsToInsert) {
    const multiKeys = Object.keys(item.values || {}).filter(
      (k) => typeof item.values[k] === "string" && countDatesInText(item.values[k] as string) > 1
    );
    if (!multiKeys.length) continue;
    const match = pool.find((row) => {
      if (used.has(row.id) || (row.department_id || null) !== (item.departmentId || null)) return false;
      const rowKey = `${row.department_id || "INST"}::${canonicalRecordSignature(row.values || {})}`;
      if (exactKeys.has(rowKey)) return false;
      const keys = new Set([...Object.keys(row.values || {}), ...Object.keys(item.values || {})]);
      for (const k of keys) {
        const a = text(row.values?.[k]);
        const b = text(item.values?.[k]);
        if (multiKeys.includes(k)) {
          if (a === b) continue;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !isoCandidatesInText(b).has(a)) return false;
        } else if (a !== b) {
          return false;
        }
      }
      return true;
    });
    if (match) {
      used.add(match.id);
      superseded.push(match.id);
    }
  }
  return superseded;
}

/**
 * Finds and soft-archives duplicate active nirf_records with identical normalized values within the same
 * (category_id, cycle_id, department_id) scope, keeping the earliest record cleanly.
 */
export async function deduplicatePortalRecords(params: {
  adminClient: SupabaseClient;
  userId: string;
  actorRole: string;
  categoryIds: string[];
  cycleId?: string | null;
  departmentId?: string | null;
}): Promise<{ removed: number; groupsCleaned: number; error: string | null }> {
  const { adminClient, userId, actorRole, categoryIds, cycleId, departmentId } = params;
  const uniqueCatIds = Array.from(new Set(categoryIds.filter(Boolean)));
  if (uniqueCatIds.length === 0) return { removed: 0, groupsCleaned: 0, error: null };

  const { data: rows, error } = await fetchAllRecordsPaginated<{
    id: string;
    category_id: string;
    cycle_id: string;
    department_id: string | null;
    values: Record<string, unknown>;
    source_row: number | null;
    created_at: string;
  }>((from, to) => {
    let q = adminClient
      .from("nirf_records")
      .select("id,category_id,cycle_id,department_id,values,source_row,created_at")
      .in("category_id", uniqueCatIds)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
    if (cycleId) q = q.eq("cycle_id", cycleId);
    if (departmentId) q = q.eq("department_id", departmentId);
    return q;
  });

  if (error) return { removed: 0, groupsCleaned: 0, error };

  const seen = new Map<string, string>();
  const duplicateIds: string[] = [];
  const affectedGroups = new Set<string>();

  for (const row of rows) {
    const sig = canonicalRecordSignature(row.values || {});
    if (!sig || sig === "[]") continue;
    const scopeKey = `${row.category_id}::${row.cycle_id}::${row.department_id || "INST"}::${sig}`;
    if (!seen.has(scopeKey)) {
      seen.set(scopeKey, row.id);
    } else {
      duplicateIds.push(row.id);
      affectedGroups.add(scopeKey);
    }
  }

  if (duplicateIds.length === 0) {
    return { removed: 0, groupsCleaned: 0, error: null };
  }

  const nowIso = new Date().toISOString();
  for (let i = 0; i < duplicateIds.length; i += 200) {
    const chunk = duplicateIds.slice(i, i + 200);
    const { error: updErr } = await adminClient
      .from("nirf_records")
      .update({ deleted_at: nowIso, updated_by: userId, updated_at: nowIso })
      .in("id", chunk);
    if (updErr) {
      return { removed: i, groupsCleaned: affectedGroups.size, error: updErr.message };
    }
  }

  await adminClient
    .from("nirf_audit")
    .insert({
      actor_id: userId,
      actor_role: actorRole,
      department_id: departmentId || null,
      category_id: uniqueCatIds.length === 1 ? uniqueCatIds[0] : null,
      action: "records.deduplicated",
      after_values: { removed: duplicateIds.length, groups: affectedGroups.size },
    })
    .then(
      () => undefined,
      () => undefined
    );

  return { removed: duplicateIds.length, groupsCleaned: affectedGroups.size, error: null };
}

/**
 * Replaces previously active nirf_records for updated/replaced Excel module worksheets in the given
 * cycle/department scope so an updated workbook reflects its exact new rows as-it-is across dashboards.
 */
export async function clearReplacedCategoryRecords(params: {
  adminClient: SupabaseClient;
  userId: string;
  actorRole: string;
  categoryIds: string[];
  cycleId: string;
  departmentIds?: string[] | null;
}): Promise<{ cleared: number; error: string | null }> {
  const { adminClient, userId, actorRole, categoryIds, cycleId, departmentIds } = params;
  const uniqueCatIds = Array.from(new Set(categoryIds.filter(Boolean)));
  if (uniqueCatIds.length === 0) return { cleared: 0, error: null };

  const targetDepts = departmentIds && departmentIds.length > 0 ? departmentIds : null;

  const { data: existingRows, error } = await fetchAllRecordsPaginated<{ id: string }>(
    (from, to) => {
      let q = adminClient
        .from("nirf_records")
        .select("id")
        .in("category_id", uniqueCatIds)
        .eq("cycle_id", cycleId)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to);
      if (targetDepts) {
        q = q.in("department_id", targetDepts);
      }
      return q;
    },
    50000
  );

  if (error) return { cleared: 0, error };
  if (existingRows.length === 0) return { cleared: 0, error: null };

  const ids = existingRows.map((r) => r.id);
  const nowIso = new Date().toISOString();
  let cleared = 0;

  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const { error: updErr } = await adminClient
      .from("nirf_records")
      .update({ deleted_at: nowIso, updated_by: userId, updated_at: nowIso })
      .in("id", chunk);
    if (updErr) {
      return { cleared, error: updErr.message };
    }
    cleared += chunk.length;
  }

  await adminClient
    .from("nirf_audit")
    .insert({
      actor_id: userId,
      actor_role: actorRole,
      department_id: targetDepts && targetDepts.length === 1 ? targetDepts[0] : null,
      category_id: uniqueCatIds.length === 1 ? uniqueCatIds[0] : null,
      action: "workbook.synced_replace",
      after_values: { cleared, categories: uniqueCatIds.length },
    })
    .then(
      () => undefined,
      () => undefined
    );

  return { cleared, error: null };
}

/**
 * Bulk-inserts validated rows in exact Excel sheet order with monotonically increasing created_at
 * timestamps, using multiset canonical deduplication so re-importing the same workbook or double-clicking
 * never creates duplicate rows while healing any existing duplicate copies in scope.
 */
export async function bulkInsertPortalRecordsOrdered(params: {
  adminClient: SupabaseClient;
  userId: string;
  actorRole: string;
  category: Category;
  cycleId: string;
  items: Array<{ departmentId: string | null; values: Record<string, unknown>; sourceRow?: number | null }>;
  approvalStage?: ApprovalStage;
}): Promise<{
  inserted: number;
  skippedDuplicates: number;
  cleanedExcess: number;
  error: string | null;
}> {
  const {
    adminClient,
    userId,
    actorRole,
    category,
    cycleId,
    items,
    approvalStage = "approved",
  } = params;
  if (items.length === 0) {
    return { inserted: 0, skippedDuplicates: 0, cleanedExcess: 0, error: null };
  }

  const normalizedItems = items.map((item) => ({
    departmentId: category.scope === "institutional" ? null : item.departmentId,
    values: item.values,
    sourceRow:
      typeof item.sourceRow === "number" && Number.isFinite(item.sourceRow) && item.sourceRow > 0
        ? Math.trunc(item.sourceRow)
        : null,
  }));

  const targetDeptIds = Array.from(
    new Set(
      normalizedItems
        .map((i) => i.departmentId)
        .filter((d): d is string => Boolean(d))
    )
  );
  const needsNullDept = normalizedItems.some((i) => i.departmentId === null);

  const { data: existingRows, error: loadErr } = await fetchAllRecordsPaginated<{
    id: string;
    department_id: string | null;
    values: Record<string, unknown>;
    source_row: number | null;
    created_at: string;
  }>((from, to) => {
    let q = adminClient
      .from("nirf_records")
      .select("id,department_id,values,source_row,created_at")
      .eq("category_id", category.id)
      .eq("cycle_id", cycleId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);

    if (category.scope === "institutional" || (needsNullDept && targetDeptIds.length === 0)) {
      q = q.is("department_id", null);
    } else if (!needsNullDept && targetDeptIds.length === 1) {
      q = q.eq("department_id", targetDeptIds[0]);
    } else if (!needsNullDept && targetDeptIds.length > 1) {
      q = q.in("department_id", targetDeptIds);
    }
    return q;
  });

  if (loadErr) {
    return { inserted: 0, skippedDuplicates: 0, cleanedExcess: 0, error: loadErr };
  }

  const { itemsToInsert, skippedDuplicates, excessDuplicateIds, supersededIds } =
    planDeduplicatedBulkInsert(existingRows, normalizedItems);

  // Old single-date copies are archived first so the full row takes their sheet position;
  // they are restored if the insert fails.
  const supersededSet = new Set(supersededIds);
  if (supersededIds.length > 0) {
    const nowIso = new Date().toISOString();
    const { error: supErr } = await adminClient
      .from("nirf_records")
      .update({ deleted_at: nowIso, updated_by: userId, updated_at: nowIso })
      .in("id", supersededIds);
    if (supErr) supersededSet.clear();
  }
  const restoreSuperseded = async () => {
    if (supersededSet.size === 0) return;
    await adminClient.from("nirf_records").update({ deleted_at: null }).in("id", [...supersededSet]);
  };

  const excessSet = new Set(excessDuplicateIds);
  const usedSourceRows = new Set<string>();
  for (const r of existingRows) {
    if (!excessSet.has(r.id) && !supersededSet.has(r.id) && typeof r.source_row === "number") {
      usedSourceRows.add(`${r.department_id || "INST"}::${r.source_row}`);
    }
  }

  let cleanedExcess = 0;
  if (excessDuplicateIds.length > 0) {
    const nowIso = new Date().toISOString();
    for (let i = 0; i < excessDuplicateIds.length; i += 200) {
      const chunk = excessDuplicateIds.slice(i, i + 200);
      const { error: delErr } = await adminClient
        .from("nirf_records")
        .update({ deleted_at: nowIso, updated_by: userId, updated_at: nowIso })
        .in("id", chunk);
      if (!delErr) cleanedExcess += chunk.length;
    }
  }

  if (itemsToInsert.length === 0) {
    if (cleanedExcess > 0) {
      await adminClient
        .from("nirf_audit")
        .insert({
          actor_id: userId,
          actor_role: actorRole,
          department_id: normalizedItems[0]?.departmentId || null,
          category_id: category.id,
          action: "records.deduplicated",
          after_values: { removed: cleanedExcess, skippedDuplicates },
        })
        .then(
          () => undefined,
          () => undefined
        );
    }
    return { inserted: 0, skippedDuplicates, cleanedExcess, error: null };
  }

  const baseMs = Date.now();
  const chunkSize = 250;
  let inserted = 0;

  for (let offset = 0; offset < itemsToInsert.length; offset += chunkSize) {
    const slice = itemsToInsert.slice(offset, offset + chunkSize);
    const rows = slice.map((item, idx) => {
      const ts = new Date(baseMs + (offset + idx) * 5).toISOString();
      let sourceRowValue: number | null = null;
      if (item.sourceRow !== null) {
        const srKey = `${item.departmentId || "INST"}::${item.sourceRow}`;
        if (!usedSourceRows.has(srKey)) {
          usedSourceRows.add(srKey);
          sourceRowValue = item.sourceRow;
        }
      }
      return {
        category_id: category.id,
        cycle_id: cycleId,
        department_id: item.departmentId,
        values: item.values,
        ...(sourceRowValue !== null ? { source_row: sourceRowValue } : {}),
        created_by: userId,
        updated_by: userId,
        created_at: ts,
        updated_at: ts,
        approval_stage: approvalStage,
        submitted_by: userId,
        submitted_role: actorRole,
        rejection_reason: null,
        approval_updated_at: ts,
        approval_updated_by: userId,
      };
    });

    let { error } = await adminClient.from("nirf_records").insert(rows);
    if (error && /approval_stage|submitted_by/i.test(error.message || "")) {
      const legacyRows = rows.map((r) => ({
        category_id: r.category_id,
        cycle_id: r.cycle_id,
        department_id: r.department_id,
        values: r.values,
        ...("source_row" in r && r.source_row !== undefined ? { source_row: r.source_row } : {}),
        created_by: r.created_by,
        updated_by: r.updated_by,
        created_at: r.created_at,
        updated_at: r.updated_at,
      }));
      const legacy = await adminClient.from("nirf_records").insert(legacyRows);
      error = legacy.error;
    }
    if (error) {
      if (inserted === 0) await restoreSuperseded();
      return { inserted, skippedDuplicates, cleanedExcess, error: error.message };
    }
    inserted += slice.length;
  }

  await adminClient
    .from("nirf_audit")
    .insert({
      actor_id: userId,
      actor_role: actorRole,
      department_id: itemsToInsert[0]?.departmentId || null,
      category_id: category.id,
      action: "workbook.imported",
      after_values: { inserted, skippedDuplicates, cleanedExcess, replacedSingleDateRows: supersededSet.size },
    })
    .then(
      () => undefined,
      () => undefined
    );

  return { inserted, skippedDuplicates, cleanedExcess, error: null };
}
