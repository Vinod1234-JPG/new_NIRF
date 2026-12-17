import { NextResponse } from "next/server";
import { z } from "zod";
import {
  identity,
  readClientFor,
  sameOrigin,
  withAdminPowers,
} from "@/features/portal/server";
import {
  getAdminSupabaseClient,
  isCategoryAllocatedToMembership,
  loadCustomModulesSnapshot,
  resolveCategoryMetadata,
} from "@/features/portal/custom-modules-server";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  canCloseOrReopenQueryRole,
  canRaiseQueryRole,
  summarizeRecordForQuery,
  type PortalQuery,
} from "@/features/queries/types";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

const uuid = z.string().uuid();
const fail = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status });

const createSchema = z.object({
  action: z.literal("create"),
  categoryId: z.string().min(1).max(160),
  cycleId: z.string().uuid().optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  recordId: z.string().uuid().optional().nullable(),
  fieldKey: z.string().max(32).optional().nullable(),
  fieldLabel: z.string().max(180).optional().nullable(),
  assignedCoordinatorId: z.string().uuid().optional().nullable(),
  priority: z.enum(["normal", "urgent"]).optional().default("normal"),
  message: z.string().trim().min(3, "Enter a clear query note (at least 3 characters).").max(1500),
});

const transitionSchema = z.object({
  action: z.enum(["resolve", "reopen", "close"]),
  queryId: z.string().uuid(),
  reply: z.string().trim().max(1000).optional(),
  message: z.string().trim().min(3).max(1500).optional(),
});

function isMissingQueriesTable(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = String(err.message || "");
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    /nirf_queries/i.test(msg) && /does not exist|schema cache|not find/i.test(msg)
  );
}

const QUERY_COLUMNS =
  "id,module_code,category_id,category_name,cycle_id,department_id,record_id,field_key,field_label,row_summary,assigned_coordinator_id,created_by,created_by_name,created_by_role,message,priority,status,coordinator_reply,resolved_by,resolved_by_name,resolved_at,closed_by,closed_by_name,closed_at,created_at,updated_at";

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
    const client = adminClient || readClientFor(rawMembership, userClient, adminClient);

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") || "";
    const departmentParam = url.searchParams.get("department") || null;
    const cycleParam = url.searchParams.get("cycle") || null;
    const categoryParam = url.searchParams.get("category") || null;
    const moduleParam = (url.searchParams.get("module") || "").trim().toUpperCase() || null;
    const recordParam = url.searchParams.get("record") || null;
    const limit = Math.max(10, Math.min(300, Number(url.searchParams.get("limit")) || 200));

    if (
      (departmentParam && !uuid.safeParse(departmentParam).success) ||
      (cycleParam && !uuid.safeParse(cycleParam).success) ||
      (recordParam && !uuid.safeParse(recordParam).success)
    ) {
      return fail("Invalid filter parameter.");
    }

    if (membership.role === "developer") {
      return NextResponse.json({ queries: [], migrationRequired: false });
    }

    const isDeptScoped =
      membership.role === "department_admin" ||
      membership.role === "coordinator" ||
      membership.role === "faculty";
    if (isDeptScoped && !membership.department_id) {
      return NextResponse.json({ queries: [], migrationRequired: false });
    }

    let coordinatorAssignedCatIds: string[] = [];
    if (membership.role === "coordinator" || membership.role === "faculty") {
      const { data: assignRows } = await client
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id);
      coordinatorAssignedCatIds = (assignRows || []).map((r) => String(r.category_id));
    }

    let query = client
      .from("nirf_queries")
      .select(QUERY_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (membership.role === "department_admin") {
      query = query.eq("department_id", membership.department_id);
    } else if (membership.role === "coordinator" || membership.role === "faculty") {
      query = query.eq("department_id", membership.department_id);
      if (coordinatorAssignedCatIds.length > 0) {
        query = query.or(
          `assigned_coordinator_id.eq.${membership.user_id},category_id.in.(${coordinatorAssignedCatIds
            .map((id) => `"${id.replace(/"/g, "")}"`)
            .join(",")})`
        );
      } else {
        query = query.eq("assigned_coordinator_id", membership.user_id);
      }
    } else if (departmentParam) {
      query = query.eq("department_id", departmentParam);
    }

    if (["open", "resolved", "closed"].includes(statusParam)) {
      query = query.eq("status", statusParam);
    }
    if (cycleParam) query = query.eq("cycle_id", cycleParam);
    if (categoryParam) query = query.eq("category_id", categoryParam);
    if (moduleParam) query = query.eq("module_code", moduleParam);
    if (recordParam) query = query.eq("record_id", recordParam);

    const res = await query;
    if (res.error) {
      if (isMissingQueriesTable(res.error)) {
        return NextResponse.json(
          { queries: [], migrationRequired: true },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
      return fail("Queries could not be loaded.", 503);
    }

    const queries = ((res.data || []) as PortalQuery[]).sort((a, b) => {
      const rank = (s: string) => (s === "open" ? 0 : s === "resolved" ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      if (rDiff !== 0) return rDiff;
      if (a.priority !== b.priority) return a.priority === "urgent" ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });

    return NextResponse.json(
      { queries, migrationRequired: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return fail("Unable to load queries right now.", 503);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return fail("Cross-origin write denied", 403);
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
    const adminClient = getAdminSupabaseClient();
    if (!adminClient) {
      return fail("SUPABASE_SERVICE_ROLE_KEY is required on the server for queries.", 503);
    }

    const rl = checkRateLimit(`queries:${membership.user_id}`, 90, 60_000);
    if (!rl.allowed) {
      return fail(`Rate limit exceeded. Try again in ${rl.retryAfterSec}s.`, 429);
    }

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return fail("Invalid query request.");
    }

    if (rawBody.action === "create") {
      if (!canRaiseQueryRole(membership.actualRole)) {
        return fail("Only Super Admin, Dean, or Department HOD can raise queries.", 403);
      }

      const parsed = createSchema.safeParse(rawBody);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message || "Invalid query payload.");
      }

      const {
        categoryId,
        cycleId,
        departmentId: requestedDeptId,
        recordId,
        fieldKey,
        fieldLabel,
        assignedCoordinatorId,
        priority,
        message,
      } = parsed.data;

      const resolvedCategory = await resolveCategoryMetadata(adminClient, categoryId);
      if (!resolvedCategory) {
        return fail("Unknown worksheet category.", 404);
      }
      if (!(await isCategoryAllocatedToMembership(adminClient, resolvedCategory, membership))) {
        return fail("This Excel module is not allocated to your department.", 403);
      }

      let effectiveDeptId: string | null =
        membership.role === "department_admin"
          ? membership.department_id
          : requestedDeptId || null;
      let effectiveCycleId: string | null = cycleId || null;
      let rowSummary = "";

      if (recordId) {
        const { data: recRow, error: recErr } = await adminClient
          .from("nirf_records")
          .select("id,category_id,cycle_id,department_id,values,source_row,deleted_at")
          .eq("id", recordId)
          .maybeSingle();

        if (recErr || !recRow || recRow.deleted_at) {
          return fail("Selected record is no longer active.", 404);
        }
        if (recRow.category_id !== resolvedCategory.id) {
          return fail("Record does not belong to the selected worksheet.", 400);
        }
        if (
          membership.role === "department_admin" &&
          recRow.department_id !== membership.department_id
        ) {
          return fail("Cross-department query denied.", 403);
        }
        effectiveDeptId = recRow.department_id || effectiveDeptId;
        effectiveCycleId = recRow.cycle_id || effectiveCycleId;
        rowSummary = summarizeRecordForQuery(
          {
            values: (recRow.values || {}) as Record<string, string | number>,
            source_row: recRow.source_row,
          },
          resolvedCategory.fields
        );
      } else {
        if (!effectiveDeptId) {
          const snapshot = await loadCustomModulesSnapshot(adminClient);
          const mod = snapshot.modules.find((m) => m.code === resolvedCategory.module);
          if (mod?.departmentIds && mod.departmentIds.length === 1) {
            effectiveDeptId = mod.departmentIds[0];
          }
        }
        rowSummary = `Entire Worksheet (${resolvedCategory.name})`;
      }

      if (!effectiveDeptId && resolvedCategory.scope === "verified-department-and-category-assignment") {
        return fail("Select the owning department before raising this query.", 400);
      }

      // Resolve field label cleanly from schema if fieldKey provided
      let resolvedFieldKey: string | null = fieldKey?.trim() || null;
      let resolvedFieldLabel: string | null = fieldLabel?.trim() || null;
      if (resolvedFieldKey) {
        const matchedField = resolvedCategory.fields.find((f) => f.key === resolvedFieldKey);
        if (matchedField) {
          resolvedFieldLabel = matchedField.label;
        } else {
          resolvedFieldKey = null;
          resolvedFieldLabel = null;
        }
      }

      // Validate or auto-resolve the target coordinator in that department
      let targetCoordinatorId: string | null = assignedCoordinatorId || null;
      if (targetCoordinatorId) {
        const { data: coordMem } = await adminClient
          .from("nirf_memberships")
          .select("user_id,role,department_id,is_active")
          .eq("user_id", targetCoordinatorId)
          .maybeSingle();
        if (
          !coordMem ||
          !coordMem.is_active ||
          !["coordinator", "faculty"].includes(coordMem.role) ||
          (effectiveDeptId && coordMem.department_id !== effectiveDeptId)
        ) {
          return fail("Selected assignee is invalid for this department.", 400);
        }
      } else if (effectiveDeptId) {
        const [{ data: deptStaff }, { data: sheetAssigns }] = await Promise.all([
          adminClient
            .from("nirf_memberships")
            .select("user_id,role")
            .eq("department_id", effectiveDeptId)
            .in("role", ["coordinator", "faculty"])
            .eq("is_active", true),
          adminClient
            .from("nirf_assignments")
            .select("user_id")
            .eq("category_id", resolvedCategory.id),
        ]);
        const assignedSet = new Set((sheetAssigns || []).map((a) => String(a.user_id)));
        const activeCoordIds = (deptStaff || [])
          .filter((s) => s.role === "coordinator")
          .map((c) => String(c.user_id));
        const activeFacultyIds = (deptStaff || [])
          .filter((s) => s.role === "faculty")
          .map((c) => String(c.user_id));
        const assignedCoord = activeCoordIds.find((uid) => assignedSet.has(uid));
        const assignedFaculty = activeFacultyIds.find((uid) => assignedSet.has(uid));
        targetCoordinatorId =
          assignedCoord ||
          assignedFaculty ||
          (activeCoordIds.length === 1 ? activeCoordIds[0] : null);
      }

      const nowIso = new Date().toISOString();
      const { data: inserted, error: insErr } = await adminClient
        .from("nirf_queries")
        .insert({
          module_code: resolvedCategory.module,
          category_id: resolvedCategory.id,
          category_name: resolvedCategory.name,
          cycle_id: effectiveCycleId,
          department_id: effectiveDeptId,
          record_id: recordId || null,
          field_key: resolvedFieldKey,
          field_label: resolvedFieldLabel,
          row_summary: rowSummary,
          assigned_coordinator_id: targetCoordinatorId,
          created_by: membership.user_id,
          created_by_name: membership.full_name,
          created_by_role: membership.actualRole,
          message,
          priority,
          status: "open",
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select(QUERY_COLUMNS)
        .single();

      if (insErr) {
        if (isMissingQueriesTable(insErr)) {
          return fail(
            "Queries table is not initialized yet. Run supabase/migrations/20261217000009_nirf_queries.sql in Supabase SQL Editor.",
            503
          );
        }
        return fail(`Unable to create query: ${insErr.message}`, 500);
      }

      await adminClient
        .from("nirf_audit")
        .insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: effectiveDeptId,
          category_id: resolvedCategory.id,
          record_id: recordId || null,
          action: "query.created",
          after_values: {
            query_id: inserted.id,
            field_label: resolvedFieldLabel,
            priority,
            assigned_coordinator_id: targetCoordinatorId,
          },
        })
        .then(
          () => undefined,
          () => undefined
        );

      return NextResponse.json({ query: inserted });
    }

    const transParsed = transitionSchema.safeParse(rawBody);
    if (!transParsed.success) {
      return fail(transParsed.error.issues[0]?.message || "Invalid query update.");
    }

    const { action, queryId, reply, message: reopenMessage } = transParsed.data;
    const { data: existing, error: fetchErr } = await adminClient
      .from("nirf_queries")
      .select(QUERY_COLUMNS)
      .eq("id", queryId)
      .maybeSingle();

    if (fetchErr) {
      if (isMissingQueriesTable(fetchErr)) {
        return fail(
          "Queries table is not initialized yet. Run supabase/migrations/20261217000009_nirf_queries.sql in Supabase SQL Editor.",
          503
        );
      }
      return fail("Unable to verify query.", 503);
    }
    if (!existing) {
      return fail("Query not found.", 404);
    }

    const existingQuery = existing as PortalQuery;
    const nowIso = new Date().toISOString();

    if (action === "resolve") {
      if (membership.role === "coordinator" || membership.role === "faculty") {
        if (!membership.department_id || existingQuery.department_id !== membership.department_id) {
          return fail("Cross-department query resolution denied.", 403);
        }
        if (existingQuery.assigned_coordinator_id !== membership.user_id) {
          const { data: assignHit } = await adminClient
            .from("nirf_assignments")
            .select("category_id")
            .eq("user_id", membership.user_id)
            .eq("category_id", existingQuery.category_id)
            .maybeSingle();
          if (!assignHit) {
            return fail("This query is not assigned to your account.", 403);
          }
        }
      } else if (
        membership.role === "department_admin" &&
        existingQuery.department_id !== membership.department_id
      ) {
        return fail("Cross-department query resolution denied.", 403);
      } else if (!canRaiseQueryRole(membership.actualRole)) {
        return fail("Not authorized to resolve this query.", 403);
      }

      const { data: updated, error: updErr } = await adminClient
        .from("nirf_queries")
        .update({
          status: "resolved",
          coordinator_reply: reply?.trim() || existingQuery.coordinator_reply || "Updated and fixed.",
          resolved_by: membership.user_id,
          resolved_by_name: membership.full_name,
          resolved_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", queryId)
        .select(QUERY_COLUMNS)
        .single();

      if (updErr) return fail(`Unable to resolve query: ${updErr.message}`, 500);

      await adminClient
        .from("nirf_audit")
        .insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: existingQuery.department_id,
          category_id: existingQuery.category_id,
          record_id: existingQuery.record_id,
          action: "query.resolved",
          after_values: { query_id: queryId, reply: updated.coordinator_reply },
        })
        .then(
          () => undefined,
          () => undefined
        );

      return NextResponse.json({ query: updated });
    }

    // Reopen / Close restricted to Dean, Super Admin, and owning HOD
    if (!canCloseOrReopenQueryRole(membership.actualRole)) {
      return fail("Only Super Admin, Dean, or Department HOD can verify, reopen, or close queries.", 403);
    }
    if (
      membership.role === "department_admin" &&
      existingQuery.department_id !== membership.department_id
    ) {
      return fail("Cross-department query action denied.", 403);
    }

    if (action === "close") {
      const { data: updated, error: updErr } = await adminClient
        .from("nirf_queries")
        .update({
          status: "closed",
          closed_by: membership.user_id,
          closed_by_name: membership.full_name,
          closed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", queryId)
        .select(QUERY_COLUMNS)
        .single();

      if (updErr) return fail(`Unable to close query: ${updErr.message}`, 500);

      await adminClient
        .from("nirf_audit")
        .insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: existingQuery.department_id,
          category_id: existingQuery.category_id,
          record_id: existingQuery.record_id,
          action: "query.closed",
          after_values: { query_id: queryId },
        })
        .then(
          () => undefined,
          () => undefined
        );

      return NextResponse.json({ query: updated });
    }

    // action === "reopen"
    const { data: updated, error: updErr } = await adminClient
      .from("nirf_queries")
      .update({
        status: "open",
        message: reopenMessage ? reopenMessage : existingQuery.message,
        closed_by: null,
        closed_by_name: null,
        closed_at: null,
        updated_at: nowIso,
      })
      .eq("id", queryId)
      .select(QUERY_COLUMNS)
      .single();

    if (updErr) return fail(`Unable to reopen query: ${updErr.message}`, 500);

    await adminClient
      .from("nirf_audit")
      .insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        department_id: existingQuery.department_id,
        category_id: existingQuery.category_id,
        record_id: existingQuery.record_id,
        action: "query.reopened",
        after_values: { query_id: queryId },
      })
      .then(
        () => undefined,
        () => undefined
      );

    return NextResponse.json({ query: updated });
  } catch {
    return fail("Unable to save query update.", 503);
  }
}
