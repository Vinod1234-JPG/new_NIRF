import source from './catalog.json';
import { z } from 'zod';

export const roles = ['developer','super_admin','dean','department_admin','coordinator'] as const;
export type Role = typeof roles[number];
export const roleNames: Record<Role,string> = {developer:'Developer',super_admin:'Super Admin',dean:'Dean',department_admin:'Department Admin',coordinator:'NIRF Coordinator'};
export const rolePaths: Record<Role,string> = {developer:'/developer',super_admin:'/super-admin',dean:'/dean',department_admin:'/department-admin',coordinator:'/coordinator'};
export const roleDescriptions: Record<Role,string> = {
  developer:'Configure the platform, source definitions and system settings.',
  super_admin:'Manage the institution and explore every department’s contribution.',
  dean:'One unified Dean workspace connected to all departments with full view, edit, and upload access.',
  department_admin:'Manage your department’s records, people and data coverage.',
  coordinator:'Bring your assigned categories to life with accurate, current data.',
};
export type Field = {key:string;label:string;type:string;options:string[];computed:boolean;department:boolean};
export type Category = {
  id:string;
  module:string;
  name:string;
  description:string;
  view:string;
  scope:string;
  dimension:string;
  formulaCount:number;
  fields:Field[];
  capacity:number;
  headerRow?:number;
  isCustom?:boolean;
};
export type PortalModule = {
  code:string;
  name:string;
  description:string;
  weight:number;
  filename:string;
  sha256?:string;
  count:number;
  storageBucket?:string;
  storagePath?:string;
  uploadedAt?:string;
  uploadedBy?:string;
  isCustom?:boolean;
  departmentIds?:string[];
};

/** Normalizes a department label for resilient matching across Excel workbooks and DB departments. */
export function normalizeDepartmentLabel(value: string): string {
  return value
    .replace(/&/g, " and ")
    .replace(/\bengg\.?\b/gi, "engineering")
    .replace(/\bdept\.?\b/gi, "department")
    .replace(/\bof\b/gi, " ")
    .replace(/\bdepartment\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Returns true if a worksheet cell's department value matches the authorized department code or name. */
export function matchesAuthorizedDepartment(
  rawDept: string,
  authCode: string,
  authName?: string | null
): boolean {
  const normRaw = normalizeDepartmentLabel(rawDept);
  const normCode = normalizeDepartmentLabel(authCode);
  if (!normRaw) return true;
  if (normRaw === normCode) return true;
  if (normRaw === `${normCode} research centre` || normRaw === `${normCode} research center`) {
    return true;
  }
  if (authName) {
    const normAuthName = normalizeDepartmentLabel(authName);
    if (normRaw === normAuthName) return true;
    if (
      normRaw === `${normAuthName} research centre` ||
      normRaw === `${normAuthName} research center`
    ) {
      return true;
    }
    const normAuthCore = normAuthName
      .replace(/\b(engineering|research centre|research center)\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (normAuthCore.length >= 4 && normRaw === normAuthCore) {
      return true;
    }
  }
  const compactRaw = normRaw.replace(/\band\b|\s+/g, "");
  const compactCode = normCode.replace(/\s+/g, "");
  if (compactRaw === compactCode) return true;
  if (normRaw.startsWith(`${normCode} `)) return true;
  return false;
}

/** Returns true if an Excel module is visible to a specific department (empty departmentIds = All Departments). */
export function isModuleVisibleToDepartment(
  mod: Pick<PortalModule, "departmentIds">,
  departmentId: string | null | undefined
): boolean {
  if (!departmentId) return true;
  if (!mod.departmentIds || mod.departmentIds.length === 0) return true;
  return mod.departmentIds.includes(departmentId);
}

/** Filters modules and their categories to only those allocated to the given department. */
export function filterModulesAndCategoriesForDepartment(
  mods: PortalModule[],
  cats: Category[],
  departmentId: string | null | undefined
): { modules: PortalModule[]; categories: Category[] } {
  if (!departmentId) return { modules: mods, categories: cats };
  const visibleModules = mods.filter((m) => isModuleVisibleToDepartment(m, departmentId));
  const allowedCodes = new Set(visibleModules.map((m) => m.code));
  const visibleCategories = cats.filter((c) => allowedCodes.has(c.module));
  return { modules: visibleModules, categories: visibleCategories };
}

/** Filters modules and categories strictly to worksheets assigned to a coordinator within their department. */
export function filterModulesAndCategoriesForCoordinator(
  mods: PortalModule[],
  cats: Category[],
  departmentId: string | null | undefined,
  assignedCategoryIds: string[]
): { modules: PortalModule[]; categories: Category[] } {
  const deptScoped = filterModulesAndCategoriesForDepartment(mods, cats, departmentId);
  const assignedSet = new Set(assignedCategoryIds);
  const visibleCategories = deptScoped.categories.filter(
    (c) =>
      c.scope === "verified-department-and-category-assignment" &&
      assignedSet.has(c.id)
  );
  const activeCodes = new Set(visibleCategories.map((c) => c.module));
  const visibleModules = deptScoped.modules.filter((m) => activeCodes.has(m.code));
  return { modules: visibleModules, categories: visibleCategories };
}

/** Filters overview row counts strictly to categories present in the caller's active visible modules and optional department scope. */
export function filterOverviewByVisibleCategories<
  T extends { category_id: string; department_id?: string | null }
>(
  overviewRows: T[],
  visibleCategories: Pick<Category, "id">[],
  departmentId?: string | null
): T[] {
  if (visibleCategories.length === 0) return [];
  const visibleIds = new Set(visibleCategories.map((c) => c.id));
  return overviewRows.filter(
    (item) =>
      visibleIds.has(item.category_id) &&
      (!departmentId || item.department_id === departmentId)
  );
}
export const MAX_EXCEL_MODULES = 100;
const GENERIC_EXCEL_TOKENS = new Set([
  "NIRF",
  "ENGINEERING",
  "DATA",
  "COLLECTION",
  "WORKBOOK",
  "TEMPLATE",
  "SHEET",
  "XLSX",
]);
const KNOWN_NIRF_WEIGHTS: Record<string, string> = {
  TLR: "30",
  RP: "30",
  GO: "20",
  OI: "10",
  PR: "10",
};

/** Normalize any candidate module code to 1-16 uppercase ASCII characters. */
export function normalizeModuleCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 16);
}

/** Pick a unique module code <= 16 chars that never collides with usedCodes. */
export function deduplicateModuleCode(
  candidate: string,
  usedCodes: Iterable<string>
): string {
  const taken = new Set(Array.from(usedCodes, (c) => c.toUpperCase()));
  const base = normalizeModuleCode(candidate) || "MOD";
  if (!taken.has(base)) return base;

  for (let n = 2; n <= MAX_EXCEL_MODULES + 50; n++) {
    const suffix = `_${n}`;
    const trimmed = base.slice(0, Math.max(1, 16 - suffix.length));
    const next = `${trimmed}${suffix}`;
    if (!taken.has(next)) return next;
  }
  return `${base.slice(0, 10)}_${Date.now().toString(36).slice(-5).toUpperCase()}`.slice(0, 16);
}

/** Suggest clean module metadata from an Excel filename while avoiding code collisions. */
export function deriveExcelModuleMeta(
  fileName: string,
  usedCodes: Iterable<string> = []
): { code: string; name: string; weight: string } {
  const stem = fileName.replace(/\.xlsx$/i, "").trim();
  const displayClean = stem.replace(/^[\d.\s_-]+/, "").trim() || stem;
  const allTokens = stem
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

  const knownToken = allTokens.find((t) => t in KNOWN_NIRF_WEIGHTS);
  let baseCode = "";

  if (knownToken) {
    baseCode = knownToken;
  } else {
    const meaningful = allTokens.filter((t) => !GENERIC_EXCEL_TOKENS.has(t));
    const sourceTokens = meaningful.length > 0 ? meaningful : allTokens;
    const last = sourceTokens[sourceTokens.length - 1] || "";
    const preserveTail = /^\d+$/.test(last) && sourceTokens.length > 1 ? last : "";
    const joined = sourceTokens.join("");
    if (preserveTail && joined.length > 16) {
      const head = sourceTokens.slice(0, -1).join("");
      baseCode = `${head.slice(0, Math.max(1, 16 - preserveTail.length))}${preserveTail}`;
    } else {
      baseCode = joined.slice(0, 16);
    }
  }

  const code = deduplicateModuleCode(baseCode || "MOD1", usedCodes);
  const name = displayClean.replace(/[_-]+/g, " ").trim() || stem || code;
  const weight = knownToken ? KNOWN_NIRF_WEIGHTS[knownToken] || "0" : "0";
  return { code, name, weight };
}

export const modules: PortalModule[] = source.modules;
export const categories: Category[] = source.categories;
export type Membership = {user_id:string;full_name:string;role:Role;department_id:string|null;is_active:boolean};
export type RecordData = {id:string;category_id:string;cycle_id:string;department_id:string|null;values:Record<string,string|number>;revision:number;updated_at:string;source_row:number|null};
export function categoryById(id:string) {return categories.find(c=>c.id===id);}
export function canWrite(role?:Role) {return role==='super_admin'||role==='dean'||role==='department_admin'||role==='coordinator';}
export function recordSchema(category:Category) {
  const fields:Record<string,z.ZodTypeAny>={};
  for(const f of category.fields.filter(f=>!f.computed)) {
    fields[f.key] = f.type==='number' ? z.number().finite().min(0).optional() :
      f.options.length ? z.string().refine(v=>v===''||f.options.includes(v),'Choose a source-defined option').optional() :
      f.type==='date' ? z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/,'Use a valid date').optional() : z.string().max(4000).optional();
  }
  return z.object(fields).strict().refine(v=>Object.values(v).some(x=>x!==''&&x!==undefined),'Enter at least one value');
}
