import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, sameOrigin, withAdminPowers } from "@/features/portal/server";
import {
  fetchAllRecordsPaginated,
  getAdminSupabaseClient,
  loadCustomModulesSnapshot,
  loadPipelineSettings,
  savePipelineSettings,
} from "@/features/portal/custom-modules-server";
import {
  type ApprovalStage,
  type PipelineSettings,
  getReviewerTargetStage,
  getVisibleApprovalStagesForRole,
  isReviewerGateDisabled,
  resolveNextApprovalStage,
} from "@/features/portal/pipeline";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

const uuid = z.string().uuid();
const fail = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status });

const updateSettingsSchema = z.object({
  action: z.literal("update-settings"),
  coordinatorApproval: z.boolean(),
  hodApproval: z.boolean(),
  deanApproval: z.boolean(),
});

const reviewSchema = z.object({
  action: z.enum(["approve", "reject"]),
  recordIds: z.array(z.string().uuid()).min(1).max(5000),
  reason: z.string().trim().max(500).optional(),
});

function isMissingPipelineColumn(msg?: string | null): boolean {
  if (!msg) return false;
  return /approval_stage|submitted_by|submitted_role|rejection_reason/i.test(msg);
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
    const reader = adminClient || userClient;
    const url = new URL(request.url);
    const cycle = url.searchParams.get("cycle") || null;
    const reqDept = url.searchParams.get("department") || null;

    if ((cycle && !uuid.safeParse(cycle).success) || (reqDept && !uuid.safeParse(reqDept).success)) {
      return fail("Invalid cycle or department filter");
    }

    const settings = await loadPipelineSettings(reader, { forceFresh: true });
    const reviewerTargetStage = getReviewerTargetStage(membership.role, settings);
    const viewOnly = isReviewerGateDisabled(membership.role, settings);

    const isDeptScopedRole =
      membership.role === "department_admin" ||
      membership.role === "coordinator" ||
      membership.role === "faculty";
    if (isDeptScopedRole && !membership.department_id) {
      return NextResponse.json({
        settings,
        reviewerTargetStage,
        viewOnly,
        migrationRequired: false,
        pendingGroups: [],
        returnedRows: [],
        pipelineCounts: {
          pending_coordinator: 0,
          pending_hod: 0,
          pending_dean: 0,
          approved: 0,
          rejected: 0,
        },
      });
    }

    const effectiveDept = isDeptScopedRole ? membership.department_id : reqDept;

    const [snapshot, deptRes, cycleRes, memberRes, assignRes] = await Promise.all([
      loadCustomModulesSnapshot(reader),
      reader.from("nirf_departments").select("id,code,name"),
      reader.from("nirf_cycles").select("id,name,year"),
      reader.from("nirf_memberships").select("user_id,full_name,role"),
      membership.role === "coordinator" || membership.role === "faculty"
        ? reader
            .from("nirf_assignments")
            .select("category_id")
            .eq("user_id", membership.user_id)
        : Promise.resolve({ data: [] as Array<{ category_id: string }> }),
    ]);

    const catMap = new Map(snapshot.categories.map((c) => [c.id, c]));
    const deptMap = new Map(
      ((deptRes.data || []) as Array<{ id: string; code: string; name: string }>).map((d) => [
        d.id,
        d,
      ])
    );
    const cycleMap = new Map(
      ((cycleRes.data || []) as Array<{ id: string; name: string; year: number }>).map((c) => [
        c.id,
        c,
      ])
    );
    const memberMap = new Map(
      ((memberRes.data || []) as Array<{ user_id: string; full_name: string; role: string }>).map(
        (m) => [m.user_id, m]
      )
    );
    const assignedCatSet =
      membership.role === "coordinator" || membership.role === "faculty"
        ? new Set((assignRes.data || []).map((a) => String(a.category_id)))
        : null;

    if (assignedCatSet && assignedCatSet.size === 0) {
      return NextResponse.json({
        settings,
        reviewerTargetStage,
        viewOnly,
        migrationRequired: false,
        pendingGroups: [],
        returnedRows: [],
        pipelineCounts: {
          pending_coordinator: 0,
          pending_hod: 0,
          pending_dean: 0,
          approved: 0,
          rejected: 0,
        },
      });
    }

    const stagesRes = await fetchAllRecordsPaginated<{
      id: string;
      category_id: string;
      cycle_id: string;
      department_id: string | null;
      approval_stage: ApprovalStage;
    }>((from, to) => {
      let q = reader
        .from("nirf_records")
        .select("id,category_id,cycle_id,department_id,approval_stage")
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to);
      if (cycle) q = q.eq("cycle_id", cycle);
      if (effectiveDept) q = q.eq("department_id", effectiveDept);
      return q;
    }, 30000);

    if (stagesRes.error) {
      if (isMissingPipelineColumn(stagesRes.error)) {
        return NextResponse.json({
          settings,
          reviewerTargetStage,
          viewOnly,
          migrationRequired: true,
          pendingGroups: [],
          returnedRows: [],
          pipelineCounts: {
            pending_coordinator: 0,
            pending_hod: 0,
            pending_dean: 0,
            approved: 0,
            rejected: 0,
          },
        });
      }
      return fail(stagesRes.error, 503);
    }

    const pipelineCounts: Record<ApprovalStage, number> = {
      pending_coordinator: 0,
      pending_hod: 0,
      pending_dean: 0,
      approved: 0,
      rejected: 0,
    };

    const allowedStagesForSummary = new Set<ApprovalStage>(
      membership.role === "super_admin" || membership.role === "developer"
        ? ["pending_coordinator", "pending_hod", "pending_dean", "approved", "rejected"]
        : getVisibleApprovalStagesForRole(membership.role, { includeRejectedInSheet: true })
    );

    for (const r of stagesRes.data) {
      if (assignedCatSet && !assignedCatSet.has(r.category_id)) continue;
      if (!allowedStagesForSummary.has(r.approval_stage)) continue;
      pipelineCounts[r.approval_stage] = (pipelineCounts[r.approval_stage] || 0) + 1;
    }

    type DetailedPipelineRow = {
      id: string;
      category_id: string;
      cycle_id: string;
      department_id: string | null;
      values: Record<string, string | number>;
      approval_stage: ApprovalStage;
      submitted_by: string | null;
      submitted_role: string | null;
      rejection_reason: string | null;
      approval_updated_at: string | null;
      updated_at: string;
    };

    const detailStagesToFetch: ApprovalStage[] = [];
    if (reviewerTargetStage) detailStagesToFetch.push(reviewerTargetStage);
    if (membership.role === "faculty" || membership.role === "coordinator" || membership.role === "department_admin") {
      detailStagesToFetch.push("rejected");
    }

    let detailedRows: DetailedPipelineRow[] = [];
    if (detailStagesToFetch.length > 0) {
      const detRes = await fetchAllRecordsPaginated<DetailedPipelineRow>((from, to) => {
        let q = reader
          .from("nirf_records")
          .select(
            "id,category_id,cycle_id,department_id,values,approval_stage,submitted_by,submitted_role,rejection_reason,approval_updated_at,updated_at"
          )
          .in("approval_stage", detailStagesToFetch)
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .range(from, to);
        if (cycle) q = q.eq("cycle_id", cycle);
        if (effectiveDept) q = q.eq("department_id", effectiveDept);
        return q;
      }, 15000);

      if (!detRes.error) {
        detailedRows = detRes.data.filter(
          (r) => !assignedCatSet || assignedCatSet.has(r.category_id)
        );
      }
    }

    const groupsMap = new Map<
      string,
      {
        groupKey: string;
        categoryId: string;
        categoryName: string;
        moduleCode: string;
        departmentId: string | null;
        departmentCode: string;
        departmentName: string;
        cycleId: string;
        cycleName: string;
        stage: ApprovalStage;
        submittedByName: string;
        submittedRole: string;
        latestAt: string;
        count: number;
        recordIds: string[];
        previewRows: Array<{
          id: string;
          values: Record<string, string | number>;
          submittedByName: string;
          submittedRole: string;
          updatedAt: string;
        }>;
      }
    >();

    const returnedRows: Array<{
      id: string;
      categoryId: string;
      categoryName: string;
      moduleCode: string;
      departmentCode: string;
      cycleId: string;
      rejectionReason: string;
      updatedAt: string;
      values: Record<string, string | number>;
    }> = [];

    for (const row of detailedRows) {
      const cat = catMap.get(row.category_id);
      const dept = row.department_id ? deptMap.get(row.department_id) : null;
      const cyc = cycleMap.get(row.cycle_id);
      const submitter = row.submitted_by ? memberMap.get(row.submitted_by) : null;
      const submitterName = submitter?.full_name || "Portal Member";
      const submitterRole = row.submitted_role || submitter?.role || "staff";

      if (row.approval_stage === "rejected") {
        returnedRows.push({
          id: row.id,
          categoryId: row.category_id,
          categoryName: cat?.name || row.category_id,
          moduleCode: cat?.module || "MOD",
          departmentCode: dept?.code || "INST",
          cycleId: row.cycle_id,
          rejectionReason: row.rejection_reason || "Returned for revision",
          updatedAt: row.approval_updated_at || row.updated_at,
          values: row.values || {},
        });
        continue;
      }

      if (!reviewerTargetStage || row.approval_stage !== reviewerTargetStage) continue;

      const groupKey = `${row.category_id}::${row.department_id || "INST"}::${row.cycle_id}`;
      let group = groupsMap.get(groupKey);
      if (!group) {
        group = {
          groupKey,
          categoryId: row.category_id,
          categoryName: cat?.name || row.category_id,
          moduleCode: cat?.module || "MOD",
          departmentId: row.department_id,
          departmentCode: dept?.code || "INST",
          departmentName: dept?.name || "Institutional",
          cycleId: row.cycle_id,
          cycleName: cyc?.name || "Cycle",
          stage: row.approval_stage,
          submittedByName: submitterName,
          submittedRole: submitterRole,
          latestAt: row.approval_updated_at || row.updated_at,
          count: 0,
          recordIds: [],
          previewRows: [],
        };
        groupsMap.set(groupKey, group);
      }
      group.count += 1;
      group.recordIds.push(row.id);
      if ((row.approval_updated_at || row.updated_at) > group.latestAt) {
        group.latestAt = row.approval_updated_at || row.updated_at;
      }
      if (group.previewRows.length < 10) {
        group.previewRows.push({
          id: row.id,
          values: row.values || {},
          submittedByName: submitterName,
          submittedRole: submitterRole,
          updatedAt: row.approval_updated_at || row.updated_at,
        });
      }
    }

    return NextResponse.json(
      {
        settings,
        reviewerTargetStage,
        viewOnly,
        migrationRequired: false,
        pendingGroups: Array.from(groupsMap.values()),
        returnedRows: returnedRows.slice(0, 60),
        pipelineCounts,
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

    // 1. Super Admin toggles ON/OFF pipeline stages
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
      };

      const saved = await savePipelineSettings(adminClient, membership.user_id, nextSettings);
      if (saved.error) {
        return fail(`Failed to save pipeline settings: ${saved.error}`, 500);
      }

      // Auto-advance rows sitting in any gate that Super Admin just toggled OFF
      const nowIso = new Date().toISOString();
      let promotedCount = 0;
      const checks: Array<{ disabled: boolean; stage: ApprovalStage }> = [
        { disabled: !nextSettings.coordinatorApproval, stage: "pending_coordinator" },
        { disabled: !nextSettings.hodApproval, stage: "pending_hod" },
        { disabled: !nextSettings.deanApproval, stage: "pending_dean" },
      ];
      for (const chk of checks) {
        if (!chk.disabled) continue;
        const targetStage = resolveNextApprovalStage(chk.stage, nextSettings);
        if (!targetStage) continue;
        const updRes = await adminClient
          .from("nirf_records")
          .update({
            approval_stage: targetStage,
            approval_updated_at: nowIso,
            approval_updated_by: membership.user_id,
          })
          .eq("approval_stage", chk.stage)
          .is("deleted_at", null)
          .select("id");
        if (!updRes.error && updRes.data) {
          promotedCount += updRes.data.length;
        }
      }

      await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        action: "pipeline.settings_updated",
        before_values: prevSettings as unknown as Record<string, unknown>,
        after_values: {
          ...saved.settings,
          promotedCount,
        },
      });

      return NextResponse.json({
        ok: true,
        settings: saved.settings,
        promotedCount,
      });
    }

    // 2. Approve or Reject pending rows at caller's active reviewer stage
    const reviewParsed = reviewSchema.safeParse(rawBody);
    if (!reviewParsed.success) {
      return fail(reviewParsed.error.issues[0]?.message || "Invalid approval request.");
    }

    if (!["coordinator", "department_admin", "dean"].includes(membership.role)) {
      return fail("Only Coordinator, HOD, or Dean can approve or return submitted data.", 403);
    }

    const settings = await loadPipelineSettings(adminClient, { forceFresh: true });
    const reviewerStage = getReviewerTargetStage(membership.role, settings);
    if (!reviewerStage) {
      return fail(
        "This approval stage is currently toggled OFF by Super Admin (View-Only mode).",
        403
      );
    }

    if (reviewParsed.data.action === "reject") {
      if (!reviewParsed.data.reason || reviewParsed.data.reason.trim().length < 3) {
        return fail("Provide a brief reason (at least 3 characters) when returning records.");
      }
    }

    const uniqueIds = Array.from(new Set(reviewParsed.data.recordIds));
    const fetchedRows: Array<{
      id: string;
      category_id: string;
      department_id: string | null;
      approval_stage: ApprovalStage;
    }> = [];

    for (let i = 0; i < uniqueIds.length; i += 200) {
      const idChunk = uniqueIds.slice(i, i + 200);
      const { data: rows, error: rowErr } = await adminClient
        .from("nirf_records")
        .select("id,category_id,department_id,approval_stage")
        .in("id", idChunk)
        .is("deleted_at", null);

      if (rowErr) {
        if (isMissingPipelineColumn(rowErr.message)) {
          return fail(
            "Run the approval pipeline SQL migration (20261217000012_approval_pipeline.sql) first.",
            503
          );
        }
        return fail(rowErr.message, 500);
      }
      if (rows) fetchedRows.push(...(rows as typeof fetchedRows));
    }

    if (fetchedRows.length === 0) {
      return fail("No matching pending records found.", 404);
    }

    let coordAssignedSet: Set<string> | null = null;
    if (membership.role === "coordinator") {
      const { data: assignRows } = await adminClient
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id);
      coordAssignedSet = new Set((assignRows || []).map((a) => String(a.category_id)));
    }

    const eligibleRows = fetchedRows.filter((row) => {
      if (row.approval_stage !== reviewerStage) return false;
      if (membership.role === "department_admin" || membership.role === "coordinator") {
        if (!membership.department_id || row.department_id !== membership.department_id) {
          return false;
        }
      }
      if (coordAssignedSet && !coordAssignedSet.has(row.category_id)) {
        return false;
      }
      return true;
    });

    if (eligibleRows.length === 0) {
      return fail(
        "None of the selected records are eligible for your approval stage or department scope.",
        403
      );
    }

    const nextStage: ApprovalStage =
      reviewParsed.data.action === "approve"
        ? resolveNextApprovalStage(reviewerStage, settings) || "approved"
        : "rejected";

    const nowIso = new Date().toISOString();
    const eligibleIds = eligibleRows.map((r) => r.id);
    for (let i = 0; i < eligibleIds.length; i += 200) {
      const idChunk = eligibleIds.slice(i, i + 200);
      const { error: updErr } = await adminClient
        .from("nirf_records")
        .update({
          approval_stage: nextStage,
          rejection_reason:
            reviewParsed.data.action === "reject"
              ? reviewParsed.data.reason?.trim() || "Returned for revision"
              : null,
          approval_updated_at: nowIso,
          approval_updated_by: membership.user_id,
        })
        .in("id", idChunk)
        .eq("approval_stage", reviewerStage)
        .is("deleted_at", null);

      if (updErr) {
        return fail(`Failed to update approval stage: ${updErr.message}`, 500);
      }
    }

    await adminClient.from("nirf_audit").insert({
      actor_id: membership.user_id,
      actor_role: membership.actualRole,
      department_id: eligibleRows[0].department_id,
      category_id: eligibleRows[0].category_id,
      action: reviewParsed.data.action === "approve" ? "pipeline.approved" : "pipeline.rejected",
      after_values: {
        count: eligibleIds.length,
        fromStage: reviewerStage,
        toStage: nextStage,
        ...(reviewParsed.data.reason ? { reason: reviewParsed.data.reason.trim() } : {}),
      },
    });

    return NextResponse.json({
      ok: true,
      processed: eligibleIds.length,
      fromStage: reviewerStage,
      toStage: nextStage,
    });
  } catch {
    return fail("Pipeline update failed.", 500);
  }
}
