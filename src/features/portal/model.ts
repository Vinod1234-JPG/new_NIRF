import source from './catalog.json';
import { z } from 'zod';
import type { ApprovalStage } from './pipeline';

export const roles = ['developer','super_admin','dean','department_admin','coordinator','faculty'] as const;
export type Role = typeof roles[number];
export const roleNames: Record<Role,string> = {developer:'Developer',super_admin:'Super Admin',dean:'Dean',department_admin:'Department Admin',coordinator:'NIRF Coordinator',faculty:'Faculty'};
export const rolePaths: Record<Role,string> = {developer:'/developer',super_admin:'/super-admin',dean:'/dean',department_admin:'/department-admin',coordinator:'/coordinator',faculty:'/faculty'};
export const roleDescriptions: Record<Role,string> = {
  developer:'Configure the platform, source definitions and system settings.',
  super_admin:'Manage the institution and explore every department’s contribution.',
  dean:'One unified Dean workspace connected to all departments with full view, edit, and upload access.',
  department_admin:'Manage your department’s records, people and data coverage.',
  coordinator:'Bring your assigned categories to life with accurate, current data.',
  faculty:'Enter, edit, and upload department Excel data into sheets unlocked by your Coordinator or HOD.',
};
export type Field = {key:string;label:string;type:string;options:string[];computed:boolean;department:boolean;isPercent?:boolean;/** The template has a misplaced formula in this column (see template-corrections.ts). */overFormula?:boolean};
export type FormulaSpec = {
  cell: string;
  sheet: string;
  expression: string;
  label?: string;
  fieldKey?: string;
  rowIndex?: number;
  isPercent?: boolean;
  /** Set when the portal calculates with a corrected formula instead of the template's own. */
  correction?: { template: string; reason: string };
};
export type Category = {
  id:string;
  module:string;
  name:string;
  description:string;
  view:string;
  scope:string;
  dimension:string;
  formulaCount:number;
  formulaSpecs?:FormulaSpec[];
  /** Set only on categories sent to the browser, in place of a calculation sheet's formulas. */
  fillSheets?:Array<{id:string;name:string}>;
  fields:Field[];
  capacity:number;
  headerRow?:number;
  sheetOrder?:number;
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
  updatedAt?:string;
  updatedBy?:string;
  sortOrder?:number;
  isCustom?:boolean;
  departmentIds?:string[];
};

const DEPT_CANONICAL_ALIASES: Array<[RegExp, string[]]> = [
  [/^(cse[\s_-]*(\(|\/)?\s*(ai\s*&\s*ml|aiml)\)?|ai\s*&\s*ml|ai|aiml|artificial\s+intelligence.*)$/i, ["aiml", "artificial intelligence"]],
  [/^(cse[\s_-]*(\(|\/)?\s*(ds|data\s+science)\)?|ds|data\s+science)$/i, ["ds", "data science"]],
  [/^(csbs|cse[\s_-]*(bs|business\s+systems))$/i, ["csbs", "business systems"]],
  [/^(iot|cse[\s_-]*iot|icb)$/i, ["iot", "internet of things"]],
  [/^(ce|computer\s+engineering)$/i, ["ce", "computer engineering"]],
  [/^(ise|information\s+science.*)$/i, ["ise", "information science"]],
  [/^(ece|electronics\s+and\s+communication.*)$/i, ["ece", "electronics and communication"]],
  [/^(me|mech|mechanical.*)$/i, ["me", "mechanical"]],
  [/^(cv|civil.*)$/i, ["cv", "civil"]],
  [/^(phy|physics)$/i, ["phy", "physics"]],
  [/^(chem|chemistry)$/i, ["chem", "chemistry"]],
  [/^(math|maths|mathe|mathematics)$/i, ["math", "maths", "mathe", "mathematics"]],
];

/** Normalizes a department label for resilient matching across Excel workbooks and DB departments. */
export function normalizeDepartmentLabel(value: string): string {
  const withoutCampusSuffix = value.replace(
    /\s*\/\s*(maharaja\s+institute.*|mitm|mit\s+mysore)\s*$/i,
    ""
  );
  return withoutCampusSuffix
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
  const normAuthName = authName ? normalizeDepartmentLabel(authName) : "";
  if (normAuthName) {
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

  for (const [pattern, targets] of DEPT_CANONICAL_ALIASES) {
    if (pattern.test(rawDept.trim()) || pattern.test(normRaw)) {
      const targetHit = targets.some(
        (t) => normCode === t || (normAuthName && normAuthName.includes(t))
      );
      if (targetHit) return true;
    }
  }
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

/** Finds the closest equivalent module in another department scope when Super Admin/Dean switches departments. */
export function findEquivalentModuleInScope<
  T extends Pick<PortalModule, "code" | "name" | "filename" | "weight">
>(
  currentCode: string,
  targetModules: T[],
  currentModuleName?: string | null
): T | undefined {
  if (targetModules.length === 0) return undefined;
  const upperCode = currentCode.trim().toUpperCase();
  const exact = targetModules.find((m) => m.code.toUpperCase() === upperCode);
  if (exact) return exact;

  const stripCopySuffix = (code: string) =>
    code.toUpperCase().replace(/_\d+$/, "").replace(/_[A-Z0-9]{1,6}$/, (m) => {
      const base = code.toUpperCase().slice(0, -m.length);
      return /^(TLR|RP|GO|OI|PR)$/i.test(base) ? "" : m;
    });

  const baseFamily = stripCopySuffix(upperCode);
  if (baseFamily) {
    const familyMatch = targetModules.find(
      (m) => stripCopySuffix(m.code) === baseFamily
    );
    if (familyMatch) return familyMatch;
  }

  const headToken = upperCode.split(/[_-]/)[0] || "";
  if (headToken.length >= 2) {
    const tokenMatch = targetModules.find(
      (m) => (m.code.toUpperCase().split(/[_-]/)[0] || "") === headToken
    );
    if (tokenMatch) return tokenMatch;
  }

  if (currentModuleName) {
    const normName = currentModuleName.trim().toLowerCase();
    const nameMatch = targetModules.find(
      (m) => m.name.trim().toLowerCase() === normName
    );
    if (nameMatch) return nameMatch;
  }

  return targetModules[0];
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

/**
 * Sorts worksheet records sequentially by Sl. No. / serial column (1, 2, 3, ...),
 * then Excel source_row / created_at ascending, matching exact workbook row order.
 */
export function sortRecordsSequentially<
  T extends {
    id?: string;
    values: Record<string, string | number>;
    source_row?: number | null;
    created_at?: string;
    updated_at?: string;
  }
>(records: T[], fields: Array<Pick<Field, "key" | "label">> = []): T[] {
  const serialField = fields.find((f) =>
    /^(sl|sr|s)\.?\s*no\.?$/i.test(f.label.trim())
  );
  const serialKey = serialField?.key;

  const parseSerial = (row: T): { num: number | null; raw: string } => {
    if (!serialKey) return { num: null, raw: "" };
    const rawVal = row.values?.[serialKey];
    if (rawVal === undefined || rawVal === null || rawVal === "") {
      return { num: null, raw: "" };
    }
    const str = String(rawVal).trim();
    if (/^\d+(\.\d+)?$/.test(str)) {
      return { num: Number(str), raw: str };
    }
    return { num: null, raw: str };
  };

  return [...records].sort((a, b) => {
    if (serialKey) {
      const sa = parseSerial(a);
      const sb = parseSerial(b);
      if (sa.num !== null && sb.num !== null && sa.num !== sb.num) {
        return sa.num - sb.num;
      }
      if (sa.num !== null && sb.num === null) return -1;
      if (sa.num === null && sb.num !== null) return 1;
      if (sa.raw && sb.raw && sa.raw !== sb.raw) {
        return sa.raw.localeCompare(sb.raw, undefined, { numeric: true, sensitivity: "base" });
      }
    }
    if (typeof a.source_row === "number" && typeof b.source_row === "number" && a.source_row !== b.source_row) {
      return a.source_row - b.source_row;
    }
    const ta = a.created_at || a.updated_at || "";
    const tb = b.created_at || b.updated_at || "";
    if (ta && tb && ta !== tb) return ta.localeCompare(tb);
    return (a.id || "").localeCompare(b.id || "");
  });
}
export const MAX_EXCEL_MODULES = 200;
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

const KNOWN_NIRF_ORDER: Record<string, number> = {
  TLR: 1,
  RP: 2,
  GO: 3,
  OI: 4,
  PR: 5,
};

function extractModuleNumericRank(mod: Pick<PortalModule, "code" | "name" | "filename" | "sortOrder">): number {
  const fromFile = mod.filename?.match(/^(?:criteria\s*)?(\d+)[\s._-]/i);
  if (fromFile) return Number(fromFile[1]);
  const fromName = mod.name?.match(/^(?:criteria\s*)?(\d+)[\s._-]/i);
  if (fromName) return Number(fromName[1]);
  const baseToken = mod.code.toUpperCase().split(/[_-]/)[0] || "";
  if (baseToken in KNOWN_NIRF_ORDER) return KNOWN_NIRF_ORDER[baseToken];
  if (typeof mod.sortOrder === "number" && Number.isFinite(mod.sortOrder)) {
    return 100 + mod.sortOrder;
  }
  return 999;
}

/** Sorts modules consistently by workbook number / NIRF sequence (TLR→RP→GO→OI→PR), then natural name. */
export function sortModulesOrderWise<T extends Pick<PortalModule, "code" | "name" | "filename" | "sortOrder">>(
  mods: T[]
): T[] {
  return [...mods].sort((a, b) => {
    const rankDiff = extractModuleNumericRank(a) - extractModuleNumericRank(b);
    if (rankDiff !== 0) return rankDiff;
    const nameDiff = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    if (nameDiff !== 0) return nameDiff;
    return a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" });
  });
}

/** Sorts categories by parent module order first, then exact worksheet tab order within that workbook. */
export function sortCategoriesOrderWise<T extends Pick<Category, "id" | "module" | "name" | "sheetOrder">>(
  cats: T[],
  orderedModules: Array<Pick<PortalModule, "code">>
): T[] {
  const modulePos = new Map<string, number>();
  orderedModules.forEach((m, idx) => modulePos.set(m.code, idx));
  return [...cats].sort((a, b) => {
    const mA = modulePos.get(a.module) ?? 9999;
    const mB = modulePos.get(b.module) ?? 9999;
    if (mA !== mB) return mA - mB;
    const sA = typeof a.sheetOrder === "number" ? a.sheetOrder : 9999;
    const sB = typeof b.sheetOrder === "number" ? b.sheetOrder : 9999;
    if (sA !== sB) return sA - sB;
    return 0;
  });
}

/** Formats a module title with clear department scope when applicable, avoiding duplicate names across departments. */
export function formatModuleDisplayName(
  mod: Pick<PortalModule, "code" | "name" | "departmentIds">,
  departments: Array<{ id: string; code: string }> = [],
  includeDeptTag = true
): string {
  const cleanName = (mod.name || mod.code).trim();
  if (!includeDeptTag || !mod.departmentIds || mod.departmentIds.length === 0) {
    return cleanName;
  }
  const deptCodes = mod.departmentIds
    .map((id) => departments.find((d) => d.id === id)?.code)
    .filter(Boolean) as string[];
  if (deptCodes.length === 0) return cleanName;
  const tag = deptCodes.length <= 2 ? deptCodes.join(", ") : `${deptCodes.slice(0, 2).join(", ")} +${deptCodes.length - 2}`;
  const lower = cleanName.toLowerCase();
  if (deptCodes.every((c) => lower.includes(`[${c.toLowerCase()}]`))) {
    return cleanName;
  }
  return `${cleanName} [${tag}]`;
}

export interface DepartmentModuleGroup<
  T extends Pick<PortalModule, "code" | "name" | "departmentIds">
> {
  key: string;
  departmentId: string | null;
  departmentCode: string;
  departmentName: string;
  label: string;
  modules: T[];
}

/**
 * Groups Excel modules under clear department name headers when "All Departments"
 * is active in Super Admin / Dean views, or under the active selected department.
 */
export function groupModulesByDepartment<
  T extends Pick<PortalModule, "code" | "name" | "departmentIds">
>(
  mods: T[],
  departments: Array<{ id: string; code: string; name: string }> = [],
  selectedDepartmentId?: string | null
): DepartmentModuleGroup<T>[] {
  if (mods.length === 0) return [];
  const deptById = new Map(departments.map((d) => [d.id, d]));

  if (selectedDepartmentId) {
    const selectedDept = deptById.get(selectedDepartmentId);
    if (selectedDept) {
      return [
        {
          key: selectedDept.id,
          departmentId: selectedDept.id,
          departmentCode: selectedDept.code,
          departmentName: selectedDept.name,
          label: `${selectedDept.code} — ${selectedDept.name}`,
          modules: mods,
        },
      ];
    }
  }

  const singleDeptBuckets = new Map<string, T[]>();
  const sharedBuckets = new Map<string, { codes: string[]; items: T[] }>();
  const allDeptItems: T[] = [];

  for (const mod of mods) {
    const rawIds = Array.isArray(mod.departmentIds) ? mod.departmentIds : [];
    const validDepts = rawIds
      .map((id) => deptById.get(id))
      .filter((d): d is { id: string; code: string; name: string } => Boolean(d));

    if (validDepts.length === 0) {
      allDeptItems.push(mod);
    } else if (validDepts.length === 1) {
      const deptId = validDepts[0].id;
      const list = singleDeptBuckets.get(deptId) || [];
      list.push(mod);
      singleDeptBuckets.set(deptId, list);
    } else {
      const codes = Array.from(new Set(validDepts.map((d) => d.code))).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
      );
      const sharedKey = `multi:${codes.join("|")}`;
      const existing = sharedBuckets.get(sharedKey) || { codes, items: [] };
      existing.items.push(mod);
      sharedBuckets.set(sharedKey, existing);
    }
  }

  const sortedDepts = [...departments].sort((a, b) =>
    `${a.code} ${a.name}`.localeCompare(`${b.code} ${b.name}`, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );

  const groups: DepartmentModuleGroup<T>[] = [];
  for (const dept of sortedDepts) {
    const items = singleDeptBuckets.get(dept.id);
    if (items && items.length > 0) {
      groups.push({
        key: dept.id,
        departmentId: dept.id,
        departmentCode: dept.code,
        departmentName: dept.name,
        label: `${dept.code} — ${dept.name}`,
        modules: items,
      });
    }
  }

  for (const [sharedKey, bucket] of Array.from(sharedBuckets.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const codeList = bucket.codes.join(", ");
    groups.push({
      key: sharedKey,
      departmentId: null,
      departmentCode: codeList,
      departmentName: `Shared Departments (${codeList})`,
      label: `Shared (${codeList})`,
      modules: bucket.items,
    });
  }

  if (allDeptItems.length > 0) {
    groups.push({
      key: "__ALL__",
      departmentId: null,
      departmentCode: "ALL",
      departmentName: "All Departments",
      label: "All Departments (Institutional)",
      modules: allDeptItems,
    });
  }

  return groups;
}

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

/** Matches a workbook's relative folder path (e.g. "NIRF Master Data/AIML/1.xlsx") to an existing department. */
export function inferDepartmentFromRelativePath<
  T extends { id: string; code: string; name: string }
>(relativePath: string | undefined, departments: T[]): T | null {
  if (!relativePath) return null;
  const segments = relativePath
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2) return null;
  const folderCandidates = segments.slice(0, -1).reverse();
  for (const folder of folderCandidates) {
    const cleaned = folder
      .replace(/_/g, " ")
      .replace(/\b(done|completed|final|nirf\s*\d{4})\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) continue;
    const hit =
      departments.find(
        (d) =>
          d.code.toLowerCase() === cleaned.toLowerCase() ||
          d.name.toLowerCase() === cleaned.toLowerCase()
      ) ||
      departments.find((d) => matchesAuthorizedDepartment(cleaned, d.code, d.name));
    if (hit) return hit;
  }
  return null;
}

/** Suggest clean module metadata from an Excel filename while avoiding code collisions and cryptic suffixes. */
export function deriveExcelModuleMeta(
  fileName: string,
  usedCodes: Iterable<string> = [],
  deptCodeHint?: string | null
): { code: string; name: string; weight: string } {
  const stem = fileName.replace(/\.(xlsx|xls|xlsm)$/i, "").trim();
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

  const cleanDeptHint = deptCodeHint
    ? deptCodeHint.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 6)
    : "";
  const taken = new Set(Array.from(usedCodes, (c) => c.toUpperCase()));
  const preferredBase =
    baseCode && cleanDeptHint && taken.has(baseCode)
      ? `${baseCode.slice(0, 15 - cleanDeptHint.length)}_${cleanDeptHint}`
      : baseCode || "MOD1";

  const code = deduplicateModuleCode(preferredBase, taken);
  const name = displayClean.replace(/[_-]+/g, " ").trim() || stem || code;
  const weight = knownToken ? KNOWN_NIRF_WEIGHTS[knownToken] || "0" : "0";
  return { code, name, weight };
}

export const modules: PortalModule[] = source.modules;
export const categories: Category[] = source.categories;
export type Membership = {user_id:string;full_name:string;role:Role;department_id:string|null;is_active:boolean;/** Who created this account (migration 20261230000014); null when not recorded. */created_by?:string|null};
export type RecordData = {id:string;category_id:string;cycle_id:string;department_id:string|null;values:Record<string,string|number>;revision:number;updated_at:string;source_row:number|null;approval_stage?:ApprovalStage;submitted_role?:string|null;rejection_reason?:string|null;approval_updated_at?:string|null};
const DATE_IN_TEXT_RE =
  /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b|\b\d{1,2}[\s,-]+[A-Za-z]{3,9}[\s,-]+\d{2,4}\b|\b[A-Za-z]{3,9}[\s,-]+\d{1,2}[\s,.-]+\d{2,4}\b/g;
/** Number of date-looking pieces in a text cell (e.g. 2 for "13/05/2023, 19/04/2023"). */
export function countDatesInText(raw:string):number {return (raw.match(DATE_IN_TEXT_RE)||[]).length;}
export function categoryById(id:string) {return categories.find(c=>c.id===id);}
/** Accepted text in a number column of an uploaded module: blank, a number such as "1,200.5" or "45%", or an explicit not-applicable marker. */
const CUSTOM_NUMERIC_TEXT = /^\s*(?:|[-+]?(?:\d{1,3}(?:,\d{2,3})+|\d+)?(?:\.\d+)?\s*%?|-|—|n\/?a|nil|none)\s*$/i;
/** Dean may edit records too (owner decision, 2026-12-07); only Super Admin manages accounts and modules. */
export function canWrite(role?:Role) {return role==='super_admin'||role==='developer'||role==='dean'||role==='department_admin'||role==='coordinator'||role==='faculty';}
/** Developer has every Super Admin power (owner decision, 2026-12-06). */
export function hasAdminPowers(role?:Role|null) {return role==='super_admin'||role==='developer';}
/**
 * `strictNumbers` is used for web-form saves: number columns of uploaded modules must hold a number.
 * Excel imports leave it off so cells are kept exactly as they appear in the institution's workbook.
 */
export function recordSchema(category:Category, opts:{strictNumbers?:boolean}={}) {
  const fields:Record<string,z.ZodTypeAny>={};
  const isCustom = Boolean(category.isCustom);
  // A summary sheet keeps official scores in a column that is otherwise calculated.
  const keepsCalculated = isCustom && category.view==='mixed';
  for(const f of category.fields.filter(f=>!f.computed||f.overFormula||keepsCalculated)) {
    // Typed before the column was corrected, or an official score: kept as it is.
    if (f.computed) { fields[f.key]=z.union([z.number().finite(),z.string().max(4000)]).optional(); continue; }
    if (isCustom) {
      fields[f.key] = f.type==='number'
        ? z.union([
            z.number().finite(),
            opts.strictNumbers
              ? z
                  .string()
                  .max(64)
                  .refine(
                    (v) => CUSTOM_NUMERIC_TEXT.test(v),
                    `${f.label || f.key}: enter a number (or leave blank / NA)`
                  )
              : z.string().max(4000),
          ]).optional()
        : z.string().max(4000).optional();
      continue;
    }
    fields[f.key] = f.type==='number' ? z.number().finite().min(0).optional() :
      f.options.length ? z.string().refine(v=>v===''||f.options.includes(v),'Choose a source-defined option').optional() :
      f.type==='date' ? z.string().max(4000).refine(v=>v===''||/^\d{4}-\d{2}-\d{2}$/.test(v)||countDatesInText(v)>1,'Use a valid date').optional() : z.string().max(4000).optional();
  }
  return z.object(fields).strict().refine(v=>Object.values(v).some(x=>x!==''&&x!==undefined),'Enter at least one value');
}
