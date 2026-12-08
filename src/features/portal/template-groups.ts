import type { Category, PortalModule } from "./model";
import { sortModulesOrderWise, sortRecordsSequentially } from "./model";

/**
 * Each department uploads its own copy of the same Excel template (TLR for AI, TLR for CSE, ...).
 * A "template group" is every uploaded module with the same worksheets and mostly the same column
 * headings, so the college-wide consolidated export can put all departments' rows into one
 * workbook per template. Files that only share sheet names (e.g. Result Analysis for different
 * semesters, whose subject columns differ) stay separate.
 */
export interface TemplateGroup {
  /** Stable id: the sorted worksheet names plus the first module of the group. */
  key: string;
  /** Short code shown to users, e.g. "TLR". */
  code: string;
  /** Representative template name, e.g. "NIRF Engineering Consolidated TLR Data Collection". */
  label: string;
  /** Module whose template file and worksheet layout are used for the export. */
  baseModuleCode: string;
  moduleCodes: string[];
  departmentIds: string[];
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  let best = values[0] || "";
  let bestN = 0;
  for (const v of values) {
    const n = counts.get(v) || 0;
    if (n > bestN) {
      best = v;
      bestN = n;
    }
  }
  return best;
}

type GroupCategory = Pick<Category, "module" | "name"> & Partial<Pick<Category, "view" | "fields">>;

/** Share of column headings two uploads have in common over their data worksheets (1 = identical). */
function headingSimilarity(a: string, b: string, categories: GroupCategory[]): number {
  const labels = (code: string) => {
    const set = new Set<string>();
    for (const c of categories) {
      if (c.module !== code || c.view === "guidance" || c.view === "analytics") continue;
      for (const f of c.fields || []) {
        if (!f.computed && f.label.trim()) set.add(`${norm(c.name)}::${norm(f.label)}`);
      }
    }
    return set;
  };
  const la = labels(a);
  const lb = labels(b);
  if (la.size === 0 && lb.size === 0) return 1;
  let both = 0;
  for (const x of la) if (lb.has(x)) both++;
  return both / (la.size + lb.size - both);
}

/** Uploads join one template when they have the same worksheets and at least 60% of the headings. */
const SAME_TEMPLATE_SIMILARITY = 0.6;

export function buildTemplateGroups(
  modules: Array<Pick<PortalModule, "code" | "name" | "filename" | "sortOrder" | "departmentIds">>,
  categories: GroupCategory[]
): TemplateGroup[] {
  const ordered = sortModulesOrderWise(modules);
  const clusters: Array<{ sheetKey: string; mods: typeof ordered }> = [];
  for (const m of ordered) {
    const sheets = categories.filter((c) => c.module === m.code).map((c) => norm(c.name));
    if (sheets.length === 0) continue;
    const sheetKey = [...new Set(sheets)].sort().join("|");
    const home = clusters.find(
      (cl) =>
        cl.sheetKey === sheetKey &&
        headingSimilarity(cl.mods[0].code, m.code, categories) >= SAME_TEMPLATE_SIMILARITY
    );
    if (home) home.mods.push(m);
    else clusters.push({ sheetKey, mods: [m] });
  }
  return clusters.map(({ sheetKey, mods }) => {
    const label = mostCommon(mods.map((m) => m.name));
    const base = mods.find((m) => m.name === label) || mods[0];
    return {
      key: `${sheetKey}::${mods[0].code}`,
      code: mostCommon(mods.map((m) => m.code.replace(/_\d+$/, ""))),
      label,
      baseModuleCode: base.code,
      moduleCodes: mods.map((m) => m.code),
      departmentIds: [...new Set(mods.flatMap((m) => m.departmentIds || []))],
    };
  });
}

export function isSummaryLikeCategory(cat: Pick<Category, "view" | "name" | "formulaSpecs">): boolean {
  return (
    cat.view === "mixed" ||
    ((cat.formulaSpecs?.length ?? 0) > 0 && /dashboard|summary|denominator/i.test(cat.name))
  );
}

type RecordRow = {
  id?: string;
  category_id: string;
  department_id: string | null;
  values: Record<string, string | number>;
  source_row?: number | null;
  created_at?: string;
};

const SERIAL_LABEL = /^(sl|sr|s)\.?\s*no\.?$/i;

export interface ConsolidatedRows {
  rows: Record<string, Array<Record<string, string | number>>>;
  /** Per worksheet: headings of columns added at the end (columns a department added, Department). */
  extraColumns: Record<string, string[]>;
}

/** Key of the n-th added column in consolidated rows. */
export const extraColumnKey = (i: number) => `__extra${i}`;

/** "remarks#0", "remarks#1": the n-th column with that heading. */
function occurrenceKeys(fields: Category["fields"]): string[] {
  const seen = new Map<string, number>();
  return fields.map((f) => {
    const l = norm(f.label);
    const n = seen.get(l) || 0;
    seen.set(l, n + 1);
    return `${l}#${n}`;
  });
}

/**
 * Merges every department's rows of a template group into the base template's worksheets.
 * Columns are matched by heading only (the n-th "Remarks" to the n-th "Remarks"), so a column a
 * department inserted never lands under another heading; such columns are added at the end of
 * the sheet. Sheets without a department column get one. Departments follow the given order,
 * each keeps its own row order, and Sl. No. runs 1, 2, 3 ... across the whole college.
 */
export function consolidateGroupRecords(params: {
  baseCategories: Category[];
  groupCategories: Category[];
  records: RecordRow[];
  departments: Array<{ id: string; code: string; name: string }>;
}): ConsolidatedRows {
  const { baseCategories, groupCategories, records, departments } = params;
  const deptOrder = new Map(departments.map((d, i) => [d.id, i]));
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const out: ConsolidatedRows = { rows: {}, extraColumns: {} };

  for (const base of baseCategories) {
    if (base.view === "guidance" || base.view === "analytics" || isSummaryLikeCategory(base)) continue;
    const sources = groupCategories.filter((c) => norm(c.name) === norm(base.name));
    const baseFields = base.fields.filter((f) => !f.computed);
    const baseOcc = occurrenceKeys(baseFields);
    const baseByOcc = new Map(baseOcc.map((o, i) => [o, baseFields[i].key]));
    const extras: string[] = [];
    const extraByOcc = new Map<string, string>();
    const deptField = baseFields.find((f) => f.department);
    const serialField = baseFields.find((f) => SERIAL_LABEL.test(f.label.trim()));

    const blocks: Array<{ order: number; rows: Array<Record<string, string | number>> }> = [];
    for (const src of sources) {
      const srcRecords = records.filter((r) => r.category_id === src.id);
      if (srcRecords.length === 0) continue;
      const srcFields = src.fields.filter((f) => !f.computed);
      const srcOcc = occurrenceKeys(srcFields);
      const keyMap = new Map<string, string>();
      srcFields.forEach((f, i) => {
        const occ = srcOcc[i];
        const target = baseByOcc.get(occ);
        if (target) {
          keyMap.set(f.key, target);
          return;
        }
        const used = srcRecords.some((r) => r.values?.[f.key] !== undefined && String(r.values[f.key]).trim() !== "");
        if (!used) return;
        let extraKey = extraByOcc.get(occ);
        if (!extraKey) {
          extraKey = extraColumnKey(extras.length);
          extras.push(f.label.trim() || `Column ${f.key}`);
          extraByOcc.set(occ, extraKey);
        }
        keyMap.set(f.key, extraKey);
      });

      const byDept = new Map<string | null, RecordRow[]>();
      for (const r of srcRecords) {
        const list = byDept.get(r.department_id) || [];
        list.push(r);
        byDept.set(r.department_id, list);
      }
      for (const [deptId, rows] of byDept) {
        const sorted = sortRecordsSequentially(rows, src.fields);
        const dept = deptId ? deptById.get(deptId) : undefined;
        blocks.push({
          order: deptId != null && deptOrder.has(deptId) ? deptOrder.get(deptId)! : Number.MAX_SAFE_INTEGER,
          rows: sorted.map((r) => {
            const v: Record<string, string | number> = {};
            for (const [k, val] of Object.entries(r.values || {})) {
              const target = keyMap.get(k);
              if (target && v[target] === undefined) v[target] = val;
            }
            if (deptField && dept && (v[deptField.key] === undefined || String(v[deptField.key]).trim() === "")) {
              v[deptField.key] = dept.name;
            }
            if (!deptField && dept) v.__department = dept.name;
            return v;
          }),
        });
      }
    }
    blocks.sort((a, b) => a.order - b.order);
    const rows = blocks.flatMap((b) => b.rows);
    if (!rows.length) continue;

    if (!deptField) {
      const key = extraColumnKey(extras.length);
      extras.push("Department");
      for (const row of rows) {
        if (row.__department !== undefined) row[key] = row.__department;
        delete row.__department;
      }
    }
    if (serialField) {
      let n = 0;
      for (const row of rows) {
        const cur = row[serialField.key];
        if (cur === undefined || cur === "" || /^\d+(\.0+)?$/.test(String(cur).trim())) {
          row[serialField.key] = ++n;
        }
      }
    }
    out.rows[base.id] = rows;
    if (extras.length) out.extraColumns[base.id] = extras;
  }
  return out;
}
