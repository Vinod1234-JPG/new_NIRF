import type { Category } from "./model";

const sheetKey = (name: string) => name.trim().toLowerCase().slice(0, 31);

/** Names of the other worksheets a formula reads. */
export function sheetsReadByFormula(expression: string): string[] {
  const out: string[] = [];
  const text = expression.replace(/"(?:""|[^"])*"/g, '""');
  for (const m of text.matchAll(/(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!/g)) {
    out.push(m[1] ? m[1].replace(/''/g, "'") : m[2]);
  }
  return out;
}

function sheetsRead(cat: Category): string[] {
  const names = new Map<string, string>();
  for (const spec of cat.formulaSpecs || []) {
    if (spec.fieldKey) continue; // a column of a data table that looks something up
    for (const name of sheetsReadByFormula(spec.expression)) {
      if (sheetKey(name) !== sheetKey(cat.name)) names.set(sheetKey(name), name.trim());
    }
  }
  return [...names.values()];
}

/** A dashboard or summary: its values come from formulas that read the other worksheets. */
export function isCalculationSheet(cat: Category): boolean {
  if (cat.view === "guidance") return false;
  if (cat.fillSheets) return true; // in the browser, where the formulas are left out
  return !(cat.formulaSpecs || []).some((s) => s.fieldKey) && sheetsRead(cat).length > 0;
}

export interface SheetToFill {
  name: string;
  /** Missing when the signed-in person has no access to that worksheet. */
  category?: Category;
}

/** The data-entry worksheets behind a calculation sheet, looking through other calculation sheets. */
export function sheetsToFill(cat: Category, categories: Category[]): SheetToFill[] {
  if (cat.fillSheets) {
    return cat.fillSheets.map((s) => ({ name: s.name, category: categories.find((c) => c.id === s.id) }));
  }
  const byName = new Map(
    categories.filter((c) => c.module === cat.module).map((c) => [sheetKey(c.name), c])
  );
  const seen = new Set([sheetKey(cat.name)]);
  const out: SheetToFill[] = [];
  const visit = (current: Category) => {
    for (const name of sheetsRead(current)) {
      const key = sheetKey(name);
      if (seen.has(key)) continue;
      seen.add(key);
      const linked = byName.get(key);
      if (linked && isCalculationSheet(linked)) visit(linked);
      else if (linked || !/dashboard|summary|denominator/i.test(name)) {
        out.push({ name: linked?.name || name, category: linked });
      }
    }
  };
  visit(cat);
  return out;
}

/** The data sheets a calculation sheet depends on, as sent to the browser with their ids. */
export function fillSheetsForBrowser(
  cat: Category,
  allCategories: Category[]
): Array<{ id: string; name: string }> | undefined {
  if (!isCalculationSheet(cat)) return undefined;
  return sheetsToFill(cat, allCategories).flatMap((s) =>
    s.category ? [{ id: s.category.id, name: s.category.name }] : []
  );
}

/**
 * What a Faculty member can open: the sheets given to them to fill, and, to read only, the
 * calculation sheets of the same modules.
 */
export function facultySheetIds(categories: Category[], assignedIds: string[]): string[] {
  const assigned = new Set(assignedIds);
  const own = categories.filter((c) => assigned.has(c.id) && !isCalculationSheet(c));
  const modules = new Set(own.map((c) => c.module));
  return [...own, ...categories.filter((c) => modules.has(c.module) && isCalculationSheet(c))].map((c) => c.id);
}
