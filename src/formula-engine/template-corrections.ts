import type { Category, FormulaSpec } from "@/features/portal/model";

/**
 * Formulas that are wrong in the official NIRF templates, and what they are meant to calculate
 * according to the text beside them. The uploaded workbooks are never changed: the portal's own
 * calculation and the copies that people download use these. A formula is replaced only when its cell and its text both match, so a
 * corrected template is used exactly as it is written.
 */
interface Correction {
  /** Sheet the formula sits on. A department may have renamed it, so only the key word counts. */
  sheet: RegExp;
  cell: string;
  template: string;
  use: string;
  reason: string;
}

const CORRECTIONS: Correction[] = [
  {
    sheet: /summary/i,
    cell: "C13",
    template: "IFERROR(AVERAGE('GUE Exam Results'!H5:H74),0)",
    use: "IFERROR(AVERAGEIF('GUE Exam Results'!F5:F74,\">0\",'GUE Exam Results'!H5:H74),0)",
    reason: "The template also counts rows without an intake as 0%. Only rows with an intake count.",
  },
  {
    sheet: /summary/i,
    cell: "C17",
    template: "C17/3",
    use: "C16/3",
    reason: "The template divides this cell by itself. It should divide the Ph.D. degrees of three years (C16) by 3.",
  },
  {
    sheet: /summary/i,
    cell: "C16",
    template: "IFERROR(C16/3/'FRQ Faculty Base'!E5,0)",
    use: "IFERROR(C15/3/'FRQ Faculty Base'!E5,0)",
    reason: "The template refers to this cell itself. It should use the research funding of three years (C15).",
  },
  {
    sheet: /summary/i,
    cell: "C18",
    template: "IFERROR(C18/3/'FRQ Faculty Base'!E5,0)",
    use: "IFERROR(C17/3/'FRQ Faculty Base'!E5,0)",
    reason: "The template refers to this cell itself. It should use the consultancy of three years (C17).",
  },
  {
    sheet: /quality/i,
    cell: "B10",
    template: "AVERAGE(C5:C7)",
    use: 'IFERROR(AVERAGE(C5:C7),"")',
    reason: "Excel shows #DIV/0! here while the sheet is empty.",
  },
  {
    sheet: /dashboard/i,
    cell: "C30",
    template: "C9",
    use: "C10",
    reason: "The template shows the number of students (C9) as the FSR score. The score is in C10.",
  },
  {
    sheet: /gender/i,
    cell: "J8",
    template: "15*(J7/50)",
    use: "MIN(15,15*(J7/50))",
    reason: "This score is out of 15, but the template lets it go higher.",
  },
  {
    sheet: /leadership/i,
    cell: "K8",
    template: "15*(K7/20)",
    use: "MIN(15,15*(K7/20))",
    reason: "This score is out of 15, but the template lets it go higher.",
  },
  {
    sheet: /summary/i,
    cell: "B13",
    template: "MIN(30,B9+B10)",
    use: "MIN(30,B11+B12)",
    reason: "The template adds the two percentages. The WD score is the sum of the two component scores (B11 and B12).",
  },
  {
    sheet: /summary/i,
    cell: "C19",
    template: 'IF(COUNT(C8,C11,C13,C16)<4,"",SUM(C8,C11,C13,C16))',
    use: 'IF(COUNT(C8,B13,C15,C18)<4,"",SUM(C8,B13,C15,C18))',
    reason: "The template adds the wrong rows. The total is RD (C8) + WD (B13) + ESCS (C15) + PCS (C18).",
  },
  {
    sheet: /summary/i,
    cell: "C20",
    template: 'IF(C17="","",C17*10%)',
    use: 'IF(C19="","",C19*10%)',
    reason: "The template reads an empty cell. It should take 10% of the OI total (C19).",
  },
  {
    sheet: /reimbursement/i,
    cell: "M5",
    template: 'COUNTIF(B5:B504,"<>")',
    use: 'COUNTIF(B5:B5000,"<>")',
    reason: "The template stops counting students at row 504, although the sheet continues.",
  },
  {
    sheet: /reimbursement/i,
    cell: "M6",
    template: 'COUNTIFS(H5:H504,"Yes",G5:G504,"Institution-funded")',
    use: 'COUNTIFS(H5:H5000,"Yes",G5:G5000,"Institution-funded")',
    reason: "The template stops counting students at row 504, although the sheet continues.",
  },
];

const compact = (expression: string) => expression.replace(/^=/, "").replace(/[\s$]/g, "").toUpperCase();

const MEDIANIFS = /MEDIANIFS\(([^(),]+),([^(),]+),("[^"]*")\)/gi;
const MEDIAN_ARRAY = /MEDIAN\(IF\(\(([^(),]+)=("[^"]*")\)\*\(([^(),]+)<>""\),\3\)\)/gi;

/** Excel has no MEDIANIFS. This is the same calculation as an array formula. */
export function medianIfsAsArray(expression: string): string {
  return expression.replace(MEDIANIFS, 'MEDIAN(IF(($2=$3)*($1<>""),$1))');
}

/** The other way round, so that a downloaded workbook that is uploaded again still calculates here. */
export function arrayAsMedianIfs(expression: string): string {
  return expression.replace(MEDIAN_ARRAY, "MEDIANIFS($3,$1,$2)");
}

/** The formula the portal calculates with, for one formula of an uploaded workbook. */
export function correctFormula(spec: FormulaSpec, sheetName: string): FormulaSpec {
  if (spec.fieldKey || spec.correction) return spec;
  const cell = spec.cell.replace(/\$/g, "").toUpperCase();
  const found = CORRECTIONS.find(
    (c) => c.cell === cell && c.sheet.test(sheetName) && compact(c.template) === compact(spec.expression)
  );
  if (!found) return spec;
  return { ...spec, expression: found.use, correction: { template: spec.expression, reason: found.reason } };
}

export const FRQ_NOMINAL = "IFERROR(B5/15,0)";
export const FRQ_VALUE = "MAX(IFERROR(B5/15,0),D5)";

/**
 * "FRQ Faculty Base" has the formulas of its first two rows one column too far to the left, so the
 * columns for the students (B) and the available faculty (D) came out as calculated and could not be
 * filled, and FRQ stayed 0. The columns are put back as their headings say.
 */
function correctFrqColumns(cat: Category): Category {
  const specs = cat.formulaSpecs || [];
  const has = (key: string, expression: string) =>
    specs.some((s) => s.fieldKey === key && compact(s.expression) === compact(expression));
  const shifted = has("B", "IFERROR(A5/15,0)") && has("D", "MAX(B5,C5)");
  const corrected = has("C", FRQ_NOMINAL) && has("E", FRQ_VALUE);
  const label = (key: string) => cat.fields.find((f) => f.key === key)?.label || "";
  if ((!shifted && !corrected) || !/nominal/i.test(label("C")) || !/FRQ/i.test(label("E"))) return cat;

  const rowSpec = (key: string, expression: string, template: string): FormulaSpec => ({
    cell: `${key}5`,
    sheet: specs[0].sheet,
    expression,
    label: label(key),
    fieldKey: key,
    rowIndex: 5,
    correction: { template, reason: "In the template the formulas of this sheet are one column too far to the left." },
  });
  return {
    ...cat,
    fields: cat.fields.map((f) => {
      if (f.key === "B" || f.key === "D") return { ...f, type: "number", computed: false, overFormula: true };
      if (f.key === "C" || f.key === "E") return { ...f, computed: true, overFormula: true };
      return f;
    }),
    formulaSpecs: [
      ...specs.filter((s) => s.fieldKey !== "B" && s.fieldKey !== "D" && !/^[BCDE]\d+$/.test(s.cell)),
      rowSpec("C", FRQ_NOMINAL, "IFERROR(A5/15,0) in column B"),
      rowSpec("E", FRQ_VALUE, "MAX(B5,C5) in column D"),
    ],
  };
}

/** Worksheets with the columns that people can fill put right. Safe to apply more than once. */
export function correctTemplateColumns(categories: Category[]): Category[] {
  return categories.map((c) => (Array.isArray(c.fields) && c.formulaSpecs?.length ? correctFrqColumns(c) : c));
}

/** Worksheets as the portal calculates them: columns and formulas corrected. */
export function correctTemplateFormulas(categories: Category[]): Category[] {
  return correctTemplateColumns(categories).map((c) =>
    c.formulaSpecs?.length ? { ...c, formulaSpecs: c.formulaSpecs.map((s) => correctFormula(s, c.name)) } : c
  );
}
