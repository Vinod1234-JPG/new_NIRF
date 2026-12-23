import { NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { identity, sameOrigin, withAdminPowers } from "@/features/portal/server";
import {
  fetchAllRecordsPaginated,
  getAdminSupabaseClient,
  loadCustomModulesSnapshot,
  loadPipelineSettings,
  savePipelineSettings,
} from "@/features/portal/custom-modules-server";
import {
  APPROVAL_STAGES,
  type ApprovalStage,
  type PipelineSettings,
  getReviewerTargetStage,
  getVisibleApprovalStagesForRole,
  isReviewerGateDisabled,
  resolveNextApprovalStage,
  resolveResubmitStage,
  resolveReturnStage,
  returnedStageForRole,
  roleLevelLabel,
} from "@/features/portal/pipeline";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

const MIGRATION_FILE = "20261223000013_stepwise_approval_workflow.sql";

const uuid = z.string().uuid();
const fail = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status });

const updateSettingsSchema = z.object({
  action: z.literal("update-settings"),
  coordinatorApproval: z.boolean(),
  hodApproval: z.boolean(),
  deanApproval: z.boolean(),
  superAdminApproval: z.boolean().optional(),
});

const reviewSchema = z
  .object({
    action: z.enum(["approve", "reject", "resubmit", "return_down"]),
    recordIds: z.array(z.string().uuid()).max(5000).optional(),
    documentIds: z.array(z.string().uuid()).max(1000).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => (v.recordIds?.length || 0) + (v.documentIds?.length || 0) > 0, {
    message: "Select at least one row or document.",
  });

type ItemKind = "record" | "document";
const TABLE: Record<ItemKind, string> = { record: "nirf_records", document: "nirf_evidence" };

function isMissingPipelineColumn(msg?: string | null): boolean {
  if (!msg) return false;
  return /approval_stage|submitted_by|submitted_role|rejection_reason|category_id|deleted_at/i.test(msg);
}

function isStageConstraintError(msg?: string | null): boolean {
  return Boolean(msg && /approval_stage_check|violates check constraint/i.test(msg));
}

function emptyCounts(): Record<ApprovalStage, number> {
  return Object.fromEntries(APPROVAL_STAGES.map((s) => [s, 0])) as Record<ApprovalStage, number>;
}

type StageRow = {
  id: string;
  category_id: string | null;
  cycle_id: string | null;
  department_id: string | null;
  approval_stage: ApprovalStage;
};

type DetailRow = StageRow & {
  submitted_by: string | null;
  submitted_role: string | null;
  rejection_reason: string | null;
  approval_updated_at: string | null;
  approval_updated_by: string | null;
  updated_at?: string;
  created_at?: string;
  values?: Record<string, string | number>;
  name?: string;
  note?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
};

const RECORD_STAGE_COLS = "id,category_id,cycle_id,department_id,approval_stage";
const DOC_STAGE_COLS = "id,category_id,cycle_id,department_id,approval_stage";
const RECORD_DETAIL_COLS =
  "id,category_id,cycle_id,department_id,values,approval_stage,submitted_by,submitted_role,rejection_reason,approval_updated_at,approval_updated_by,updated_at";
const DOC_DETAIL_COLS =
  "id,category_id,cycle_id,department_id,name,note,mime_type,size_bytes,approval_stage,submitted_by,submitted_role,rejection_reason,approval_updated_at,approval_updated_by,created_at";

function scopedQuery<T>(
  reader: SupabaseClient,
  kind: ItemKind,
  cols: string,
  filters: { cycle: string | null; dept: string | null; stages?: ApprovalStage[] },
  from: number,
  to: number
): PromiseLike<{ data: T[] | null; error: { message?: string } | null }> {
  let q = reader
    .from(TABLE[kind])
    .select(cols)
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .range(from, to);
  if (filters.stages) q = q.in("approval_stage", filters.stages);
  if (filters.cycle) q = q.eq("cycle_id", filters.cycle);
  if (filters.dept) q = q.eq("department_id", filters.dept);
  return q as unknown as PromiseLike<{ data: T[] | null; error: { message?: string } | null }>;
}

export async function GET(request: Request) {
  try {
    const {
      client: userClient,
      membership: rawMembership,
      backendConfigured,
      error,
    } = await identity();
    if (!userClient || !rawMembership) {
      return fail(error || "Sign in required", backendConfigured ? 401 : 503);
    }

    const membership = withAdminPowers(rawMembership);
    const adminClient = getAdminSupabaseClient();
    const reader = (adminClient || userClient) as SupabaseClient;
    const url = new URL(request.url);
    const cycle = url.searchParams.get("cycle") || null;
    const reqDept = url.searchParams.get("department") || null;

    if ((cycle && !uuid.safeParse(cycle).success) || (reqDept && !uuid.safeParse(reqDept).success)) {
      return fail("Invalid cycle or department filter");
    }

    const settings = await loadPipelineSettings(reader, { forceFresh: true });
    const reviewerTargetStage = getReviewerTargetStage(membership.role, settings);
    const returnedStage = returnedStageForRole(membership.role);
    const viewOnly = isReviewerGateDisabled(membership.role, settings);

    const base = {
      settings,
      reviewerTargetStage,
      returnedStage,
      viewOnly,
      migrationRequired: false,
      documentsMigrationRequired: false,
      reviewGroups: [] as unknown[],
      returnedGroups: [] as unknown[],
      pipelineCounts: emptyCounts(),
      documentCounts: emptyCounts(),
    };

    const isDeptScopedRole =
      membership.role === "department_admin" ||
      membership.role === "coordinator" ||
      membership.role === "faculty";
    if (isDeptScopedRole && !membership.department_id) {
      return NextResponse.json(base);
    }
    const effectiveDept = isDeptScopedRole ? membership.department_id : reqDept;
    const usesAssignments = membership.role === "coordinator" || membership.role === "faculty";

    const [snapshot, deptRes, cycleRes, memberRes, assignRes] = await Promise.all([
      loadCustomModulesSnapshot(reader),
      reader.from("nirf_departments").select("id,code,name"),
      reader.from("nirf_cycles").select("id,name,year"),
      reader.from("nirf_memberships").select("user_id,full_name,role"),
      usesAssignments
        ? reader.from("nirf_assignments").select("category_id").eq("user_id", membership.user_id)
        : Promise.resolve({ data: [] as Array<{ category_id: string }> }),
    ]);

    const catMap = new Map(snapshot.categories.map((c) => [c.id, c]));
    const deptMap = new Map(
      ((deptRes.data || []) as Array<{ id: string; code: string; name: string }>).map((d) => [d.id, d])
    );
    const cycleMap = new Map(
      ((cycleRes.data || []) as Array<{ id: string; name: string; year: number }>).map((c) => [c.id, c])
    );
    const memberMap = new Map(
      ((memberRes.data || []) as Array<{ user_id: string; full_name: string; role: string }>).map(
        (m) => [m.user_id, m]
      )
    );
    const assignedCatSet = usesAssignments
      ? new Set(((assignRes.data || []) as Array<{ category_id: string }>).map((a) => String(a.category_id)))
      : null;
    if (assignedCatSet && assignedCatSet.size === 0) {
      return NextResponse.json(base);
    }
    const inScope = (r: { category_id: string | null }) =>
      !assignedCatSet || (r.category_id !== null && assignedCatSet.has(r.category_id));

    // ---- Counts per stage (records + documents) ----
    const summaryStages = new Set<ApprovalStage>(
      membership.role === "super_admin"
        ? APPROVAL_STAGES
        : getVisibleApprovalStagesForRole(membership.role, { includeReturned: true })
    );
    const filters = { cycle, dept: effectiveDept };

    const [recStages, docStages] = await Promise.all([
      fetchAllRecordsPaginated<StageRow>(
        (from, to) => scopedQuery(reader, "record", RECORD_STAGE_COLS, filters, from, to),
        30000
      ),
      fetchAllRecordsPaginated<StageRow>(
        (from, to) => scopedQuery(reader, "document", DOC_STAGE_COLS, filters, from, to),
        10000
      ),
    ]);

    if (recStages.error) {
      if (isMissingPipelineColumn(recStages.error)) {
        return NextResponse.json({ ...base, migrationRequired: true });
      }
      return fail(recStages.error, 503);
    }
    const documentsMigrationRequired = Boolean(docStages.error);

    const pipelineCounts = emptyCounts();
    for (const r of recStages.data) {
      if (!inScope(r) || !summaryStages.has(r.approval_stage)) continue;
      pipelineCounts[r.approval_stage] = (pipelineCounts[r.approval_stage] || 0) + 1;
    }
    const documentCounts = emptyCounts();
    if (!documentsMigrationRequired) {
      for (const r of docStages.data) {
        if (!inScope(r) || !summaryStages.has(r.approval_stage)) continue;
        documentCounts[r.approval_stage] = (documentCounts[r.approval_stage] || 0) + 1;
      }
    }

    // ---- Detail rows: items waiting for my approval + items returned to me ----
    const detailStages: ApprovalStage[] = [];
    if (reviewerTargetStage) detailStages.push(reviewerTargetStage);
    if (returnedStage) detailStages.push(returnedStage);

    const detail: Array<DetailRow & { kind: ItemKind }> = [];
    if (detailStages.length > 0) {
      const [recDet, docDet] = await Promise.all([
        fetchAllRecordsPaginated<DetailRow>(
          (from, to) =>
            scopedQuery(reader, "record", RECORD_DETAIL_COLS, { ...filters, stages: detailStages }, from, to),
          15000
        ),
        documentsMigrationRequired
          ? Promise.resolve({ data: [] as DetailRow[], error: null })
          : fetchAllRecordsPaginated<DetailRow>(
              (from, to) =>
                scopedQuery(reader, "document", DOC_DETAIL_COLS, { ...filters, stages: detailStages }, from, to),
              2000
            ),
      ]);
      if (!recDet.error) detail.push(...recDet.data.filter(inScope).map((r) => ({ ...r, kind: "record" as const })));
      if (!docDet.error) detail.push(...docDet.data.filter(inScope).map((r) => ({ ...r, kind: "document" as const })));
    }

    type Group = {
      groupKey: string;
      kind: ItemKind;
      mode: "review" | "returned";
      stage: ApprovalStage;
      categoryId: string;
      categoryName: string;
      moduleCode: string;
      departmentId: string | null;
      departmentCode: string;
      departmentName: string;
      cycleId: string;
      cycleName: string;
      submittedByName: string;
      submittedRole: string;
      latestAt: string;
      count: number;
      ids: string[];
      canReturnDown: boolean;
      returnDownLabel: string | null;
      message: string | null;
      messageByName: string | null;
      messageByRole: string | null;
      previewRows: Array<{
        id: string;
        label: string;
        submittedByName: string;
        submittedRole: string;
        updatedAt: string;
        message: string | null;
      }>;
    };

    const groups = new Map<string, Group>();
    const stageOwnerLabel: Partial<Record<ApprovalStage, string>> = {
      returned_faculty: "Faculty",
      returned_coordinator: "Coordinator",
      returned_hod: "HOD",
      returned_dean: "Dean",
    };

    for (const row of detail) {
      const mode: Group["mode"] = row.approval_stage === returnedStage ? "returned" : "review";
      if (mode === "review" && row.approval_stage !== reviewerTargetStage) continue;
      const cat = row.category_id ? catMap.get(row.category_id) : undefined;
      const dept = row.department_id ? deptMap.get(row.department_id) : null;
      const cyc = row.cycle_id ? cycleMap.get(row.cycle_id) : null;
      const submitter = row.submitted_by ? memberMap.get(row.submitted_by) : null;
      const submitterName = submitter?.full_name || "Portal Member";
      const submitterRole = row.submitted_role || submitter?.role || "faculty";
      const returner = row.approval_updated_by ? memberMap.get(row.approval_updated_by) : null;
      const at = row.approval_updated_at || row.updated_at || row.created_at || "";
      const downTarget = mode === "returned" ? resolveReturnStage(row.approval_stage, submitterRole, settings) : null;

      const label =
        row.kind === "document"
          ? `${row.name || "Document"}${row.note ? ` — ${row.note}` : ""}`
          : Object.entries(row.values || {})
              .filter(([, v]) => v !== "" && v !== null && v !== undefined)
              .slice(0, 4)
              .map(([k, v]) => `${k}: ${String(v)}`)
              .join(" · ") || "Row record";

      const groupKey = `${row.kind}::${mode}::${row.category_id || "-"}::${row.department_id || "INST"}::${row.cycle_id || "-"}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = {
          groupKey,
          kind: row.kind,
          mode,
          stage: row.approval_stage,
          categoryId: row.category_id || "",
          categoryName: cat?.name || row.category_id || "General documents",
          moduleCode: cat?.module || "DOC",
          departmentId: row.department_id,
          departmentCode: dept?.code || "INST",
          departmentName: dept?.name || "Institutional",
          cycleId: row.cycle_id || "",
          cycleName: cyc?.name || "Cycle",
          submittedByName: submitterName,
          submittedRole: submitterRole,
          latestAt: at,
          count: 0,
          ids: [],
          canReturnDown: false,
          returnDownLabel: null,
          message: null,
          messageByName: null,
          messageByRole: null,
          previewRows: [],
        };
        groups.set(groupKey, group);
      }
      group.count += 1;
      group.ids.push(row.id);
      if (downTarget) {
        group.canReturnDown = true;
        group.returnDownLabel = stageOwnerLabel[downTarget] || null;
      }
      if (at >= group.latestAt) {
        group.latestAt = at;
        if (mode === "returned") {
          group.message = row.rejection_reason || "Returned for correction";
          group.messageByName = returner?.full_name || null;
          group.messageByRole = returner ? roleLevelLabel(returner.role) : null;
        }
      }
      if (group.previewRows.length < 10) {
        group.previewRows.push({
          id: row.id,
          label,
          submittedByName: submitterName,
          submittedRole: submitterRole,
          updatedAt: at,
          message: mode === "returned" ? row.rejection_reason : null,
        });
      }
    }

    const all = Array.from(groups.values()).sort((a, b) => (a.latestAt < b.latestAt ? 1 : -1));

    return NextResponse.json(
      {
        ...base,
        documentsMigrationRequired,
        reviewGroups: all.filter((g) => g.mode === "review"),
        returnedGroups: all.filter((g) => g.mode === "returned"),
        pipelineCounts,
        documentCounts,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return fail("Unable to load approval pipeline status.", 500);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return fail("Cross-origin request denied", 403);
  }

  try {
    const {
      client: userClient,
      membership: rawMembership,
      backendConfigured,
      error,
    } = await identity();
    if (!userClient || !rawMembership) {
      return fail(error || "Sign in required", backendConfigured ? 401 : 503);
    }

    const membership = withAdminPowers(rawMembership);
    const rl = checkRateLimit(`pipeline-post:${membership.user_id}`, 80, 60_000);
    if (!rl.allowed) {
      return fail(`Rate limit exceeded. Try again in ${rl.retryAfterSec}s.`, 429);
    }

    const adminClient = getAdminSupabaseClient();
    if (!adminClient) {
      return fail("SUPABASE_SERVICE_ROLE_KEY is required for pipeline updates.", 503);
    }

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return fail("Invalid pipeline payload.");
    }

    // 1. Super Admin switches approval gates ON/OFF
    if (rawBody.action === "update-settings") {
      if (membership.role !== "super_admin") {
        return fail("Only Super Admin can configure approval pipeline gates.", 403);
      }
      const parsed = updateSettingsSchema.safeParse(rawBody);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message || "Invalid pipeline settings.");
      }

      const prevSettings = await loadPipelineSettings(adminClient, { forceFresh: true });
      const nextSettings: PipelineSettings = {
        coordinatorApproval: parsed.data.coordinatorApproval,
        hodApproval: parsed.data.hodApproval,
        deanApproval: parsed.data.deanApproval,
        superAdminApproval: parsed.data.superAdminApproval ?? prevSettings.superAdminApproval,
      };

      const saved = await savePipelineSettings(adminClient, membership.user_id, nextSettings);
      if (saved.error) {
        return fail(`Failed to save pipeline settings: ${saved.error}`, 500);
      }

      // Forward items waiting at any gate that was just switched OFF.
      const nowIso = new Date().toISOString();
      let promotedCount = 0;
      const checks: Array<{ disabled: boolean; stage: ApprovalStage }> = [
        { disabled: !nextSettings.coordinatorApproval, stage: "pending_coordinator" },
        { disabled: !nextSettings.hodApproval, stage: "pending_hod" },
        { disabled: !nextSettings.deanApproval, stage: "pending_dean" },
        { disabled: !nextSettings.superAdminApproval, stage: "pending_super_admin" },
      ];
      for (const chk of checks) {
        if (!chk.disabled) continue;
        const targetStage = resolveNextApprovalStage(chk.stage, nextSettings);
        if (!targetStage) continue;
        for (const kind of ["record", "document"] as const) {
          const updRes = await adminClient
            .from(TABLE[kind])
            .update({
              approval_stage: targetStage,
              approval_updated_at: nowIso,
              approval_updated_by: membership.user_id,
            })
            .eq("approval_stage", chk.stage)
            .is("deleted_at", null)
            .select("id");
          if (!updRes.error && updRes.data) promotedCount += updRes.data.length;
        }
      }

      await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        action: "pipeline.settings_updated",
        before_values: prevSettings as unknown as Record<string, unknown>,
        after_values: { ...saved.settings, promotedCount },
      });

      return NextResponse.json({ ok: true, settings: saved.settings, promotedCount });
    }

    // 2. Approve / return / resubmit / return further down
    const parsed = reviewSchema.safeParse(rawBody);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid approval request.");
    }
    const { action } = parsed.data;
    const reason = parsed.data.reason?.trim() || "";
    if ((action === "reject" || action === "return_down") && reason.length < 3) {
      return fail("Write a message (at least 3 characters) saying what needs to be corrected.");
    }

    const settings = await loadPipelineSettings(adminClient, { forceFresh: true });
    let expectedStage: ApprovalStage | null;
    if (action === "approve" || action === "reject") {
      expectedStage = getReviewerTargetStage(membership.role, settings);
      if (!expectedStage) {
        return fail(
          isReviewerGateDisabled(membership.role, settings)
            ? "Super Admin has switched OFF approval at your level (view-only)."
            : "Your role does not approve submissions.",
          403
        );
      }
    } else {
      expectedStage = returnedStageForRole(membership.role);
      if (!expectedStage) {
        return fail("Nothing can be returned to your role.", 403);
      }
    }

    let assignedSet: Set<string> | null = null;
    if (membership.role === "coordinator" || membership.role === "faculty") {
      const { data: assignRows } = await adminClient
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id);
      assignedSet = new Set((assignRows || []).map((a) => String(a.category_id)));
    }
    const deptScoped =
      membership.role === "department_admin" ||
      membership.role === "coordinator" ||
      membership.role === "faculty";

    const nowIso = new Date().toISOString();
    const summary: Array<{ kind: ItemKind; processed: number; toStages: ApprovalStage[] }> = [];
    let firstRow: { department_id: string | null; category_id: string | null } | null = null;

    for (const kind of ["record", "document"] as const) {
      const ids = Array.from(
        new Set(kind === "record" ? parsed.data.recordIds || [] : parsed.data.documentIds || [])
      );
      if (ids.length === 0) continue;

      const fetched: Array<{
        id: string;
        category_id: string | null;
        department_id: string | null;
        approval_stage: ApprovalStage;
        submitted_role: string | null;
      }> = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data: rows, error: rowErr } = await adminClient
          .from(TABLE[kind])
          .select("id,category_id,department_id,approval_stage,submitted_role")
          .in("id", ids.slice(i, i + 200))
          .is("deleted_at", null);
        if (rowErr) {
          if (isMissingPipelineColumn(rowErr.message)) {
            return fail(`Run the database migration ${MIGRATION_FILE} first.`, 503);
          }
          return fail(rowErr.message, 500);
        }
        if (rows) fetched.push(...(rows as typeof fetched));
      }

      const eligible = fetched.filter((row) => {
        if (row.approval_stage !== expectedStage) return false;
        if (deptScoped && (!membership.department_id || row.department_id !== membership.department_id)) {
          return false;
        }
        if (assignedSet && (!row.category_id || !assignedSet.has(row.category_id))) return false;
        return true;
      });

      // Work out where each item goes (it can depend on who submitted it).
      const byTarget = new Map<ApprovalStage, string[]>();
      for (const row of eligible) {
        let target: ApprovalStage | null = null;
        if (action === "approve") target = resolveNextApprovalStage(row.approval_stage, settings);
        else if (action === "reject" || action === "return_down")
          target = resolveReturnStage(row.approval_stage, row.submitted_role, settings);
        else target = resolveResubmitStage(row.submitted_role, settings);
        if (!target) continue;
        byTarget.set(target, [...(byTarget.get(target) || []), row.id]);
      }

      let processed = 0;
      for (const [target, targetIds] of byTarget) {
        for (let i = 0; i < targetIds.length; i += 200) {
          const { data: updated, error: updErr } = await adminClient
            .from(TABLE[kind])
            .update({
              approval_stage: target,
              rejection_reason: action === "reject" || action === "return_down" ? reason : null,
              approval_updated_at: nowIso,
              approval_updated_by: membership.user_id,
            })
            .in("id", targetIds.slice(i, i + 200))
            .eq("approval_stage", expectedStage)
            .is("deleted_at", null)
            .select("id");
          if (updErr) {
            if (isStageConstraintError(updErr.message)) {
              return fail(`Run the database migration ${MIGRATION_FILE} to enable this workflow.`, 503);
            }
            return fail(`Failed to update approval stage: ${updErr.message}`, 500);
          }
          processed += updated?.length || 0;
        }
      }

      if (processed > 0) {
        summary.push({ kind, processed, toStages: Array.from(byTarget.keys()) });
        firstRow = firstRow || eligible[0];
      }
    }

    const total = summary.reduce((s, x) => s + x.processed, 0);
    if (total === 0) {
      return fail(
        action === "return_down"
          ? "These items were submitted at your level, so there is nobody below to return them to. Fix and resubmit them instead."
          : "None of the selected items are waiting for you, or they are outside your department or assigned sheets.",
        403
      );
    }

    await adminClient.from("nirf_audit").insert({
      actor_id: membership.user_id,
      actor_role: membership.actualRole,
      department_id: firstRow?.department_id ?? null,
      category_id: firstRow?.category_id ?? null,
      action: `pipeline.${action}`,
      after_values: {
        fromStage: expectedStage,
        items: summary,
        ...(reason ? { reason } : {}),
      },
    });

    const toStages = Array.from(new Set(summary.flatMap((s) => s.toStages)));
    return NextResponse.json({
      ok: true,
      processed: total,
      fromStage: expectedStage,
      toStage: toStages[0],
      toStages,
    });
  } catch {
    return fail("Pipeline update failed.", 500);
  }
}
