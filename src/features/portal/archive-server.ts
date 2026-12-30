import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_EXCEL_MODULES, type Category, type PortalModule } from "@/features/portal/model";

/**
 * Removing a module or department archives its data; nothing is ever deleted
 * (owner decision 2026-12-23). Archived rows keep their values and files.
 */
export const ARCHIVE_MIGRATION_HINT =
  "Nothing was changed. Run the database migration 20261230000015_archive_and_enforced_approval.sql first.";

export function isMissingArchiveColumn(message?: string | null): boolean {
  return /archived_at/i.test(message || "");
}

export interface ArchiveResult {
  archivedRecords: number;
  archivedDocuments: number;
  error: string | null;
}

type Scope = { categoryIds: string[] } | { departmentId: string } | "all";

/**
 * Archives the active records and supporting documents in scope. Every row gets the same
 * `archivedAt`, which is also written to the audit log, so one removal can be told apart
 * from rows archived earlier. Uploaded files stay in storage.
 */
export async function archiveRecordsAndDocuments(params: {
  adminClient: SupabaseClient;
  userId: string;
  scope: Scope;
  archivedAt: string;
}): Promise<ArchiveResult> {
  const { adminClient, userId, scope, archivedAt } = params;
  const result: ArchiveResult = { archivedRecords: 0, archivedDocuments: 0, error: null };

  const filters: Array<{ column: string; ids: string[] } | null> = [];
  if (scope === "all") filters.push(null);
  else if ("departmentId" in scope) filters.push({ column: "department_id", ids: [scope.departmentId] });
  else {
    for (let i = 0; i < scope.categoryIds.length; i += 50) {
      filters.push({ column: "category_id", ids: scope.categoryIds.slice(i, i + 50) });
    }
  }

  for (const filter of filters) {
    let records = adminClient
      .from("nirf_records")
      .update({ deleted_at: archivedAt, updated_at: archivedAt, updated_by: userId }, { count: "exact" })
      .is("deleted_at", null);
    if (filter) records = records.in(filter.column, filter.ids);
    const recRes = await records;
    if (recRes.error) return { ...result, error: recRes.error.message };
    result.archivedRecords += recRes.count || 0;

    let documents = adminClient
      .from("nirf_evidence")
      .update({ deleted_at: archivedAt }, { count: "exact" })
      .is("deleted_at", null);
    if (filter) documents = documents.in(filter.column, filter.ids);
    const docRes = await documents;
    if (docRes.error) return { ...result, error: docRes.error.message };
    result.archivedDocuments += docRes.count || 0;
  }
  return result;
}

/**
 * The time to stamp on a removal. Worksheets of a module that is still listed can only be archived
 * already if an earlier removal stopped part-way; reusing its time keeps all of the module's rows
 * under one removal, so a restore brings every one of them back.
 */
export async function resolveArchiveTime(
  adminClient: SupabaseClient,
  categoryIds: string[]
): Promise<{ archivedAt: string; error: string | null }> {
  const now = new Date().toISOString();
  if (categoryIds.length === 0) return { archivedAt: now, error: null };
  const { data, error } = await adminClient
    .from("nirf_categories")
    .select("archived_at")
    .in("id", categoryIds)
    .not("archived_at", "is", null)
    .order("archived_at", { ascending: true })
    .limit(1);
  if (error) return { archivedAt: now, error: error.message };
  const earlier = data?.[0]?.archived_at as string | undefined;
  return { archivedAt: earlier ? new Date(earlier).toISOString() : now, error: null };
}

/** Marks worksheets archived (hidden and closed to new rows), keeping their definition. */
export async function archiveCategories(
  adminClient: SupabaseClient,
  categoryIds: string[] | "all",
  archivedAt: string
): Promise<{ error: string | null }> {
  if (categoryIds === "all") {
    const { error } = await adminClient
      .from("nirf_categories")
      .update({ archived_at: archivedAt })
      .is("archived_at", null);
    return { error: error?.message || null };
  }
  for (let i = 0; i < categoryIds.length; i += 50) {
    const { error } = await adminClient
      .from("nirf_categories")
      .update({ archived_at: archivedAt })
      .in("id", categoryIds.slice(i, i + 50))
      .is("archived_at", null);
    if (error) return { error: error.message };
  }
  return { error: null };
}

/** Uploading a workbook again brings its archived worksheets back into use. */
export async function unarchiveCategories(
  adminClient: SupabaseClient,
  categoryIds: string[]
): Promise<{ error: string | null }> {
  const { error } = await adminClient
    .from("nirf_categories")
    .update({ archived_at: null })
    .in("id", categoryIds);
  // Before the migration nothing can be archived, so there is nothing to undo.
  return { error: error && !isMissingArchiveColumn(error.message) ? error.message : null };
}

/**
 * Departments in use. Reads every column and filters here, so the portal keeps working
 * if the code is deployed before the archived_at migration has run.
 */
export async function loadActiveDepartments(
  client: SupabaseClient,
  orderBy: "name" | "code" = "code"
): Promise<{
  data: Array<{ id: string; code: string; name: string }> | null;
  error: { message: string } | null;
}> {
  const { data, error } = await client.from("nirf_departments").select("*").order(orderBy);
  if (error || !data) return { data: null, error };
  return {
    data: (data as Array<{ id: string; code: string; name: string; archived_at?: string | null }>)
      .filter((d) => !d.archived_at)
      .map(({ id, code, name }) => ({ id, code, name })),
    error: null,
  };
}

/**
 * Archives Excel modules: worksheets first, then rows and documents, then an audit entry that
 * holds the full module definition. The caller drops the modules from the registry only after
 * this succeeds, so a failure part-way leaves the module listed and the removal can be retried.
 */
export async function archiveModules(params: {
  adminClient: SupabaseClient;
  userId: string;
  actorRole: string;
  modules: unknown[];
  categories: Array<{ id: string }>;
  /** Also archive rows and worksheets that no uploaded module owns ("Remove All"). */
  everything?: boolean;
  auditAction: string;
  auditDetails: Record<string, unknown>;
}): Promise<{ archivedRecords: number; error: string | null; migrationMissing?: boolean }> {
  const { adminClient, userId, categories, everything } = params;
  const categoryIds = categories.map((c) => c.id);

  const time = await resolveArchiveTime(adminClient, categoryIds);
  const archivedAt = time.archivedAt;
  const cat = time.error
    ? time
    : await archiveCategories(adminClient, everything ? "all" : categoryIds, archivedAt);
  if (cat.error) {
    return isMissingArchiveColumn(cat.error)
      ? { archivedRecords: 0, error: ARCHIVE_MIGRATION_HINT, migrationMissing: true }
      : { archivedRecords: 0, error: `Nothing was deleted, but the module could not be archived: ${cat.error}` };
  }
  const rows = await archiveRecordsAndDocuments({
    adminClient,
    userId,
    scope: everything ? "all" : { categoryIds },
    archivedAt,
  });
  if (rows.error) {
    return {
      archivedRecords: rows.archivedRecords,
      error: `Nothing was deleted, but archiving did not finish. Try again. (${rows.error})`,
    };
  }
  const audit = await adminClient.from("nirf_audit").insert({
    actor_id: userId,
    actor_role: params.actorRole,
    action: params.auditAction,
    before_values: { modules: params.modules, categories },
    after_values: {
      ...params.auditDetails,
      archivedAt,
      archivedRecords: rows.archivedRecords,
      archivedDocuments: rows.archivedDocuments,
    },
  });
  if (audit.error) {
    return {
      archivedRecords: rows.archivedRecords,
      error: `Nothing was deleted, but the removal could not be logged. Try again. (${audit.error.message})`,
    };
  }
  return { archivedRecords: rows.archivedRecords, error: null };
}

type AuditRow = {
  id: number;
  action: string;
  before_values: { modules?: PortalModule[]; categories?: Category[] } | null;
  after_values: { archivedAt?: string } | null;
};
const REMOVAL_ACTIONS = ["module.removed", "module.removed_all", "department.archived"];
const sameTime = (a?: string | null, b?: string | null) =>
  Boolean(a && b) && new Date(a as string).getTime() === new Date(b as string).getTime();

/** Why a removed module cannot come back right now, or null when it can. */
function restoreBlock(
  mod: PortalModule,
  registered: PortalModule[],
  activeDepartmentIds: Set<string>
): string | null {
  const current = registered.find((m) => m.code === mod.code);
  // The same upload already listed means an earlier restore stopped part-way: let it finish.
  if (current && current.uploadedAt !== mod.uploadedAt) {
    return `Module ${mod.code} is in use by a newer upload. Remove that one first.`;
  }
  if (!current && registered.length >= MAX_EXCEL_MODULES) {
    return `All ${MAX_EXCEL_MODULES} module places are in use. Remove a module first.`;
  }
  // An empty department list would show the module to every department.
  if (mod.departmentIds?.length && !mod.departmentIds.some((id) => activeDepartmentIds.has(id))) {
    return "Its department is archived. Create the department again with the same code first.";
  }
  return null;
}

/** Removed modules whose worksheets are still archived from that removal, newest first. */
export async function listRemovedModules(
  adminClient: SupabaseClient,
  registered: PortalModule[]
): Promise<{
  removed: Array<{
    auditId: number;
    code: string;
    name: string;
    worksheets: number;
    records: number;
    removedAt: string;
    blockedReason: string | null;
  }>;
  error: string | null;
}> {
  // Worksheet definitions are large, so only the module list is read from each audit entry.
  const audit = await adminClient
    .from("nirf_audit")
    .select("id,modules:before_values->modules,archived_at:after_values->>archivedAt")
    .in("action", REMOVAL_ACTIONS)
    .order("id", { ascending: false })
    .limit(500);
  if (audit.error) return { removed: [], error: audit.error.message };
  const entries = (audit.data || []) as unknown as Array<{
    id: number;
    modules: PortalModule[] | null;
    archived_at: string | null;
  }>;
  const candidates = entries.flatMap((e) =>
    e.archived_at && Array.isArray(e.modules)
      ? e.modules.map((mod) => ({ auditId: e.id, archivedAt: e.archived_at as string, mod }))
      : []
  );
  if (candidates.length === 0) return { removed: [], error: null };

  const [sheets, departments] = await Promise.all([
    adminClient
      .from("nirf_categories")
      .select("id,module,archived_at")
      .in("module", [...new Set(candidates.map((c) => c.mod.code))])
      .not("archived_at", "is", null),
    loadActiveDepartments(adminClient),
  ]);
  if (sheets.error) {
    return { removed: [], error: isMissingArchiveColumn(sheets.error.message) ? ARCHIVE_MIGRATION_HINT : sheets.error.message };
  }
  if (departments.error) return { removed: [], error: departments.error.message };
  const activeIds = new Set((departments.data || []).map((d) => d.id));

  const seen = new Set<string>();
  const open = candidates
    .map((c) => ({
      ...c,
      sheetIds: (sheets.data || [])
        .filter((s) => s.module === c.mod.code && sameTime(s.archived_at, c.archivedAt))
        .map((s) => String(s.id)),
    }))
    // A retried removal is logged twice with the same time; show it once.
    .filter((c) => c.sheetIds.length > 0 && !seen.has(c.mod.code) && Boolean(seen.add(c.mod.code)));

  const counts = await Promise.all(
    open.map((c) =>
      adminClient
        .from("nirf_records")
        .select("id", { count: "exact", head: true })
        .in("category_id", c.sheetIds)
        .eq("deleted_at", c.archivedAt)
    )
  );
  const failed = counts.find((c) => c.error);
  if (failed?.error) return { removed: [], error: failed.error.message };

  return {
    removed: open.map((c, i) => ({
      auditId: c.auditId,
      code: c.mod.code,
      name: c.mod.name,
      worksheets: c.sheetIds.length,
      records: counts[i].count || 0,
      removedAt: c.archivedAt,
      blockedReason: restoreBlock(c.mod, registered, activeIds),
    })),
    error: null,
  };
}

/**
 * Brings one removed module back. Only rows archived by that removal return: rows archived
 * earlier stay archived, and approval stages are not changed. Worksheets reopen last, so an
 * interrupted restore stays in the list and can be run again.
 */
export async function restoreRemovedModule(params: {
  adminClient: SupabaseClient;
  userId: string;
  actorRole: string;
  auditId: number;
  moduleCode: string;
  current: { modules: PortalModule[]; categories: Category[] };
  saveRegistry: (modules: PortalModule[], categories: Category[]) => Promise<{ error: string | null }>;
}): Promise<{ restoredRecords: number; error: string | null; status: number }> {
  const { adminClient, userId, moduleCode, current } = params;
  const fail = (error: string, status: number) => ({ restoredRecords: 0, error, status });
  const unfinished = (reason: string) =>
    fail(`Restoring ${moduleCode} did not finish. Try again. (${reason})`, 500);

  const audit = await adminClient
    .from("nirf_audit")
    .select("id,action,before_values,after_values")
    .eq("id", params.auditId)
    .in("action", REMOVAL_ACTIONS)
    .maybeSingle();
  if (audit.error) return fail(`Nothing was changed. (${audit.error.message})`, 500);
  const entry = audit.data as AuditRow | null;
  const mod = entry?.before_values?.modules?.find((m) => m.code === moduleCode);
  const categories = (entry?.before_values?.categories || []).filter((c) => c.module === moduleCode);
  const archivedAt = entry?.after_values?.archivedAt;
  if (!mod || !archivedAt || categories.length === 0) return fail("Removed module not found.", 404);

  const [sheets, departments] = await Promise.all([
    adminClient.from("nirf_categories").select("id,module,archived_at").in("id", categories.map((c) => c.id)),
    loadActiveDepartments(adminClient),
  ]);
  if (sheets.error || departments.error) {
    const message = sheets.error?.message || departments.error?.message || "";
    return isMissingArchiveColumn(message)
      ? fail(ARCHIVE_MIGRATION_HINT, 503)
      : fail(`Nothing was changed. (${message})`, 500);
  }
  const sheetIds = (sheets.data || [])
    .filter((s) => sameTime(s.archived_at, archivedAt))
    .map((s) => String(s.id));
  if (sheetIds.length === 0) {
    return fail(`Module ${moduleCode} was already restored or uploaded again.`, 409);
  }
  const activeIds = new Set((departments.data || []).map((d) => d.id));
  const blocked = restoreBlock(mod, current.modules, activeIds);
  if (blocked) return fail(blocked, 409);

  let restoredRecords = 0;
  for (let i = 0; i < sheetIds.length; i += 50) {
    const ids = sheetIds.slice(i, i + 50);
    const records = await adminClient
      .from("nirf_records")
      .update({ deleted_at: null, updated_at: new Date().toISOString(), updated_by: userId }, { count: "exact" })
      .in("category_id", ids)
      .eq("deleted_at", archivedAt);
    if (records.error) return unfinished(records.error.message);
    restoredRecords += records.count || 0;
    const documents = await adminClient
      .from("nirf_evidence")
      .update({ deleted_at: null })
      .in("category_id", ids)
      .eq("deleted_at", archivedAt);
    if (documents.error) return unfinished(documents.error.message);
  }

  const logged = await adminClient.from("nirf_audit").insert({
    actor_id: userId,
    actor_role: params.actorRole,
    action: "module.restored",
    after_values: { moduleCode, removalAuditId: params.auditId, restoredRecords },
  });
  if (logged.error) return unfinished(logged.error.message);

  const saved = await params.saveRegistry(
    [
      ...current.modules.filter((m) => m.code !== moduleCode),
      mod.departmentIds?.length
        ? { ...mod, departmentIds: mod.departmentIds.filter((id) => activeIds.has(id)) }
        : mod,
    ],
    [...current.categories.filter((c) => c.module !== moduleCode), ...categories]
  );
  if (saved.error) return unfinished(saved.error);

  const reopened = await unarchiveCategories(adminClient, sheetIds);
  if (reopened.error) return unfinished(reopened.error);
  return { restoredRecords, error: null, status: 200 };
}
