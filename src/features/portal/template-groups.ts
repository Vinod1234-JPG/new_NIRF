import type { Category, PortalModule } from "./model";
import { sortModulesOrderWise, sortRecordsSequentially } from "./model";

/**
 * Each department uploads its own copy of the same Excel template (TLR for AI, TLR for CSE, ...).
 * A "template group" is every uploaded module with the same set of worksheets, so the college-wide
 * consolidated export can put all departments' rows into one workbook per template.
 */
export interface TemplateGroup {
  /** Stable id: the sorted worksheet names. */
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

export function buildTemplateGroups(
  modules: Array<Pick<PortalModule, "code" | "name" | "filename" | "sortOrder" | "departmentIds">>,
  categories: Array<Pick<Category, "module" | "name">>
): TemplateGroup[] {
  const ordered = sortModulesOrderWise(modules);
  const byKey = new Map<string, typeof ordered>();
  for (const m of ordered) {
    const sheets = categories.filter((c) => c.module === m.code).map((c) => norm(c.name));
    if (sheets.length === 0) continue;
    const key = [...new Set(sheets)].sort().join("|");
    const list = byKey.get(key) || [];
    list.push(m);
    byKey.set(key, list);
  }
  const groups: TemplateGroup[] = [];
  for (const [key, mods] of byKey) {
    const label = mostCommon(mods.map((m) => m.name));
    const base = mods.find((m) => m.name === label) || mods[0];
    const code = mostCommon(mods.map((m) => m.code.replace(/_\d+$/, "")));
    groups.push({
      key,
      code,
      label,
      baseModuleCode: base.code,
      moduleCodes: mods.map((m) => m.code),
      departmentIds: [...new Set(mods.flatMap((m) => m.departmentIds || []))],
    });
  }
  return groups;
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

/**
 * Merges every department's rows of a template group into the base template's worksheets:
 * fields are matched by column title (then by column letter), departments follow the given order,
 * each department keeps its own row order, blank department cells get the department name and
 * Sl. No. runs 1, 2, 3 ... across the whole college.
 */
export function consolidateGroupRecords(params: {
  baseCategories: Category[];
  groupCategories: Category[];
  records: RecordRow[];
  departments: Array<{ id: string; code: string; name: string }>;
}): Record<string, Array<Record<string, string | number>>> {
  const { baseCategories, groupCategories, records, departments } = params;
  const deptOrder = new Map(departments.map((d, i) => [d.id, i]));
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const out: Record<string, Array<Record<string, string | number>>> = {};

  for (const base of baseCategories) {
    if (base.view === "guidance" || base.view === "analytics" || isSummaryLikeCategory(base)) continue;
    const sources = groupCategories.filter((c) => norm(c.name) === norm(base.name));
    const baseByLabel = new Map(base.fields.filter((f) => !f.computed).map((f) => [norm(f.label), f.key]));
    const baseKeys = new Set(base.fields.filter((f) => !f.computed).map((f) => f.key));
    const deptField = base.fields.find((f) => f.department && !f.computed);
    const serialField = base.fields.find((f) => !f.computed && SERIAL_LABEL.test(f.label.trim()));

    const blocks: Array<{ order: number; rows: Array<Record<string, string | number>> }> = [];
    for (const src of sources) {
      const keyMap = new Map<string, string>();
      for (const f of src.fields) {
        if (f.computed) continue;
        const target = baseByLabel.get(norm(f.label)) ?? (baseKeys.has(f.key) ? f.key : undefined);
        if (target) keyMap.set(f.key, target);
      }
      const srcRows = records.filter((r) => r.category_id === src.id);
      const byDept = new Map<string | null, RecordRow[]>();
      for (const r of srcRows) {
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
            return v;
          }),
        });
      }
    }
    blocks.sort((a, b) => a.order - b.order);
    const rows = blocks.flatMap((b) => b.rows);
    if (serialField) {
      let n = 0;
      for (const row of rows) {
        const cur = row[serialField.key];
        if (cur === undefined || cur === "" || /^\d+(\.0+)?$/.test(String(cur).trim())) {
          row[serialField.key] = ++n;
        }
      }
    }
    if (rows.length) out[base.id] = rows;
  }
  return out;
}
