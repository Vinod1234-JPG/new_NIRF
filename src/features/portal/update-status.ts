import type { OverviewMetric } from "@/context/platform-context";
import {
  type Category,
  type PortalModule,
  filterModulesAndCategoriesForDepartment,
} from "@/features/portal/model";

export type UpdateState = "updated" | "not_updated";

export interface UpdateStatusSummary {
  state: UpdateState;
  isUpdated: boolean;
  label: "Updated" | "Not Updated" | "Calculated";
  updatedCount: number;
  totalCount: number;
  recordCount: number;
  /** Set for a calculation sheet: the data sheets that are still empty. */
  missingSheets?: string[];
}

export type OverviewLike = Pick<OverviewMetric, "category_id" | "department_id" | "records">;

/** Returns true for worksheets that accept editable/imported data rows (excludes guidance & analytics sheets). */
export function isWritableWorksheetCategory(category: Pick<Category, "view">): boolean {
  return !["guidance", "analytics"].includes(category.view);
}

/** Short text for a status label: rows are counted only on sheets that people fill. */
export function updateStatusText(status: UpdateStatusSummary): string {
  if (!status.missingSheets) return `${status.label} · ${status.recordCount}`;
  const left = status.missingSheets.length;
  return left ? `${status.label} · ${left} sheet${left === 1 ? "" : "s"} empty` : status.label;
}

/** Builds a fast category_id -> summed record count lookup, optionally filtered to a single department. */
export function buildRecordCountByCategoryMap(
  overview: OverviewLike[],
  departmentId?: string | null
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of overview) {
    if (departmentId && row.department_id !== departmentId) continue;
    const prev = counts.get(row.category_id) || 0;
    counts.set(row.category_id, prev + Number(row.records || 0));
  }
  return counts;
}

/** Builds a nested department_id -> category_id -> summed record count map for multi-department checks. */
export function buildRecordCountByDepartmentMap(
  overview: OverviewLike[]
): Map<string, Map<string, number>> {
  const byDept = new Map<string, Map<string, number>>();
  for (const row of overview) {
    if (!row.department_id) continue;
    let deptMap = byDept.get(row.department_id);
    if (!deptMap) {
      deptMap = new Map<string, number>();
      byDept.set(row.department_id, deptMap);
    }
    deptMap.set(
      row.category_id,
      (deptMap.get(row.category_id) || 0) + Number(row.records || 0)
    );
  }
  return byDept;
}

function summarizeCategories(
  categories: Category[],
  countsByCategory: Map<string, number>,
  totalRecordCount?: number
): UpdateStatusSummary {
  const writable = categories.filter(isWritableWorksheetCategory);
  const targets = writable.length > 0 ? writable : categories;
  const totalCount = targets.length;
  let updatedCount = 0;
  let sumRecords = 0;

  for (const cat of targets) {
    const status = getCategoryUpdateStatus(cat, countsByCategory);
    sumRecords += status.recordCount;
    if (status.isUpdated) updatedCount += 1;
  }

  const recordCount =
    typeof totalRecordCount === "number"
      ? totalRecordCount
      : categories.reduce((sum, cat) => sum + (countsByCategory.get(cat.id) || 0), 0);

  const isUpdated = totalCount > 0 && updatedCount === totalCount;
  return {
    state: isUpdated ? "updated" : "not_updated",
    isUpdated,
    label: isUpdated ? "Updated" : "Not Updated",
    updatedCount,
    totalCount,
    recordCount: Math.max(recordCount, sumRecords),
  };
}

/**
 * Computes Red ("Not Updated") vs Blue ("Updated") status for a single worksheet/category.
 * A calculation sheet is never filled by hand: it turns Blue once every data sheet it reads has rows.
 */
export function getCategoryUpdateStatus(
  category: Pick<Category, "id" | "fillSheets">,
  countsByCategory: Map<string, number>
): UpdateStatusSummary {
  const recordCount = countsByCategory.get(category.id) || 0;
  if (category.fillSheets?.length) {
    const missingSheets = category.fillSheets
      .filter((s) => !countsByCategory.get(s.id))
      .map((s) => s.name);
    const complete = missingSheets.length === 0;
    return {
      state: complete ? "updated" : "not_updated",
      isUpdated: complete,
      label: complete ? "Calculated" : "Not Updated",
      updatedCount: complete ? 1 : 0,
      totalCount: 1,
      recordCount,
      missingSheets,
    };
  }
  const isUpdated = recordCount > 0;
  return {
    state: isUpdated ? "updated" : "not_updated",
    isUpdated,
    label: isUpdated ? "Updated" : "Not Updated",
    updatedCount: isUpdated ? 1 : 0,
    totalCount: 1,
    recordCount,
  };
}

/**
 * Computes Red ("Not Updated") vs Blue ("Updated") status for an Excel module.
 * Strict rule: Blue only when every writable worksheet in the module has >= 1 record in scope.
 */
export function getModuleUpdateStatus(
  moduleCategories: Category[],
  countsByCategory: Map<string, number>
): UpdateStatusSummary {
  return summarizeCategories(moduleCategories, countsByCategory);
}

/**
 * Computes Red ("Not Updated") vs Blue ("Updated") status for a Coordinator's assigned sheets.
 * Unassigned coordinators or coordinators with any 0-record assigned writable sheet are Red.
 */
export function getCoordinatorUpdateStatus(
  assignedCategoryIds: string[],
  categoryMap: Map<string, Category>,
  countsByCategory: Map<string, number>
): UpdateStatusSummary {
  const uniqueIds = Array.from(new Set(assignedCategoryIds));
  const assignedCats = uniqueIds
    .map((id) => categoryMap.get(id))
    .filter((c): c is Category => Boolean(c));

  if (assignedCats.length === 0) {
    return {
      state: "not_updated",
      isUpdated: false,
      label: "Not Updated",
      updatedCount: 0,
      totalCount: 0,
      recordCount: 0,
    };
  }

  return summarizeCategories(assignedCats, countsByCategory);
}

/**
 * Computes Red ("Not Updated") vs Blue ("Updated") status for a Department / HOD across all
 * Excel modules allocated to that department.
 */
export function getDepartmentUpdateStatus(
  departmentId: string,
  modules: PortalModule[],
  categories: Category[],
  countsByCategory: Map<string, number>
): UpdateStatusSummary {
  const scoped = filterModulesAndCategoriesForDepartment(
    modules,
    categories,
    departmentId
  );
  return summarizeCategories(scoped.categories, countsByCategory);
}

export interface DepartmentProgress {
  departmentId: string;
  /** Writable worksheets (in modules this department can see) with >= 1 record from this department. */
  sheetsUpdated: number;
  sheetsTotal: number;
  /** Visible modules whose every writable worksheet has data from this department. */
  modulesUpdated: number;
  modulesTotal: number;
  records: number;
  /** sheetsUpdated / sheetsTotal as a whole percentage, rounded down so 100% always means complete. */
  percent: number;
}

/**
 * Per-department update progress for the "All Departments" dashboard graph.
 * Counts only that department's own records, across its own and shared modules.
 */
export function getDepartmentProgress(
  departmentId: string,
  modules: PortalModule[],
  categories: Category[],
  countsByDepartment: Map<string, Map<string, number>>
): DepartmentProgress {
  const scoped = filterModulesAndCategoriesForDepartment(modules, categories, departmentId);
  const counts = countsByDepartment.get(departmentId) || new Map<string, number>();
  const sheets = summarizeCategories(scoped.categories, counts);
  let modulesUpdated = 0;
  for (const mod of scoped.modules) {
    const modCats = scoped.categories.filter((c) => c.module === mod.code);
    if (summarizeCategories(modCats, counts).isUpdated) modulesUpdated += 1;
  }
  return {
    departmentId,
    sheetsUpdated: sheets.updatedCount,
    sheetsTotal: sheets.totalCount,
    modulesUpdated,
    modulesTotal: scoped.modules.length,
    records: sheets.recordCount,
    percent: sheets.totalCount > 0 ? Math.floor((sheets.updatedCount / sheets.totalCount) * 100) : 0,
  };
}

/** Bar colour band for a department's update percentage. */
export function progressBand(percent: number): "complete" | "partial" | "low" {
  if (percent >= 100) return "complete";
  if (percent >= 50) return "partial";
  return "low";
}
