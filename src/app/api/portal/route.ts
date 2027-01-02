import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, readClientFor, sameOrigin, withAdminPowers } from "@/features/portal/server";
import {
  canWrite,
  filterModulesAndCategoriesForDepartment,
  filterOverviewByVisibleCategories,
  recordSchema,
  sortRecordsSequentially,
} from "@/features/portal/model";
import { SafeExcelEvaluator } from "@/formula-engine/excel-evaluator";
import {
  deduplicatePortalRecords,
  fetchAllRecordsPaginated,
  filterSnapshotForMembership,
  getAdminSupabaseClient,
  hydrateMissingFormulaSpecs,
  isCategoryAllocatedToMembership,
  loadBrandingConfigRows,
  loadCustomModulesSnapshot,
  loadPipelineSettings,
  resolveCategoryMetadata,
  savePortalRecordServer,
  stripServerOnlyFormulaSpecs,
} from "@/features/portal/custom-modules-server";
import { fillSheetsForBrowser, isCalculationSheet } from "@/features/portal/calculation-sheets";
import { reportForVisibleSheets } from "@/features/portal/visible-results";
import { loadOfficialInputs, saveOfficialScore } from "@/features/portal/official-scores-server";
import { loadModuleTemplate } from "@/features/portal/module-template-server";
import { facultyHoldingSheets, sheetTakenMessage } from "@/features/portal/sheet-assignments-server";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import { loadActiveDepartments } from "@/features/portal/archive-server";
import {
  getVisibleApprovalStagesForRole,
  isReturnedStage,
  resolveInitialApprovalStage,
  resolveResubmitStage,
} from "@/features/portal/pipeline";
import { checkRateLimit } from "@/lib/rate-limit";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Membership, PortalModule, Category } from "@/features/portal/model";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const preferredRegion = "bom1";
const uuid = z.string().uuid();
const fail = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status });

async function fetchOverviewRows(params: {
  client: SupabaseClient;
  membership: Membership;
  customSnapshot: { modules: PortalModule[]; categories: Category[] };
  assignedIds?: string[];
  cycle: string | null;
  department: string | null;
}): Promise<{
  data: Array<{
    category_id: string;
    department_id: string | null;
    records: number;
    last_updated: string;
    source_only?: boolean;
  }>;
  error: boolean;
}> {
  const { client, membership, customSnapshot, assignedIds, cycle, department } = params;
  if (membership.role === "developer") return { data: [], error: false };

  const isDeptScopedRole =
    membership.role === "department_admin" ||
    membership.role === "coordinator" ||
    membership.role === "faculty";
  if (isDeptScopedRole && !membership.department_id) {
    return { data: [], error: false };
  }
  if (
    (membership.role === "coordinator" || membership.role === "faculty") &&
    (!assignedIds || assignedIds.length === 0)
  ) {
    return { data: [], error: false };
  }

  const effectiveDept = isDeptScopedRole ? membership.department_id : department;
  const scopedSnapshot = filterSnapshotForMembership(
    customSnapshot,
    membership,
    assignedIds
  );
  const adminDeptScoped =
    (membership.role === "super_admin" || membership.role === "dean") && effectiveDept
      ? filterModulesAndCategoriesForDepartment(
          scopedSnapshot.modules,
          scopedSnapshot.categories,
          effectiveDept
        )
      : scopedSnapshot;

  if (adminDeptScoped.categories.length === 0) {
    return { data: [], error: false };
  }

  // A calculation sheet may depend on sheets given to somebody else: their row counts are needed
  // to tell whether it is complete, and are marked so that they are not added to this person's totals.
  const visibleIds = new Set(adminDeptScoped.categories.map((c) => c.id));
  const sourceIds = new Set(
    adminDeptScoped.categories.flatMap((c) =>
      (fillSheetsForBrowser(c, customSnapshot.categories) || []).map((s) => s.id)
    )
  );
  const sourceOnly = customSnapshot.categories.filter((c) => sourceIds.has(c.id) && !visibleIds.has(c.id));

  const visibleStages = getVisibleApprovalStagesForRole(membership.role);
  const queryClient = getAdminSupabaseClient() || client;

  type OverviewRow = {
    category_id: string;
    department_id: string | null;
    records: number;
    last_updated: string;
  };

  let overviewRows: OverviewRow[] = [];
  const rpcByStage = await fetchAllRecordsPaginated<OverviewRow>(
    (from, to) =>
      queryClient
        .rpc("nirf_overview_by_stage", {
          p_cycle: cycle,
          p_department: effectiveDept,
          p_stages: visibleStages,
        })
        .range(from, to),
    10000
  );

  if (!rpcByStage.error) {
    overviewRows = rpcByStage.data;
  } else {
    const allowedCatIds = Array.from(
      new Set([...adminDeptScoped.categories, ...sourceOnly].map((c) => c.id))
    );
    const catChunks: string[][] = [];
    for (let i = 0; i < allowedCatIds.length; i += 60) {
      catChunks.push(allowedCatIds.slice(i, i + 60));
    }

    let stageFilterSupported = true;
    const chunkResults = await Promise.all(
      catChunks.map((catChunk) =>
        fetchAllRecordsPaginated<{
          category_id: string;
          department_id: string | null;
          updated_at: string;
        }>((from, to) => {
          let q = queryClient
            .from("nirf_records")
            .select("category_id,department_id,updated_at")
            .in("category_id", catChunk)
            .in("approval_stage", visibleStages)
            .is("deleted_at", null)
            .order("id", { ascending: true })
            .range(from, to);
          if (cycle) q = q.eq("cycle_id", cycle);
          if (effectiveDept) q = q.eq("department_id", effectiveDept);
          return q;
        }, 50000)
      )
    );

    if (chunkResults.some((r) => r.error && /approval_stage/i.test(r.error))) {
      stageFilterSupported = false;
    }

    if (!stageFilterSupported) {
      const legacyRpc = await fetchAllRecordsPaginated<OverviewRow>(
        (from, to) =>
          queryClient
            .rpc("nirf_overview", {
              p_cycle: cycle,
              p_department: effectiveDept,
            })
            .range(from, to),
        10000
      );
      if (legacyRpc.error) return { data: [], error: true };
      overviewRows = legacyRpc.data;
    } else if (chunkResults.some((r) => r.error)) {
      return { data: [], error: true };
    } else {
      const groupedMap = new Map<string, OverviewRow>();
      for (const chunkRes of chunkResults) {
        for (const r of chunkRes.data || []) {
          const key = `${r.category_id}::${r.department_id || "INST"}`;
          const cur = groupedMap.get(key);
          if (cur) {
            cur.records += 1;
            if (r.updated_at && r.updated_at > cur.last_updated) {
              cur.last_updated = r.updated_at;
            }
          } else {
            groupedMap.set(key, {
              category_id: r.category_id,
              department_id: r.department_id || null,
              records: 1,
              last_updated: r.updated_at || "",
            });
          }
        }
      }
      overviewRows = Array.from(groupedMap.values());
    }
  }

  return {
    data: [
      ...filterOverviewByVisibleCategories(overviewRows, adminDeptScoped.categories, effectiveDept),
      ...filterOverviewByVisibleCategories(overviewRows, sourceOnly, effectiveDept).map((row) => ({
        ...row,
        source_only: true,
      })),
    ],
    error: false,
  };
}

async function fetchAuditRows(params: {
  client: SupabaseClient;
  membership: Membership;
  page: number;
  cycle: string | null;
  department: string | null;
  includeCount?: boolean;
}): Promise<{
  data: Array<{
    id: number;
    actor_id: string;
    actor_role: string;
    department_id: string | null;
    category_id: string | null;
    record_id: string | null;
    action: string;
    created_at: string;
    revision: number | null;
  }>;
  total: number | null;
  error: boolean;
}> {
  const { client, membership, page, cycle, department, includeCount = false } = params;
  // The audit_read RLS policy calls nirf_role() for every row, which took ~8 s on ~21k rows.
  // Membership is already verified server-side, so read with the service role and apply the
  // same visibility rules as the policy explicitly (falls back to RLS when no service key).
  const adminReader = getAdminSupabaseClient();
  let query = (adminReader || client)
    .from("nirf_audit")
    .select(
      "id,actor_id,actor_role,department_id,category_id,record_id,action,created_at,revision",
      includeCount ? { count: "exact" } : undefined
    );
  if (adminReader) {
    if (membership.role === "developer") {
      query = query.eq("actor_role", "developer");
    } else if (membership.role === "department_admin") {
      if (!membership.department_id) return { data: [], total: 0, error: false };
      query = query.eq("department_id", membership.department_id);
    } else if (membership.role === "coordinator" || membership.role === "faculty") {
      if (!membership.department_id) return { data: [], total: 0, error: false };
      query = query
        .eq("actor_id", membership.user_id)
        .eq("department_id", membership.department_id);
    } else if (membership.role !== "super_admin" && membership.role !== "dean") {
      return { data: [], total: 0, error: false };
    }
  }
  if (department) query = query.eq("department_id", department);
  const result = await query
    .order("created_at", { ascending: false })
    .range(page * 20, page * 20 + 19);
  if (result.error) {
    return { data: [], total: 0, error: true };
  }
  let rows = (result.data || []) as Array<{
    id: number;
    actor_id: string;
    actor_role: string;
    department_id: string | null;
    category_id: string | null;
    record_id: string | null;
    action: string;
    created_at: string;
    revision: number | null;
  }>;
  if (cycle && rows.length > 0) {
    const recIds = Array.from(
      new Set(rows.map((r) => r.record_id).filter((id): id is string => Boolean(id)))
    );
    if (recIds.length > 0) {
      const cycleReader = getAdminSupabaseClient() || client;
      const { data: recCycles } = await cycleReader
        .from("nirf_records")
        .select("id,cycle_id")
        .in("id", recIds);
      if (recCycles) {
        const cycleByRecId = new Map(recCycles.map((rc) => [rc.id, rc.cycle_id]));
        rows = rows.filter(
          (r) => !r.record_id || cycleByRecId.get(r.record_id) === cycle
        );
      }
    }
  }
  return { data: rows, total: result.count, error: false };
}

async function fetchEvidenceRows(params: {
  client: SupabaseClient;
  membership: Membership;
  cycle: string | null;
  department: string | null;
}): Promise<{ data: Array<Record<string, unknown>>; error: boolean }> {
  const { client, membership, cycle, department } = params;
  if (membership.role === "developer") return { data: [], error: false };

  // Documents now carry their own scope and approval stage (migration 20261223000013).
  // Row-level security limits each role to documents that reached its approval level.
  {
    let query = client
      .from("nirf_evidence")
      .select(
        "id,record_id,name,storage_path,created_by,created_at,category_id,department_id,cycle_id,note,mime_type,size_bytes,approval_stage,rejection_reason"
      )
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200);
    if (cycle) query = query.eq("cycle_id", cycle);
    if (department) query = query.eq("department_id", department);
    const result = await query;
    if (!result.error) {
      return { data: (result.data || []) as Array<Record<string, unknown>>, error: false };
    }
    // Columns missing: the migration has not run yet, so fall back to the legacy query.
  }

  if (cycle || department) {
    let query = client
      .from("nirf_evidence")
      .select(
        "id,record_id,name,storage_path,created_by,created_at,nirf_records!inner(cycle_id,department_id,deleted_at)"
      )
      .is("nirf_records.deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    if (cycle) query = query.eq("nirf_records.cycle_id", cycle);
    if (department) query = query.eq("nirf_records.department_id", department);
    const result = await query;
    const rows = (result.data || []).map((row) => {
      const { nirf_records: _r, ...rest } = row as typeof row & { nirf_records?: unknown };
      void _r;
      return rest as Record<string, unknown>;
    });
    return result.error ? { data: [], error: true } : { data: rows, error: false };
  }

  const result = await client
    .from("nirf_evidence")
    .select("id,record_id,name,storage_path,created_by,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  return result.error
    ? { data: [], error: true }
    : { data: (result.data || []) as Array<Record<string, unknown>>, error: false };
}

async function fetchMembersRows(client: SupabaseClient, membership: Membership) {
  if (!["super_admin", "dean", "department_admin", "coordinator"].includes(membership.role)) {
    return { data: [], error: false };
  }
  const adminClient = getAdminSupabaseClient();
  if (adminClient) {
    const run = (columns: string) => {
      let query = adminClient
        .from("nirf_memberships")
        .select(columns)
        .neq("role", "developer")
        .order("full_name");
      if (membership.role === "department_admin") {
        query = query.eq("department_id", membership.department_id || "");
      } else if (membership.role === "coordinator") {
        query = query
          .eq("department_id", membership.department_id || "")
          .eq("role", "faculty");
      }
      return query as unknown as PromiseLike<{
        data: Array<{ user_id: string; full_name: string; role: string; department_id: string | null; is_active: boolean; created_by?: string | null }> | null;
        error: { message: string } | null;
      }>;
    };
    if ((membership.role === "department_admin" || membership.role === "coordinator") && !membership.department_id) {
      return { data: [], error: false };
    }
    // created_by exists only after migration 20261230000014; fall back to the old columns before that.
    let result = await run("user_id,full_name,role,department_id,is_active,created_by");
    if (result.error) result = await run("user_id,full_name,role,department_id,is_active");
    return result.error
      ? { data: [], error: true }
      : {
          data: (result.data || []).filter((m) => m.role !== "developer"),
          error: false,
        };
  }
  let fallbackQuery = client
    .from("nirf_memberships")
    .select("user_id,full_name,role,department_id,is_active")
    .neq("role", "developer")
    .order("full_name");
  if (membership.role === "department_admin") {
    if (!membership.department_id) return { data: [], error: false };
    fallbackQuery = fallbackQuery.eq("department_id", membership.department_id);
  } else if (membership.role === "coordinator") {
    if (!membership.department_id) return { data: [], error: false };
    fallbackQuery = fallbackQuery
      .eq("department_id", membership.department_id)
      .eq("role", "faculty");
  }
  const result = await fallbackQuery;
  return result.error
    ? { data: [], error: true }
    : {
        data: (result.data || []).filter((m) => m.role !== "developer"),
        error: false,
      };
}

export async function GET(request: Request) {
  try {
    const { client: userClient, user, membership: rawMembership, backendConfigured, error } =
      await identity();
    const url = new URL(request.url);
    const action = url.searchParams.get("action") || "session";

    if (action === "session") {
      return NextResponse.json(
        {
          membership: rawMembership,
          email: user?.email ?? null,
          backendConfigured,
          error,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!userClient || !rawMembership) {
      return fail(error || "Sign in required", backendConfigured ? 401 : 503);
    }
    const membership = withAdminPowers(rawMembership);
    const client = readClientFor(rawMembership, userClient, getAdminSupabaseClient());

    const cycle = url.searchParams.get("cycle") || null;
    const department = url.searchParams.get("department") || null;
    if (
      (cycle && !uuid.safeParse(cycle).success) ||
      (department && !uuid.safeParse(department).success)
    ) {
      return fail("Invalid filter");
    }

    if (action === "workspace") {
      const t0 = performance.now();
      const stageTimings: string[] = [];
      const timed = async <T,>(label: string, work: PromiseLike<T>): Promise<T> => {
        const s0 = performance.now();
        try {
          return await work;
        } finally {
          stageTimings.push(`${label};dur=${(performance.now() - s0).toFixed(1)}`);
        }
      };
      const explicitAll = url.searchParams.get("explicitAll") === "1";
      const isPrivilegedAdmin = ["super_admin", "dean", "department_admin"].includes(
        membership.role
      );

      const [departments, cycles, brandingRows, rawSnapshot, assignments, membersRes, pipelineSettings] =
        await Promise.all([
          timed("departments", loadActiveDepartments(client, "name")),
          timed(
            "cycles",
            client.from("nirf_cycles").select("id,name,year").order("year", { ascending: false })
          ),
          timed("branding", loadBrandingConfigRows(client, 10)),
          timed("modules", loadCustomModulesSnapshot(client, { maxAgeMs: 5_000 })),
          timed("assignments", client.from("nirf_assignments").select("user_id,category_id")),
          timed(
            "members",
            isPrivilegedAdmin || membership.role === "coordinator"
              ? fetchMembersRows(client, membership)
              : Promise.resolve({ data: [], error: false })
          ),
          timed("pipeline", loadPipelineSettings(client)),
        ]);

      if (departments.error || cycles.error || assignments.error) {
        return fail(
          "The portal database is not ready. Apply the dashboard migrations to your Supabase project.",
          503
        );
      }

      const loadedDepts = (departments.data || []) as Array<{ id: string; code: string; name: string }>;
      const loadedCycles = (cycles.data || []) as Array<{ id: string; name: string; year: number }>;

      const assignedIds =
        membership.role === "coordinator" || membership.role === "faculty"
          ? ((assignments.data || []) as Array<{ user_id: string; category_id: string }>)
              .filter((a) => a.user_id === membership.user_id)
              .map((a) => a.category_id)
          : undefined;

      const preFiltered = filterSnapshotForMembership(
        rawSnapshot,
        membership,
        assignedIds
      );
      const customSnapshot = preFiltered.categories.some((c) => c.formulaSpecs === undefined)
        ? await timed("hydrate", hydrateMissingFormulaSpecs(
            getAdminSupabaseClient(),
            membership.user_id,
            rawSnapshot,
            preFiltered.modules.map((m) => m.code)
          ))
        : rawSnapshot;

      const scopedSnapshot = filterSnapshotForMembership(
        customSnapshot,
        membership,
        assignedIds
      );

      const resolvedCycleId =
        cycle && loadedCycles.some((c) => c.id === cycle)
          ? cycle
          : explicitAll
          ? ""
          : loadedCycles[0]?.id || "";
      const resolvedDeptId = membership.department_id
        ? membership.department_id
        : department && loadedDepts.some((d) => d.id === department)
        ? department
        : "";

      const [ovRes, auditRes, evRes] = await Promise.all([
        timed("overview", fetchOverviewRows({
          client,
          membership,
          customSnapshot,
          assignedIds,
          cycle: resolvedCycleId || null,
          department: resolvedDeptId || null,
        })),
        timed("audit", fetchAuditRows({
          client,
          membership,
          page: 0,
          cycle: resolvedCycleId || null,
          department: resolvedDeptId || null,
        })),
        timed("evidence", fetchEvidenceRows({
          client,
          membership,
          cycle: resolvedCycleId || null,
          department: resolvedDeptId || null,
        })),
      ]);

      return NextResponse.json(
        {
          backendConfigured,
          membership: rawMembership,
          email: user?.email ?? null,
          departments: loadedDepts,
          cycles: loadedCycles,
          activeCycleId: resolvedCycleId,
          activeDepartmentId: resolvedDeptId,
          config: brandingRows[0] || null,
          configHistory: brandingRows,
          assignments: assignments.data || [],
          modules: scopedSnapshot.modules,
          categories: stripServerOnlyFormulaSpecs(scopedSnapshot.categories, customSnapshot.categories),
          overview: ovRes.data,
          auditLogs: auditRes.data,
          members: membersRes.data,
          evidence: evRes.data,
          pipelineSettings,
        },
        {
          headers: {
            "Cache-Control": "no-store",
            "Server-Timing": [
              ...stageTimings,
              `workspace;dur=${(performance.now() - t0).toFixed(1)}`,
            ].join(", "),
          },
        }
      );
    }

    if (action === "scoped_data") {
      const t0 = performance.now();
      const [customSnapshot, assignRes] = await Promise.all([
        loadCustomModulesSnapshot(client),
        membership.role === "coordinator" || membership.role === "faculty"
          ? client
              .from("nirf_assignments")
              .select("category_id")
              .eq("user_id", membership.user_id)
          : Promise.resolve({ data: [] as Array<{ category_id: string }> }),
      ]);
      const assignedIds =
        membership.role === "coordinator" || membership.role === "faculty"
          ? (assignRes.data || []).map((a) => a.category_id)
          : undefined;
      const effectiveDept =
        membership.department_id ? membership.department_id : department;

      const [ovRes, auditRes, evRes] = await Promise.all([
        fetchOverviewRows({
          client,
          membership,
          customSnapshot,
          assignedIds,
          cycle,
          department: effectiveDept,
        }),
        fetchAuditRows({
          client,
          membership,
          page: 0,
          cycle,
          department: effectiveDept,
        }),
        fetchEvidenceRows({
          client,
          membership,
          cycle,
          department: effectiveDept,
        }),
      ]);

      return NextResponse.json(
        {
          overview: ovRes.data,
          auditLogs: auditRes.data,
          evidence: evRes.data,
        },
        {
          headers: {
            "Cache-Control": "no-store",
            "Server-Timing": `scoped;dur=${(performance.now() - t0).toFixed(1)}`,
          },
        }
      );
    }

    if (action === "bootstrap") {
      const [departments, cycles, brandingRows, rawSnapshot, assignments] =
        await Promise.all([
          loadActiveDepartments(client, "name"),
          client
            .from("nirf_cycles")
            .select("id,name,year")
            .order("year", { ascending: false }),
          loadBrandingConfigRows(client, 10),
          loadCustomModulesSnapshot(client, { maxAgeMs: 0 }),
          client.from("nirf_assignments").select("user_id,category_id"),
        ]);

      if (departments.error || cycles.error || assignments.error) {
        return fail(
          "The portal database is not ready. Apply the dashboard migrations to your Supabase project.",
          503
        );
      }

      const assignedIds =
        membership.role === "coordinator" || membership.role === "faculty"
          ? ((assignments.data || []) as Array<{ user_id: string; category_id: string }>)
              .filter((a) => a.user_id === membership.user_id)
              .map((a) => a.category_id)
          : undefined;

      const preFiltered = filterSnapshotForMembership(
        rawSnapshot,
        membership,
        assignedIds
      );
      const customSnapshot = preFiltered.categories.some((c) => c.formulaSpecs === undefined)
        ? await hydrateMissingFormulaSpecs(
            getAdminSupabaseClient(),
            membership.user_id,
            rawSnapshot,
            preFiltered.modules.map((m) => m.code)
          )
        : rawSnapshot;

      const scopedSnapshot = filterSnapshotForMembership(
        customSnapshot,
        membership,
        assignedIds
      );

      return NextResponse.json({
        departments: departments.data,
        cycles: cycles.data,
        config: brandingRows[0] || null,
        configHistory: brandingRows,
        assignments: assignments.data,
        modules: scopedSnapshot.modules,
        categories: stripServerOnlyFormulaSpecs(scopedSnapshot.categories, customSnapshot.categories),
      });
    }

    if (action === "overview") {
      if (membership.role === "developer") {
        return NextResponse.json({ data: [] });
      }
      const [customSnapshot, assignRes] = await Promise.all([
        loadCustomModulesSnapshot(client),
        membership.role === "coordinator" || membership.role === "faculty"
          ? client
              .from("nirf_assignments")
              .select("category_id")
              .eq("user_id", membership.user_id)
          : Promise.resolve({ data: [] as Array<{ category_id: string }> }),
      ]);
      const assignedIds =
        membership.role === "coordinator" || membership.role === "faculty"
          ? (assignRes.data || []).map((a) => a.category_id)
          : undefined;
      const ovRes = await fetchOverviewRows({
        client,
        membership,
        customSnapshot,
        assignedIds,
        cycle,
        department,
      });
      if (ovRes.error) {
        return fail("Unable to load scoped analytics. Check database setup.", 503);
      }
      return NextResponse.json({ data: ovRes.data });
    }

    if (action === "module_eval" || action === "evaluate_all" || action === "results_workbook") {
      const wantsWorkbook = action === "results_workbook";
      if (wantsWorkbook && membership.role !== "faculty") {
        return fail("This download is for Faculty accounts.", 403);
      }
      if (membership.role === "developer") {
        return NextResponse.json({ reports: [] });
      }
      const isDeptScopedRole =
        membership.role === "department_admin" ||
        membership.role === "coordinator" ||
        membership.role === "faculty";
      if (isDeptScopedRole && !membership.department_id) {
        return NextResponse.json(action === "module_eval" ? { report: null } : { reports: [] });
      }
      const targetModuleCode = (url.searchParams.get("module") || "").trim().toUpperCase();
      const [customSnapshot, assignRes] = await Promise.all([
        loadCustomModulesSnapshot(client),
        membership.role === "coordinator" || membership.role === "faculty"
          ? client
              .from("nirf_assignments")
              .select("category_id")
              .eq("user_id", membership.user_id)
          : Promise.resolve({ data: [] as Array<{ category_id: string }> }),
      ]);
      const assignedIds =
        membership.role === "coordinator" || membership.role === "faculty"
          ? (assignRes.data || []).map((a) => a.category_id)
          : undefined;
      if (
        (membership.role === "coordinator" || membership.role === "faculty") &&
        (!assignedIds || assignedIds.length === 0)
      ) {
        if (wantsWorkbook) return fail("No sheets are unlocked for your account.", 403);
        return NextResponse.json(action === "module_eval" ? { report: null } : { reports: [] });
      }
      const scopedSnapshot = filterSnapshotForMembership(
        customSnapshot,
        membership,
        assignedIds
      );
      const effectiveDept = isDeptScopedRole ? membership.department_id : department;
      const adminDeptScoped =
        (membership.role === "super_admin" || membership.role === "dean") && effectiveDept
          ? filterModulesAndCategoriesForDepartment(
              scopedSnapshot.modules,
              scopedSnapshot.categories,
              effectiveDept
            )
          : scopedSnapshot;

      // Faculty and Coordinators see results worked out from the department's whole module, not only
      // from the sheets assigned to them.
      const assignedStaff = membership.role === "faculty" || membership.role === "coordinator";
      const evalCategories = assignedStaff
          ? filterSnapshotForMembership(customSnapshot, {
              role: "department_admin",
              department_id: membership.department_id,
            }).categories
          : adminDeptScoped.categories;

      const targetModules =
        wantsWorkbook || (action === "module_eval" && targetModuleCode)
          ? adminDeptScoped.modules.filter((m) => m.code === targetModuleCode)
          : adminDeptScoped.modules;
      if (wantsWorkbook && targetModules.length === 0) {
        return fail("This Excel module is not unlocked for your account.", 403);
      }
      const targetCatIds = evalCategories
        .filter(
          (c) =>
            c.view !== "guidance" &&
            (!isDeptScopedRole ||
              c.scope === "verified-department-and-category-assignment") &&
            targetModules.some((m) => m.code === c.module)
        )
        .map((c) => c.id);

      const visibleEvalStages = getVisibleApprovalStagesForRole(membership.role);
      const queryClient = getAdminSupabaseClient() || client;
      const recordsByCat: Record<string, Array<Record<string, string | number>>> = {};
      if (targetCatIds.length > 0) {
        const chunks: string[][] = [];
        for (let i = 0; i < targetCatIds.length; i += 40) {
          chunks.push(targetCatIds.slice(i, i + 40));
        }

        let chunkResults = await Promise.all(
          chunks.map((catChunk) =>
            fetchAllRecordsPaginated(
              (from, to) => {
                let recQuery = queryClient
                  .from("nirf_records")
                  .select("id,category_id,department_id,values,source_row,created_at")
                  .in("category_id", catChunk)
                  .in("approval_stage", visibleEvalStages)
                  .is("deleted_at", null)
                  .order("created_at", { ascending: true })
                  .order("id", { ascending: true })
                  .range(from, to);
                if (cycle) recQuery = recQuery.eq("cycle_id", cycle);
                if (effectiveDept) recQuery = recQuery.eq("department_id", effectiveDept);
                return recQuery;
              },
              50000
            )
          )
        );
        if (chunkResults.some((r) => r.error && /approval_stage/i.test(r.error))) {
          chunkResults = await Promise.all(
            chunks.map((catChunk) =>
              fetchAllRecordsPaginated(
                (from, to) => {
                  let recQuery = queryClient
                    .from("nirf_records")
                    .select("id,category_id,department_id,values,source_row,created_at")
                    .in("category_id", catChunk)
                    .is("deleted_at", null)
                    .order("created_at", { ascending: true })
                    .order("id", { ascending: true })
                    .range(from, to);
                  if (cycle) recQuery = recQuery.eq("cycle_id", cycle);
                  if (effectiveDept) recQuery = recQuery.eq("department_id", effectiveDept);
                  return recQuery;
                },
                50000
              )
            )
          );
        }

        const allRecs: Array<{
          id: string;
          category_id: string;
          department_id: string | null;
          values: Record<string, string | number>;
          source_row: number | null;
          created_at?: string;
        }> = [];
        for (const recRes of chunkResults) {
          if (recRes.error) {
            return fail("Unable to load module records for formula evaluation.", 503);
          }
          allRecs.push(...(recRes.data as typeof allRecs));
        }

        const grouped: Record<
          string,
          Array<{ id: string; department_id: string | null; values: Record<string, string | number>; source_row: number | null; created_at?: string }>
        > = {};
        for (const r of allRecs) {
          const catKey = String(r.category_id || "");
          if (!grouped[catKey]) grouped[catKey] = [];
          const vals = r.values;
          if (vals && typeof vals === "object") {
            grouped[catKey].push(r);
          }
        }
        for (const cat of evalCategories) {
          const rows = grouped[cat.id];
          if (rows && rows.length > 0) {
            recordsByCat[cat.id] = sortRecordsSequentially(rows, cat.fields).map((r) => ({
              ...r.values,
              // Two departments can both have an Excel row 5: the formulas need to tell them apart.
              __department: r.department_id || "",
              ...(typeof r.source_row === "number" ? { __sourceRow: r.source_row } : {}),
            }));
          }
        }
      }

      const visibleIds = new Set(adminDeptScoped.categories.map((c) => c.id));
      const reports = targetModules.map((mod) => {
        const moduleCats = evalCategories.filter((c) => c.module === mod.code);
        const report = SafeExcelEvaluator.evaluateModule(mod.code, moduleCats, recordsByCat);
        return assignedStaff ? reportForVisibleSheets(report, visibleIds) : report;
      });

      if (wantsWorkbook) {
        const mod = targetModules[0];
        const resultSheets = evalCategories.filter((c) => c.module === mod.code && isCalculationSheet(c));
        if (resultSheets.length === 0) return fail("This module has no calculated sheets.", 404);
        const [template, deptRes] = await Promise.all([
          loadModuleTemplate(mod),
          client.from("nirf_departments").select("code").eq("id", membership.department_id!).maybeSingle(),
        ]);
        const buffer = await ExcelEngine.exportResultsWorkbook(
          template,
          resultSheets,
          reports[0].formulaResults,
          recordsByCat
        );
        const deptCode = (deptRes.data as { code?: string } | null)?.code;
        await getAdminSupabaseClient()
          ?.from("nirf_audit")
          .insert({
            actor_id: membership.user_id,
            actor_role: membership.actualRole,
            department_id: membership.department_id,
            category_id: resultSheets[0].id,
            action: "workbook.exported",
          })
          .then(
            () => undefined,
            () => undefined
          );
        const fileName = `${deptCode ? `${deptCode}_` : ""}${mod.code}_Results.xlsx`.replace(/[^\w.-]+/g, "_");
        return new NextResponse(new Uint8Array(buffer), {
          headers: {
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="${fileName}"`,
            "Cache-Control": "no-store",
          },
        });
      }
      let officialInputs: Awaited<ReturnType<typeof loadOfficialInputs>> | undefined;
      let officialDepartment: string | null = null;
      if (action === "module_eval" && reports[0] && cycle && membership.role !== "faculty") {
        const mod = targetModules[0];
        // A module given to one department needs no choice of department.
        officialDepartment = effectiveDept || (mod.departmentIds?.length === 1 ? mod.departmentIds[0] : null);
        officialInputs = (
          await loadOfficialInputs({
            client: queryClient,
            role: membership.role,
            moduleCategories: evalCategories.filter(
              (c) => c.module === mod.code && c.scope === "verified-department-and-category-assignment"
            ),
            cycleId: cycle,
            departmentId: officialDepartment,
            canEdit: (id) => canWrite(membership.role) && (!assignedStaff || Boolean(assignedIds?.includes(id))),
          })
        ).filter((i) => visibleIds.has(i.showOnId));
      }
      return NextResponse.json(
        action === "module_eval"
          ? { report: reports[0] || null, officialInputs, officialDepartment }
          : { reports },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "records") {
      if (membership.role === "developer") {
        return fail("Developer has no default access to institutional records.", 403);
      }
      const isDeptScopedRole =
        membership.role === "department_admin" ||
        membership.role === "coordinator" ||
        membership.role === "faculty";
      if (isDeptScopedRole && !membership.department_id) {
        return fail("Your account is missing an owning department assignment.", 403);
      }
      const category = url.searchParams.get("category") || "";
      const resolvedCategory = await resolveCategoryMetadata(client, category);
      if (!resolvedCategory) return fail("Unknown category", 404);
      if (!(await isCategoryAllocatedToMembership(client, resolvedCategory, membership))) {
        return fail("This Excel module is not allocated to your department.", 403);
      }
      if (
        isDeptScopedRole &&
        resolvedCategory.scope !== "verified-department-and-category-assignment"
      ) {
        return fail("This worksheet is restricted to institutional oversight.", 403);
      }
      const effectiveDept = isDeptScopedRole ? membership.department_id : department;
      const page = Math.max(
        0,
        Math.min(10000, Number(url.searchParams.get("page")) || 0)
      );
      const rawPageSize = Number(url.searchParams.get("pageSize")) || 100;
      const pageSize = Math.max(20, Math.min(2000, rawPageSize));
      const search = (url.searchParams.get("search") || "").trim().slice(0, 120).toLowerCase();
      const isArchived = url.searchParams.get("archived") === "true";
      const locateRecordRaw = (url.searchParams.get("locateRecord") || "").trim();
      const locateRecordId = uuid.safeParse(locateRecordRaw).success ? locateRecordRaw : "";

      type RecordQueryRow = {
        id: string;
        category_id: string;
        cycle_id: string;
        department_id: string | null;
        values: Record<string, string | number>;
        revision: number;
        updated_at: string;
        source_row: number | null;
        created_at?: string;
        approval_stage?: string;
        submitted_role?: string | null;
        rejection_reason?: string | null;
        approval_updated_at?: string | null;
      };
      const visibleRecordStages = getVisibleApprovalStagesForRole(membership.role, {
        includeRejectedInSheet: true,
      });
      const queryClient = getAdminSupabaseClient() || client;
      let result = await fetchAllRecordsPaginated<RecordQueryRow>(
        (from, to) => {
          let query = queryClient
            .from("nirf_records")
            .select(
              "id,category_id,cycle_id,department_id,values,revision,updated_at,source_row,created_at,approval_stage,submitted_role,rejection_reason,approval_updated_at"
            )
            .eq("category_id", category)
            .in("approval_stage", visibleRecordStages);
          query = isArchived
            ? query.not("deleted_at", "is", null)
            : query.is("deleted_at", null);
          if (cycle) query = query.eq("cycle_id", cycle);
          if (effectiveDept) query = query.eq("department_id", effectiveDept);
          return query
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);
        },
        50000
      );
      if (result.error && /approval_stage|submitted_role|rejection_reason/i.test(result.error)) {
        result = await fetchAllRecordsPaginated<RecordQueryRow>(
          (from, to) => {
            let query = queryClient
              .from("nirf_records")
              .select(
                "id,category_id,cycle_id,department_id,values,revision,updated_at,source_row,created_at"
              )
              .eq("category_id", category);
            query = isArchived
              ? query.not("deleted_at", "is", null)
              : query.is("deleted_at", null);
            if (cycle) query = query.eq("cycle_id", cycle);
            if (effectiveDept) query = query.eq("department_id", effectiveDept);
            return query
              .order("created_at", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to);
          },
          50000
        );
      }
      if (result.error) {
        return fail("Records could not be loaded.", 503);
      }
      let rawRows = (result.data || []) as RecordQueryRow[];
      if (search) {
        rawRows = rawRows.filter((row) =>
          Object.values(row.values || {}).some((val) =>
            String(val ?? "").toLowerCase().includes(search)
          )
        );
      }
      const sortedRows = sortRecordsSequentially(rawRows, resolvedCategory.fields);
      let resolvedPage = page;
      if (locateRecordId && !search) {
        const hitIdx = sortedRows.findIndex((r) => r.id === locateRecordId);
        if (hitIdx >= 0) {
          resolvedPage = Math.floor(hitIdx / pageSize);
        }
      }
      const pageRows = sortedRows.slice(
        resolvedPage * pageSize,
        resolvedPage * pageSize + pageSize
      );
      return NextResponse.json(
        {
          data: pageRows,
          total: sortedRows.length,
          pageSize,
          resolvedPage,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "audit") {
      const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
      const effectiveDept = membership.department_id || department;
      const auditRes = await fetchAuditRows({
        client,
        membership,
        page,
        cycle,
        department: effectiveDept,
        includeCount: true,
      });
      return auditRes.error
        ? fail("Activity could not be loaded.", 503)
        : NextResponse.json({ data: auditRes.data, total: auditRes.total });
    }

    if (action === "evidence") {
      if (membership.role === "developer") {
        return fail("Developer cannot inspect institutional evidence.", 403);
      }
      const effectiveDept = membership.department_id || department;
      const evRes = await fetchEvidenceRows({
        client,
        membership,
        cycle,
        department: effectiveDept,
      });
      return evRes.error
        ? fail("Supporting evidence could not be loaded.", 503)
        : NextResponse.json({ data: evRes.data });
    }

    if (action === "members") {
      if (!["super_admin", "dean", "department_admin", "coordinator"].includes(membership.role)) {
        return fail("User administration is not permitted.", 403);
      }
      const memRes = await fetchMembersRows(client, membership);
      return memRes.error
        ? fail("Accounts could not be loaded.", 503)
        : NextResponse.json({ data: memRes.data });
    }

    if (action === "config-history") {
      if (membership.actualRole !== "developer") {
        return fail("Developer access required.", 403);
      }
      const rows = await loadBrandingConfigRows(client, 50);
      return NextResponse.json({ data: rows });
    }

    if (action === "distribution") {
      if (membership.role === "developer") {
        return fail("Developer cannot query record distributions.", 403);
      }
      const isDeptScopedRole =
        membership.role === "department_admin" ||
        membership.role === "coordinator" ||
        membership.role === "faculty";
      if (isDeptScopedRole && !membership.department_id) {
        return fail("Your account is missing an owning department assignment.", 403);
      }
      const categoryId = url.searchParams.get("category") || "";
      const category = await resolveCategoryMetadata(client, categoryId);
      if (category && !(await isCategoryAllocatedToMembership(client, category, membership))) {
        return fail("This Excel module is not allocated to your department.", 403);
      }
      if (
        category &&
        isDeptScopedRole &&
        category.scope !== "verified-department-and-category-assignment"
      ) {
        return fail("This worksheet is restricted to institutional oversight.", 403);
      }
      const effectiveDept = isDeptScopedRole ? membership.department_id : department;
      const field = url.searchParams.get("field") || "";
      if (
        !category ||
        !field ||
        !category.fields.some(
          (f) =>
            f.key === field &&
            !/name|contact|email|salary|usn|id|scholar/i.test(f.label)
        )
      ) {
        return fail("This field cannot be used as a distribution.");
      }
      const queryClient = getAdminSupabaseClient() || client;
      const result = await queryClient.rpc("nirf_distribution", {
        p_category: category.id,
        p_cycle: cycle,
        p_department: effectiveDept,
        p_field: field,
      });
      if (!result.error && Array.isArray(result.data)) {
        return NextResponse.json({ data: result.data });
      }
      const fallbackRes = await fetchAllRecordsPaginated<{
        values: Record<string, unknown>;
      }>((from, to) => {
        let q = queryClient
          .from("nirf_records")
          .select("values")
          .eq("category_id", category.id)
          .is("deleted_at", null)
          .order("id", { ascending: true })
          .range(from, to);
        if (cycle) q = q.eq("cycle_id", cycle);
        if (effectiveDept) q = q.eq("department_id", effectiveDept);
        return q;
      }, 50000);
      if (fallbackRes.error) {
        return fail("Distribution unavailable.", 503);
      }
      const distCounts = new Map<string, number>();
      for (const row of fallbackRes.data) {
        const rawVal = row.values?.[field];
        const label =
          rawVal === null || rawVal === undefined || String(rawVal).trim() === ""
            ? "Not recorded"
            : String(rawVal).trim();
        distCounts.set(label, (distCounts.get(label) || 0) + 1);
      }
      const distRows = Array.from(distCounts.entries())
        .map(([label, records]) => ({ label, records }))
        .sort((a, b) => b.records - a.records)
        .slice(0, 30);
      return NextResponse.json({ data: distRows });
    }

    return fail("Unknown operation", 404);
  } catch {
    return fail("The data service is unavailable. Please retry.", 503);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail("Cross-origin write denied", 403);
  try {
    const { client: userClient, membership: rawMembership, backendConfigured, error } =
      await identity();
    if (!userClient || !rawMembership) {
      return fail(error || "Sign in required", backendConfigured ? 401 : 503);
    }
    const membership = withAdminPowers(rawMembership);
    const client = readClientFor(rawMembership, userClient, getAdminSupabaseClient());

    const rl = checkRateLimit(`portal-post:${membership.user_id}`, 120, 60_000);
    if (!rl.allowed) {
      return fail(`Rate limit exceeded. Try again in ${rl.retryAfterSec}s.`, 429);
    }

    const body = await request.json();

    if (body.action === "save") {
      if (!canWrite(membership.role)) {
        return fail("Your role has read-only access.", 403);
      }
      const category = await resolveCategoryMetadata(client, String(body.category || ""));
      if (!category) return fail("Unknown category");
      if (!(await isCategoryAllocatedToMembership(client, category, membership))) {
        return fail("This Excel module is not allocated to your department.", 403);
      }
      // Removing or restoring a row does not change what is typed in it, so a wrongly entered row
      // (the usual reason to remove one) must not be refused by the checks for new data.
      const keepValues =
        Boolean(category.isCustom) && Boolean(body.id) && (body.deleted === true || body.restore === true);
      const values = recordSchema(category, { strictNumbers: true }).safeParse(body.values);
      if (!values.success && !keepValues) return fail(values.error.issues[0].message);
      if (!uuid.safeParse(body.cycle).success)
        return fail("Choose an assessment cycle.");
      if (body.id && !uuid.safeParse(body.id).success)
        return fail("Invalid record");
      if (body.id && (!Number.isInteger(body.revision) || body.revision < 1))
        return fail("A current revision is required.");
      if (body.department && !uuid.safeParse(body.department).success)
        return fail("Choose a valid department.");

      const isDeptScopedRole =
        membership.role === "department_admin" ||
        membership.role === "coordinator" ||
        membership.role === "faculty";
      if (isDeptScopedRole) {
        if (!membership.department_id) {
          return fail("Your account is missing an owning department assignment.", 403);
        }
        if (category.scope !== "verified-department-and-category-assignment") {
          return fail("Institutional categories are editable by Super Admin only.", 403);
        }
        if (membership.role === "coordinator" || membership.role === "faculty") {
          const { data: assignHit } = await client
            .from("nirf_assignments")
            .select("category_id")
            .eq("user_id", membership.user_id)
            .eq("category_id", category.id)
            .maybeSingle();
          if (!assignHit) {
            return fail(
              membership.role === "faculty"
                ? "This worksheet template has not been unlocked for your Faculty account."
                : "This worksheet template is not assigned to your coordinator account.",
              403
            );
          }
        }
      }

      const effectiveSaveDeptId = isDeptScopedRole
        ? membership.department_id
        : category.scope === "institutional"
        ? null
        : body.department || null;

      const adminClient = getAdminSupabaseClient();
      const pipelineSettings = await loadPipelineSettings(adminClient || client, {
        forceFresh: true,
      });
      let initialStage = resolveInitialApprovalStage(
        membership.actualRole,
        pipelineSettings
      );
      // Fixing a returned record restarts the full chain for its ORIGINAL submitter.
      let returnedSubmitterRole: string | null = null;
      if (adminClient && body.id && body.deleted !== true) {
        const { data: existingStage } = await adminClient
          .from("nirf_records")
          .select("approval_stage,submitted_role")
          .eq("id", String(body.id))
          .maybeSingle();
        if (existingStage && isReturnedStage(existingStage.approval_stage)) {
          returnedSubmitterRole = existingStage.submitted_role || "faculty";
          initialStage = resolveResubmitStage(returnedSubmitterRole, pipelineSettings);
        }
      }
      if (adminClient && category.isCustom) {
        const saved = await savePortalRecordServer({
          adminClient,
          userId: membership.user_id,
          actorRole: membership.actualRole,
          category,
          cycleId: body.cycle,
          departmentId: effectiveSaveDeptId,
          values: values.data || {},
          keepValues,
          id: body.id || null,
          revision: body.revision || null,
          deleted: body.deleted === true,
          approvalStage: initialStage,
          pipelineSettings,
        });
        if (saved.error) {
          return fail(
            saved.error.includes("Revision conflict")
              ? "This record changed since you opened it. Close and reload before saving."
              : saved.error,
            409
          );
        }
        return NextResponse.json({ data: saved.data, approvalStage: initialStage });
      }

      if (!values.success) return fail(values.error.issues[0].message);
      if (membership.role === "dean") {
        // Built-in sheets are saved by a database function that still treats Dean as read-only.
        return fail("Dean can edit records of uploaded Excel modules only.", 403);
      }
      const result = await userClient.rpc("nirf_save_record", {
        p_category: category.id,
        p_cycle: body.cycle,
        p_department: effectiveSaveDeptId,
        p_values: values.data,
        p_id: body.id || null,
        p_revision: body.revision || null,
        p_delete: body.deleted === true,
      });

      if (result.error) {
        return fail(
          result.error.message.includes("Revision conflict")
            ? "This record changed since you opened it. Close and reload before saving."
            : "The record could not be saved. Check your access, department and source values.",
          409
        );
      }
      const savedRpcRow = result.data as Record<string, unknown> | null;
      if (adminClient && savedRpcRow?.id && body.deleted !== true) {
        await adminClient
          .from("nirf_records")
          .update({
            approval_stage: initialStage,
            // A fixed returned record keeps its original submitter.
            ...(returnedSubmitterRole
              ? {}
              : { submitted_by: membership.user_id, submitted_role: membership.actualRole }),
            rejection_reason: null,
            approval_updated_at: new Date().toISOString(),
            approval_updated_by: membership.user_id,
          })
          .eq("id", String(savedRpcRow.id));
      }
      return NextResponse.json({ data: savedRpcRow, approvalStage: initialStage });
    }

    if (body.action === "official_score") {
      if (!canWrite(membership.role) || membership.role === "faculty") {
        return fail("Official scores are entered by the Coordinator, HOD, Dean or Super Admin.", 403);
      }
      const categoryId = String(body.category || "");
      const snapshot = await loadCustomModulesSnapshot(client);
      const category = snapshot.categories.find((c) => c.id === categoryId);
      if (!category || category.scope !== "verified-department-and-category-assignment") {
        return fail("Unknown category");
      }
      if (!(await isCategoryAllocatedToMembership(client, category, membership))) {
        return fail("This worksheet is not assigned to your account.", 403);
      }
      if (!uuid.safeParse(body.cycle).success) return fail("Choose an assessment cycle.");
      const ownDepartmentOnly = membership.role === "department_admin" || membership.role === "coordinator";
      const departmentId = ownDepartmentOnly ? membership.department_id : body.department;
      if (!uuid.safeParse(departmentId).success) return fail("Choose a valid department.");
      const mod = snapshot.modules.find((m) => m.code === category.module);
      if (!mod || filterModulesAndCategoriesForDepartment([mod], [], departmentId).modules.length === 0) {
        return fail("This Excel module is not allocated to that department.", 403);
      }
      const adminClient = getAdminSupabaseClient();
      if (!adminClient) return fail("Saving is not set up on the server.", 503);
      const saved = await saveOfficialScore({
        adminClient,
        membership,
        category,
        moduleCategories: snapshot.categories.filter((c) => c.module === category.module),
        cell: String(body.cell || ""),
        cycleId: body.cycle,
        departmentId,
        value: body.value,
        revision: Number.isInteger(body.revision) ? body.revision : null,
      });
      if (saved.error) return fail(saved.error, saved.status);
      return NextResponse.json({ data: saved.data, approvalStage: saved.stage });
    }

    if (body.action === "assignment.sync") {
      if (!["super_admin", "department_admin", "coordinator"].includes(membership.role)) {
        return fail("You are not permitted to manage worksheet assignments.", 403);
      }
      const adminClient = getAdminSupabaseClient();
      if (!adminClient) {
        return fail("SUPABASE_SERVICE_ROLE_KEY is required to sync assignments.", 503);
      }
      const targetUserId = String(body.data?.user_id || "").trim();
      const rawCatIds = Array.isArray(body.data?.category_ids)
        ? body.data.category_ids
        : [];
      if (!uuid.safeParse(targetUserId).success) {
        return fail("Select a valid team member.");
      }

      const { data: targetMember } = await adminClient
        .from("nirf_memberships")
        .select("user_id,role,department_id")
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (!targetMember || !["coordinator", "faculty"].includes(targetMember.role)) {
        return fail("Target account must be a coordinator or department faculty member.", 404);
      }
      if (membership.role === "coordinator") {
        if (targetMember.role !== "faculty") {
          return fail("Coordinators can only unlock worksheets for Department Faculty.", 403);
        }
        if (!membership.department_id || targetMember.department_id !== membership.department_id) {
          return fail("Cross-department assignment denied.", 403);
        }
      }
      if (
        membership.role === "department_admin" &&
        targetMember.department_id !== membership.department_id
      ) {
        return fail("Cross-department assignment denied.", 403);
      }

      const snapshot = await loadCustomModulesSnapshot(adminClient);
      const deptVisible = filterSnapshotForMembership(snapshot, {
        role: "department_admin",
        department_id: targetMember.department_id,
      });
      let allowedDeptCatIds = new Set(
        deptVisible.categories
          .filter((c) => c.scope === "verified-department-and-category-assignment")
          .map((c) => c.id)
      );

      if (membership.role === "coordinator") {
        const { data: coordAssigns, error: coordAssignErr } = await adminClient
          .from("nirf_assignments")
          .select("category_id")
          .eq("user_id", membership.user_id);
        if (coordAssignErr) {
          return fail(`Failed to verify coordinator sheet access: ${coordAssignErr.message}`, 500);
        }
        const coordCatSet = new Set(
          (coordAssigns || []).map((row) => String(row.category_id))
        );
        allowedDeptCatIds = new Set(
          Array.from(allowedDeptCatIds).filter((id) => coordCatSet.has(id))
        );
      }

      const forFaculty = targetMember.role === "faculty";
      if (forFaculty) {
        // The portal fills the calculation sheets, so they are not given to Faculty.
        const calculated = new Set(snapshot.categories.filter(isCalculationSheet).map((c) => c.id));
        allowedDeptCatIds = new Set([...allowedDeptCatIds].filter((id) => !calculated.has(id)));
      }

      const cleanCatIds = Array.from(
        new Set(
          rawCatIds
            .map((id: unknown) => String(id || "").trim())
            .filter((id: string) => allowedDeptCatIds.has(id))
        )
      ) as string[];

      const { data: currentRows, error: currentErr } = await adminClient
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", targetUserId);
      if (currentErr) {
        return fail(`Failed to read current assignments: ${currentErr.message}`, 500);
      }
      const current = new Set((currentRows || []).map((row) => String(row.category_id)));
      const wanted = new Set(cleanCatIds);
      const added = cleanCatIds.filter((id) => !current.has(id));
      // Sheets outside this person's reach (another Coordinator's, a removed module's) stay as they are.
      const removed = [...current].filter((id) => allowedDeptCatIds.has(id) && !wanted.has(id));

      if (forFaculty) {
        const taken = await facultyHoldingSheets(adminClient, targetMember.department_id, added, targetUserId);
        if (taken.error) return fail(`Failed to check who has these sheets: ${taken.error}`, 500);
        if (taken.holders.size > 0) return fail(sheetTakenMessage(taken.holders, snapshot.categories), 409);
      }

      if (added.length > 0) {
        const { error: insErr } = await adminClient
          .from("nirf_assignments")
          .insert(added.map((catId) => ({ user_id: targetUserId, category_id: catId })));
        if (insErr) {
          return fail(`Failed to save assignments: ${insErr.message}`, 500);
        }
        if (forFaculty) {
          // Two people may press Save at the same moment: look again, and take back only what was just added.
          const taken = await facultyHoldingSheets(adminClient, targetMember.department_id, added, targetUserId);
          if (taken.error || taken.holders.size > 0) {
            await adminClient
              .from("nirf_assignments")
              .delete()
              .eq("user_id", targetUserId)
              .in("category_id", added);
            return taken.error
              ? fail(`Failed to check who has these sheets: ${taken.error}`, 500)
              : fail(sheetTakenMessage(taken.holders, snapshot.categories), 409);
          }
        }
      }
      if (removed.length > 0) {
        const { error: delErr } = await adminClient
          .from("nirf_assignments")
          .delete()
          .eq("user_id", targetUserId)
          .in("category_id", removed);
        if (delErr) {
          return fail(`Failed to remove old assignments: ${delErr.message}`, 500);
        }
      }

      await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        department_id: targetMember.department_id,
        action: "assignment.set",
        after_values: { user_id: targetUserId, category_ids: cleanCatIds },
      });

      return NextResponse.json({ ok: true, assignedCount: cleanCatIds.length });
    }

    if (body.action === "member.disable" || body.action === "member.enable") {
      if (!["super_admin", "department_admin", "coordinator"].includes(membership.role)) {
        return fail("You are not authorized to change member activation state.", 403);
      }
      const nextActive = body.action === "member.enable";
      const targetUserId = String(body.data?.user_id || "").trim();
      if (!uuid.safeParse(targetUserId).success) {
        return fail("Select a valid team account.");
      }
      if (targetUserId === membership.user_id && !nextActive) {
        return fail("You cannot disable your own currently active session account.", 400);
      }

      const adminClient = getAdminSupabaseClient();
      if (!adminClient) {
        if (nextActive) {
          return fail("SUPABASE_SERVICE_ROLE_KEY is required to re-enable accounts.", 503);
        }
        const rpcRes = await userClient.rpc("nirf_admin_action", {
          p_action: "member.disable",
          p_data: { user_id: targetUserId },
        });
        return rpcRes.error
          ? fail("Unable to update account activation status.", 403)
          : NextResponse.json({ ok: true, is_active: false });
      }

      const { data: targetMember, error: targetErr } = await adminClient
        .from("nirf_memberships")
        .select("user_id,full_name,role,department_id,is_active")
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (targetErr || !targetMember) {
        return fail("Target account membership not found.", 404);
      }

      const canManage =
        (membership.role === "super_admin" &&
          ["dean", "department_admin", "coordinator", "faculty"].includes(targetMember.role)) ||
        (membership.role === "department_admin" &&
          ["coordinator", "faculty"].includes(targetMember.role) &&
          targetMember.department_id === membership.department_id) ||
        (membership.role === "coordinator" &&
          targetMember.role === "faculty" &&
          targetMember.department_id === membership.department_id);

      if (!canManage) {
        return fail("You are not authorized to enable or disable this account.", 403);
      }

      const { error: updErr } = await adminClient
        .from("nirf_memberships")
        .update({ is_active: nextActive })
        .eq("user_id", targetUserId);

      if (updErr) {
        return fail(`Failed to update account status: ${updErr.message}`, 500);
      }

      await adminClient
        .from("nirf_audit")
        .insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: targetMember.department_id,
          action: nextActive ? "member.enabled" : "member.disabled",
          after_values: {
            user_id: targetUserId,
            role: targetMember.role,
            is_active: nextActive,
          },
        })
        .then(
          () => undefined,
          () => undefined
        );

      return NextResponse.json({ ok: true, is_active: nextActive });
    }

    if (body.action === "dedupe") {
      if (!["super_admin", "department_admin"].includes(membership.role)) {
        return fail("Only Super Admin or Department HOD can clean duplicate rows.", 403);
      }
      const adminClient = getAdminSupabaseClient();
      if (!adminClient) {
        return fail("SUPABASE_SERVICE_ROLE_KEY is required to clean duplicate rows.", 503);
      }
      const snap = await loadCustomModulesSnapshot(adminClient);
      const scoped = filterSnapshotForMembership(snap, membership);
      const targetCategoryId = typeof body.category === "string" ? body.category.trim() : "";
      const targetModuleCode =
        typeof body.module === "string" ? body.module.trim().toUpperCase() : "";
      const cycleId = typeof body.cycle === "string" && uuid.safeParse(body.cycle).success ? body.cycle : null;
      const requestedDept =
        typeof body.department === "string" && uuid.safeParse(body.department).success
          ? body.department
          : null;
      const effectiveDeptId =
        membership.role === "department_admin" ? membership.department_id : requestedDept;

      const targetCatIds = targetCategoryId
        ? scoped.categories
            .filter((c) => c.id === targetCategoryId)
            .map((c) => c.id)
        : targetModuleCode
        ? scoped.categories
            .filter((c) => c.module === targetModuleCode)
            .map((c) => c.id)
        : scoped.categories.map((c) => c.id);

      if (targetCatIds.length === 0) {
        return fail("No accessible categories matched duplicate cleanup scope.", 404);
      }

      const dedupeRes = await deduplicatePortalRecords({
        adminClient,
        userId: membership.user_id,
        actorRole: membership.actualRole,
        categoryIds: targetCatIds,
        cycleId,
        departmentId: effectiveDeptId,
      });
      if (dedupeRes.error) {
        return fail(dedupeRes.error, 500);
      }
      return NextResponse.json({
        ok: true,
        removed: dedupeRes.removed,
        groupsCleaned: dedupeRes.groupsCleaned,
      });
    }

    if (
      [
        "department.create",
        "cycle.create",
        "config.publish",
        "assignment.set",
      ].includes(body.action)
    ) {
      if (membership.actualRole === "developer" && body.action === "cycle.create") {
        const adminClient = getAdminSupabaseClient();
        const name = String(body.data?.name ?? "").trim();
        const year = Number(body.data?.year);
        if (!adminClient) return fail("SUPABASE_SERVICE_ROLE_KEY is required.", 503);
        if (name.length < 2 || name.length > 120 || !Number.isInteger(year) || year < 2000 || year > 2100) {
          return fail("Enter a cycle name and a valid year.", 400);
        }
        const ins = await adminClient.from("nirf_cycles").insert({ name, year });
        if (ins.error) {
          return fail(
            ins.error.code === "23505" ? "A cycle with this name already exists." : "Unable to create the cycle.",
            ins.error.code === "23505" ? 409 : 500
          );
        }
        await adminClient.from("nirf_audit").insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: null,
          action: "cycle.create",
        });
        return NextResponse.json({ ok: true });
      }
      const result = await userClient.rpc("nirf_admin_action", {
        p_action: body.action,
        p_data: body.data,
      });
      return result.error
        ? fail(
            "The operation was rejected. Check your permission and field values.",
            403
          )
        : NextResponse.json({ ok: true });
    }

    return fail("Unknown operation", 404);
  } catch {
    return fail(
      "Unable to complete the operation. No success has been confirmed.",
      503
    );
  }
}
