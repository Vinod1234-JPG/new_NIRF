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
  if (cat.readsSheets) return cat.readsSheets;
  const names = new Map<string, string>();
  for (const spec of cat.formulaSpecs || []) {
    if (spec.fieldKey) continue; // a column of a data table that looks something up
    for (const name of sheetsReadByFormula(spec.expression)) {
      if (sheetKey(name) !== sheetKey(cat.name)) names.set(sheetKey(name), name.trim());
    }
  }
  return [...names.values()];
}

/** The names a browser needs to recognise a calculation sheet once its formulas are left out. */
export function sheetNamesForBrowser(cat: Category): string[] | undefined {
  return isCalculationSheet(cat) ? sheetsRead(cat) : undefined;
}

/** A dashboard or summary: its values come from formulas that read the other worksheets. */
export function isCalculationSheet(cat: Category): boolean {
  if (cat.view === "guidance") return false;
  return !(cat.formulaSpecs || []).some((s) => s.fieldKey) && sheetsRead(cat).length > 0;
}

export interface SheetToFill {
  name: string;
  /** Missing when the signed-in person has no access to that worksheet. */
  category?: Category;
}

/** The data-entry worksheets behind a calculation sheet, looking through other calculation sheets. */
export function sheetsToFill(cat: Category, categories: Category[]): SheetToFill[] {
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
