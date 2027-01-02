import type { Category } from "./model";

/**
 * Values that only NIRF or the central office can give (owner decision 2027-01-01): the template has an
 * empty box for them on its summary sheets and adds them to the total. Each one is saved as a row of
 * that sheet on the box's own Excel row, so results, downloads and approvals treat it like other data.
 */
interface Definition {
  /** Sheet the box is on. A department may have renamed it, so only the key word counts. */
  sheet: RegExp;
  cell: string;
  /** A formula on the same sheet that must read the box; it also tells the templates apart. */
  readBy: string;
  /** The text the template has in front of the box. */
  rowLabel: string;
  label: string;
  max: number;
  whole?: boolean;
  /** Calculation sheet that shows the box, when it is not the sheet itself. */
  showOn?: RegExp;
}

const DEFINITIONS: Definition[] = [
  { sheet: /dashboard/i, cell: "C27", readBy: "C13", rowLabel: "FQE – Required Faculty Count", label: "Required faculty count (for FQE)", max: 100_000, whole: true },
  { sheet: /dashboard/i, cell: "C29", readBy: "C33", rowLabel: "SS score (official calculation)", label: "SS score", max: 20 },
  { sheet: /fru/i, cell: "B13", readBy: "B15", rowLabel: "f(BC) – official normalized value (if published)", label: "f(BC) – capital expenditure, for the FRU score", max: 1, showOn: /dashboard/i },
  { sheet: /fru/i, cell: "B14", readBy: "B15", rowLabel: "f(BO) – official normalized value (if published)", label: "f(BO) – operational expenditure, for the FRU score", max: 1, showOn: /dashboard/i },
  { sheet: /summary/i, cell: "B22", readBy: "B28", rowLabel: "PU score", label: "PU score", max: 35 },
  { sheet: /summary/i, cell: "B23", readBy: "B28", rowLabel: "QP score", label: "QP score", max: 40 },
  { sheet: /summary/i, cell: "B24", readBy: "B28", rowLabel: "IPR score", label: "IPR score", max: 15 },
  { sheet: /summary/i, cell: "B25", readBy: "B27", rowLabel: "FPR score", label: "FPR score", max: 7.5 },
  { sheet: /summary/i, cell: "B26", readBy: "B27", rowLabel: "FPC score", label: "FPC score", max: 2.5 },
  { sheet: /summary/i, cell: "C18", readBy: "C20", rowLabel: "GMS score – official f(MS)", label: "GMS score", max: 25 },
  { sheet: /summary/i, cell: "C19", readBy: "C20", rowLabel: "GPHD score – official f(Nphd)", label: "GPHD score", max: 20 },
  { sheet: /summary/i, cell: "C8", readBy: "C19", rowLabel: "RD score (out of 30)", label: "RD score", max: 30 },
  { sheet: /summary/i, cell: "C15", readBy: "C19", rowLabel: "ESCS score (out of 20)", label: "ESCS score", max: 20 },
  { sheet: /summary/i, cell: "C18", readBy: "C19", rowLabel: "PCS official score (out of 20)", label: "PCS score", max: 20 },
];

export interface OfficialInput {
  categoryId: string;
  sheet: string;
  cell: string;
  column: string;
  row: number;
  rowLabel: string;
  label: string;
  max: number;
  whole: boolean;
  showOn: RegExp | null;
}

/** One box as sent to the browser. */
export interface OfficialInputState {
  categoryId: string;
  /** Calculation sheet whose page shows the box. */
  showOnId: string;
  cell: string;
  label: string;
  max: number;
  whole: boolean;
  value: number | null;
  revision: number | null;
  stage: string | null;
  /** Somebody entered it and it has not reached this person yet: shown without its value. */
  hidden: boolean;
  editable: boolean;
}

const addressOf = (cell: string) => cell.replace(/\$/g, "").toUpperCase();
const columnNumber = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

/** Whether a formula reads a cell of its own sheet, by itself or inside a range. */
function readsOwnCell(expression: string, column: string, row: number): boolean {
  const own = expression
    .toUpperCase()
    .replace(/"[^"]*"/g, '""')
    .replace(/('[^']*'|[A-Z_][A-Z0-9_.]*)!\$?[A-Z]{1,3}\$?\d+(:\$?[A-Z]{1,3}\$?\d+)?/g, "0");
  for (const m of own.matchAll(/\$?\b([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?/g)) {
    const inColumns =
      columnNumber(m[1]) <= columnNumber(column) && columnNumber(column) <= columnNumber(m[3] || m[1]);
    if (inColumns && Number(m[2]) <= row && row <= Number(m[4] || m[2])) return true;
  }
  return false;
}

/** The official boxes of one worksheet. Its formulas must already be the corrected ones. */
export function officialInputsOf(cat: Category): OfficialInput[] {
  if (cat.view === "guidance") return [];
  const specs = new Map((cat.formulaSpecs || []).filter((s) => !s.fieldKey).map((s) => [addressOf(s.cell), s]));
  return DEFINITIONS.flatMap((d) => {
    const column = d.cell.replace(/\d/g, "");
    const row = Number(d.cell.replace(/\D/g, ""));
    const reader = specs.get(d.readBy);
    if (!d.sheet.test(cat.name) || specs.has(d.cell) || !reader) return [];
    if (!cat.fields.some((f) => f.key === column) || !readsOwnCell(reader.expression, column, row)) return [];
    return [{
      categoryId: cat.id, sheet: cat.name, cell: d.cell, column, row,
      rowLabel: d.rowLabel, label: d.label, max: d.max, whole: Boolean(d.whole), showOn: d.showOn || null,
    }];
  });
}

const textKey = (text: unknown) => String(text ?? "").toLowerCase().replace(/[^a-z0-9()]/g, "");

/** The box a saved row was written for, going by the text in its first column. */
export function officialInputForLabel(inputs: OfficialInput[], label: unknown): OfficialInput | undefined {
  const key = textKey(label);
  if (!key) return undefined;
  const score = key.match(/^f\((?:bc|bo)\)/)?.[0];
  return inputs.find((i) => textKey(i.rowLabel) === key || (score && textKey(i.rowLabel).startsWith(score)));
}

/** Checks a typed value. An empty one takes the score out again. */
export function parseOfficialValue(
  input: Pick<OfficialInput, "label" | "max" | "whole">,
  raw: unknown
): { value: number | null; error?: string } {
  const text = String(raw ?? "").trim();
  if (text === "") return { value: null };
  const value = /^\d+(\.\d+)?$|^\.\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(value)) return { value: null, error: `${input.label}: enter a number.` };
  if (input.whole && !Number.isInteger(value)) return { value: null, error: `${input.label}: enter a whole number.` };
  if (value > input.max) return { value: null, error: `${input.label}: the highest possible value is ${input.max}.` };
  return { value };
}
