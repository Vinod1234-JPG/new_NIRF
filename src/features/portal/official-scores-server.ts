import type { SupabaseClient } from "@supabase/supabase-js";
import type { Category, Membership } from "./model";
import { rowOnSheet } from "@/formula-engine/excel-evaluator";
import { correctTemplateFormulas } from "@/formula-engine/template-corrections";
import { isCalculationSheet } from "./calculation-sheets";
import { loadPipelineSettings, savePortalRecordServer } from "./custom-modules-server";
import { officialInputsOf, parseOfficialValue, type OfficialInput, type OfficialInputState } from "./official-scores";
import {
  approvalStageBadgeMeta,
  getVisibleApprovalStagesForRole,
  isReturnedStage,
  resolveInitialApprovalStage,
  resolveResubmitStage,
} from "./pipeline";

interface ScoreRow {
  id: string;
  category_id: string;
  department_id: string | null;
  values: Record<string, string | number>;
  revision: number;
  source_row: number | null;
  approval_stage?: string | null;
  submitted_role?: string | null;
}

async function loadRows(
  client: SupabaseClient,
  categoryIds: string[],
  cycleId: string,
  departmentId: string
): Promise<{ rows: ScoreRow[]; error?: string }> {
  const { data, error } = await client
    .from("nirf_records")
    .select("*")
    .in("category_id", categoryIds)
    .eq("cycle_id", cycleId)
    .eq("department_id", departmentId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1000);
  return error ? { rows: [], error: error.message } : { rows: (data || []) as ScoreRow[] };
}

/** The saved row that stands in the box, also when it was typed by hand without an Excel row. */
function rowInBox(input: OfficialInput, categories: Category[], rows: ScoreRow[]): ScoreRow | undefined {
  const cat = categories.find((c) => c.id === input.categoryId)!;
  const own = rows.filter((r) => r.category_id === cat.id);
  const index = rowOnSheet(
    cat,
    own.map((r) => ({ ...r.values, ...(typeof r.source_row === "number" ? { __sourceRow: r.source_row } : {}) })),
    categories,
    input.row
  );
  return index === -1 ? undefined : own[index];
}

const numberIn = (row: ScoreRow | undefined, input: OfficialInput): number | null => {
  const text = String(row?.values?.[input.column] ?? "").trim();
  return text !== "" && Number.isFinite(Number(text)) ? Number(text) : null;
};
const mayOpen = (role: string, stage: string | null | undefined) =>
  !stage || (getVisibleApprovalStagesForRole(role, { includeReturned: true }) as string[]).includes(stage);

/** Every official box of a module with what is saved in it, for one department. */
export async function loadOfficialInputs(params: {
  client: SupabaseClient;
  role: string;
  moduleCategories: Category[];
  cycleId: string;
  /** Null while no department is chosen: the boxes come back empty and closed. */
  departmentId: string | null;
  canEdit: (categoryId: string) => boolean;
}): Promise<OfficialInputState[]> {
  const categories = correctTemplateFormulas(params.moduleCategories);
  const inputs = categories.flatMap(officialInputsOf);
  if (inputs.length === 0) return [];
  const { rows, error } = params.departmentId
    ? await loadRows(params.client, [...new Set(inputs.map((i) => i.categoryId))], params.cycleId, params.departmentId)
    : { rows: [], error: undefined };
  if (error) throw new Error(error);
  return inputs.flatMap((input) => {
    const page = input.showOn
      ? categories.find((c) => input.showOn!.test(c.name) && isCalculationSheet(c))
      : categories.find((c) => c.id === input.categoryId);
    if (!page) return [];
    const row = rowInBox(input, categories, rows);
    const value = numberIn(row, input);
    const hidden = value !== null && !mayOpen(params.role, row?.approval_stage);
    return [{
      categoryId: input.categoryId,
      showOnId: page.id,
      cell: input.cell,
      label: input.label,
      max: input.max,
      whole: input.whole,
      value: hidden ? null : value,
      revision: row?.revision ?? null,
      stage: value === null ? null : row?.approval_stage || null,
      hidden,
      editable: Boolean(params.departmentId) && params.canEdit(input.categoryId) && !hidden,
    }];
  });
}

/** Saves one official box. Access to the worksheet is checked by the caller. */
export async function saveOfficialScore(params: {
  adminClient: SupabaseClient;
  membership: Membership & { actualRole: string };
  category: Category;
  moduleCategories: Category[];
  cell: string;
  cycleId: string;
  departmentId: string;
  value: unknown;
  /** Revision of the row the person was looking at; null when the box had none. */
  revision: number | null;
}): Promise<{ data?: Record<string, unknown>; stage?: string; error?: string; status?: number }> {
  const { adminClient, membership, category, cycleId, departmentId } = params;
  const categories = correctTemplateFormulas(params.moduleCategories);
  const corrected = categories.find((c) => c.id === category.id);
  const input = corrected && officialInputsOf(corrected).find((i) => i.cell === params.cell);
  if (!input) return { error: "This worksheet has no such official score.", status: 400 };
  const parsed = parseOfficialValue(input, params.value);
  if (parsed.error) return { error: parsed.error, status: 400 };

  const loaded = await loadRows(adminClient, [category.id], cycleId, departmentId);
  if (loaded.error) return { error: "The saved scores could not be read. Try again.", status: 503 };
  const row = rowInBox(input, categories, loaded.rows);
  if (row && numberIn(row, input) !== null && !mayOpen(membership.role, row.approval_stage)) {
    return {
      error: `${input.label} is already entered and has not reached you yet (${approvalStageBadgeMeta(row.approval_stage).label}).`,
      status: 409,
    };
  }
  if ((row?.revision ?? null) !== params.revision) {
    return { error: "This score changed since you opened the page. Reload and check it before saving.", status: 409 };
  }
  if (!row && parsed.value === null) return { error: `${input.label}: enter a number.`, status: 400 };

  const isNumber = category.fields.find((f) => f.key === input.column)?.type === "number";
  const firstColumn = category.fields[0].key;
  const values = {
    ...(row?.values || {}),
    ...(row?.values?.[firstColumn] ? {} : { [firstColumn]: input.rowLabel }),
    [input.column]: parsed.value === null ? "" : isNumber ? parsed.value : String(parsed.value),
  };
  const settings = await loadPipelineSettings(adminClient, { forceFresh: true });
  const stage =
    row && isReturnedStage(row.approval_stage)
      ? resolveResubmitStage(row.submitted_role || "faculty", settings)
      : resolveInitialApprovalStage(membership.actualRole as Membership["role"], settings);
  const saved = await savePortalRecordServer({
    adminClient,
    userId: membership.user_id,
    actorRole: membership.actualRole,
    category,
    cycleId,
    departmentId,
    values,
    id: row?.id || null,
    revision: row?.revision ?? null,
    approvalStage: stage,
    pipelineSettings: settings,
    sourceRow: input.row,
  });
  if (saved.error) {
    // Two people saved at the same moment: the database keeps one row per box.
    const changed = /duplicate key|Revision conflict/i.test(saved.error);
    return {
      error: changed ? "This score changed since you opened the page. Reload and check it before saving." : saved.error,
      status: 409,
    };
  }
  return { data: saved.data, stage };
}
