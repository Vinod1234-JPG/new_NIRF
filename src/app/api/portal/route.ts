import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, sameOrigin } from "@/features/portal/server";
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
  extractCustomModulesFromConfigRows,
  fetchAllRecordsPaginated,
  filterSnapshotForMembership,
  getAdminSupabaseClient,
  hydrateMissingFormulaSpecs,
  isCategoryAllocatedToMembership,
  loadCustomModulesSnapshot,
  resolveCategoryMetadata,
  savePortalRecordServer,
} from "@/features/portal/custom-modules-server";

export const dynamic = "force-dynamic";
const uuid = z.string().uuid();
const fail = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status });

export async function GET(request: Request) {
  try {
    const { client, user, membership, backendConfigured, error } = await identity();
    const url = new URL(request.url);
    const action = url.searchParams.get("action") || "session";

    if (action === "session") {
      return NextResponse.json(
        {
          membership,
          email: user?.email ?? null,
          backendConfigured,
          error,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!client || !membership) {
      return fail(error || "Sign in required", backendConfigured ? 401 : 503);
    }

    const cycle = url.searchParams.get("cycle") || null;
    const department = url.searchParams.get("department") || null;
    if (
      (cycle && !uuid.safeParse(cycle).success) ||
      (department && !uuid.safeParse(department).success)
    ) {
      return fail("Invalid filter");
    }

    if (action === "bootstrap") {
      const [departments, cycles, config, assignments] = await Promise.all([
        client.from("nirf_departments").select("id,code,name").order("name"),
        client
          .from("nirf_cycles")
          .select("id,name,year")
          .order("year", { ascending: false }),
        client
          .from("nirf_config")
          .select("id,value,created_at")
          .order("id", { ascending: false })
          .limit(20),
        client.from("nirf_assignments").select("user_id,category_id"),
      ]);

      if (
        departments.error ||
        cycles.error ||
        config.error ||
        assignments.error
      ) {
        return fail(
          "The portal database is not ready. Apply the dashboard migrations to your Supabase project.",
          503
        );
      }

      const extracted = extractCustomModulesFromConfigRows(
        (config.data || []) as Array<{ id?: number; value: Record<string, unknown>; created_at?: string }>
      );

      const rawSnapshot = extracted.foundCustom
        ? { modules: extracted.modules, categories: extracted.categories }
        : await loadCustomModulesSnapshot(client);

      const assignedIds =
        membership.role === "coordinator"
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
        config: extracted.brandingRows[0] || null,
        configHistory: extracted.brandingRows,
        assignments: assignments.data,
        modules: scopedSnapshot.modules,
        categories: scopedSnapshot.categories,
      });
    }

    if (action === "overview") {
      if (membership.role === "developer") {
        return NextResponse.json({ data: [] });
      }
      const [rpcRes, customSnapshot, assignRes] = await Promise.all([
        client.rpc("nirf_overview", {
          p_cycle: cycle,
          p_department: department,
        }),
        loadCustomModulesSnapshot(client),
        membership.role === "coordinator"
          ? client
              .from("nirf_assignments")
              .select("category_id")
              .eq("user_id", membership.user_id)
          : Promise.resolve({ data: [] as Array<{ category_id: string }> }),
      ]);

      let overviewRows: Array<{
        category_id: string;
        department_id: string | null;
        records: number;
        last_updated: string;
      }> = [];

      if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length < 1000) {
        overviewRows = rpcRes.data as typeof overviewRows;
      } else {
        const recAggRes = await fetchAllRecordsPaginated<{
          category_id: string;
          department_id: string | null;
          updated_at: string;
        }>((from, to) => {
          let q = client
            .from("nirf_records")
            .select("category_id,department_id,updated_at")
            .is("deleted_at", null)
            .range(from, to);
          if (cycle) q = q.eq("cycle_id", cycle);
          if (department) q = q.eq("department_id", department);
          return q;
        }, 50000);
        if (recAggRes.error) {
          return fail("Unable to load scoped analytics. Check database setup.", 503);
        }
        const groupedMap = new Map<
          string,
          { category_id: string; department_id: string | null; records: number; last_updated: string }
        >();
        for (const r of recAggRes.data || []) {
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
        overviewRows = Array.from(groupedMap.values());
      }

      const assignedIds =
        membership.role === "coordinator"
          ? (assignRes.data || []).map((a) => a.category_id)
          : undefined;
      const scopedSnapshot = filterSnapshotForMembership(
        customSnapshot,
        membership,
        assignedIds
      );
      const adminDeptScoped =
        (membership.role === "super_admin" || membership.role === "dean") && department
          ? filterModulesAndCategoriesForDepartment(
              scopedSnapshot.modules,
              scopedSnapshot.categories,
              department
            )
          : scopedSnapshot;
      const rows = filterOverviewByVisibleCategories(
        overviewRows,
        adminDeptScoped.categories,
        department
      );
      return NextResponse.json({ data: rows });
    }

    if (action === "module_eval" || action === "evaluate_all") {
      if (membership.role === "developer") {
        return NextResponse.json({ reports: [] });
      }
      const targetModuleCode = (url.searchParams.get("module") || "").trim().toUpperCase();
      const [customSnapshot, assignRes] = await Promise.all([
        loadCustomModulesSnapshot(client),
        membership.role === "coordinator"
          ? client
              .from("nirf_assignments")
              .select("category_id")
              .eq("user_id", membership.user_id)
          : Promise.resolve({ data: [] as Array<{ category_id: string }> }),
      ]);
      const assignedIds =
        membership.role === "coordinator"
          ? (assignRes.data || []).map((a) => a.category_id)
          : undefined;
      const scopedSnapshot = filterSnapshotForMembership(
        customSnapshot,
        membership,
        assignedIds
      );
      const effectiveDept =
        membership.role === "department_admin" || membership.role === "coordinator"
          ? membership.department_id
          : department;
      const adminDeptScoped =
        (membership.role === "super_admin" || membership.role === "dean") && effectiveDept
          ? filterModulesAndCategoriesForDepartment(
              scopedSnapshot.modules,
              scopedSnapshot.categories,
              effectiveDept
            )
          : scopedSnapshot;

      const targetModules =
        action === "module_eval" && targetModuleCode
          ? adminDeptScoped.modules.filter((m) => m.code === targetModuleCode)
          : adminDeptScoped.modules;
      const targetCatIds = adminDeptScoped.categories
        .filter((c) => targetModules.some((m) => m.code === c.module))
        .map((c) => c.id);

      const recordsByCat: Record<string, Array<Record<string, string | number>>> = {};
      if (targetCatIds.length > 0) {
        const allRecs: Array<{
          id: string;
          category_id: string;
          values: Record<string, string | number>;
          source_row: number | null;
          created_at?: string;
        }> = [];
        for (let i = 0; i < targetCatIds.length; i += 40) {
          const catChunk = targetCatIds.slice(i, i + 40);
          const recRes = await fetchAllRecordsPaginated(
            (from, to) => {
              let recQuery = client
                .from("nirf_records")
                .select("id,category_id,values,source_row,created_at")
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
          );
          if (recRes.error) {
            return fail("Unable to load module records for formula evaluation.", 503);
          }
          allRecs.push(...(recRes.data as typeof allRecs));
        }

        const grouped: Record<
          string,
          Array<{ id: string; values: Record<string, string | number>; source_row: number | null; created_at?: string }>
        > = {};
        for (const r of allRecs) {
          const catKey = String(r.category_id || "");
          if (!grouped[catKey]) grouped[catKey] = [];
          const vals = r.values;
          if (vals && typeof vals === "object") {
            grouped[catKey].push(r);
          }
        }
        for (const cat of adminDeptScoped.categories) {
          const rows = grouped[cat.id];
          if (rows && rows.length > 0) {
            recordsByCat[cat.id] = sortRecordsSequentially(rows, cat.fields).map((r) => ({
              ...r.values,
              ...(typeof r.source_row === "number" ? { __sourceRow: r.source_row } : {}),
            }));
          }
        }
      }

      const reports = targetModules.map((mod) =>
        SafeExcelEvaluator.evaluateModule(
          mod.code,
          adminDeptScoped.categories.filter((c) => c.module === mod.code),
          recordsByCat
        )
      );
      return NextResponse.json(
        action === "module_eval" ? { report: reports[0] || null } : { reports },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "records") {
      if (membership.role === "developer") {
        return fail("Developer has no default access to institutional records.", 403);
      }
      const category = url.searchParams.get("category") || "";
      const resolvedCategory = await resolveCategoryMetadata(client, category);
      if (!resolvedCategory) return fail("Unknown category", 404);
      if (!(await isCategoryAllocatedToMembership(client, resolvedCategory, membership))) {
        return fail("This Excel module is not allocated to your department.", 403);
      }
      const page = Math.max(
        0,
        Math.min(10000, Number(url.searchParams.get("page")) || 0)
      );
      const rawPageSize = Number(url.searchParams.get("pageSize")) || 100;
      const pageSize = Math.max(20, Math.min(2000, rawPageSize));
      const search = (url.searchParams.get("search") || "").slice(0, 120);
      const isArchived = url.searchParams.get("archived") === "true";

      const result = await fetchAllRecordsPaginated(
        (from, to) => {
          let query = client
            .from("nirf_records")
            .select("*")
            .eq("category_id", category);
          query = isArchived
            ? query.not("deleted_at", "is", null)
            : query.is("deleted_at", null);
          if (cycle) query = query.eq("cycle_id", cycle);
          if (department) query = query.eq("department_id", department);
          if (search) {
            query = query.ilike(
              "values::text",
              "%" + search.replace(/[%_]/g, "") + "%"
            );
          }
          return query
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);
        },
        50000
      );
      if (result.error) {
        return fail("Records could not be loaded.", 503);
      }
      const rawRows = (result.data || []) as Array<{
        id: string;
        category_id: string;
        cycle_id: string;
        department_id: string | null;
        values: Record<string, string | number>;
        revision: number;
        updated_at: string;
        source_row: number | null;
        created_at?: string;
      }>;
      const sortedRows = sortRecordsSequentially(rawRows, resolvedCategory.fields);
      const pageRows = sortedRows.slice(page * pageSize, page * pageSize + pageSize);
      return NextResponse.json({
        data: pageRows,
        total: sortedRows.length,
        pageSize,
      });
    }

    if (action === "audit") {
      let query = client
        .from("nirf_audit")
        .select(
          "id,actor_id,actor_role,department_id,category_id,record_id,action,created_at,revision",
          { count: "exact" }
        );
      const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
      if (department) query = query.eq("department_id", department);
      const result = await query
        .order("created_at", { ascending: false })
        .range(page * 20, page * 20 + 19);
      if (result.error) {
        return fail("Activity could not be loaded.", 503);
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
          const { data: recCycles } = await client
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
      return NextResponse.json({ data: rows, total: result.count });
    }

    if (action === "evidence") {
      if (membership.role === "developer") {
        return fail("Developer cannot inspect institutional evidence.", 403);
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
          return rest;
        });
        return result.error
          ? fail("Supporting evidence could not be loaded.", 503)
          : NextResponse.json({ data: rows });
      }
      const result = await client
        .from("nirf_evidence")
        .select("id,record_id,name,storage_path,created_by,created_at")
        .order("created_at", { ascending: false })
        .limit(100);
      return result.error
        ? fail("Supporting evidence could not be loaded.", 503)
        : NextResponse.json({ data: result.data });
    }

    if (action === "members") {
      if (!["super_admin", "dean", "department_admin"].includes(membership.role)) {
        return fail("User administration is not permitted.", 403);
      }
      const reader =
        membership.role === "dean" ? getAdminSupabaseClient() || client : client;
      const result = await reader
        .from("nirf_memberships")
        .select("*")
        .order("full_name");
      return result.error
        ? fail("Accounts could not be loaded.", 503)
        : NextResponse.json({ data: result.data });
    }

    if (action === "config-history") {
      if (membership.role !== "developer") {
        return fail("Developer access required.", 403);
      }
      const result = await client
        .from("nirf_config")
        .select("*")
        .order("id", { ascending: false })
        .limit(50);
      return result.error
        ? fail("Configuration history unavailable.", 503)
        : NextResponse.json({ data: result.data });
    }

    if (action === "distribution") {
      if (membership.role === "developer") {
        return fail("Developer cannot query record distributions.", 403);
      }
      const categoryId = url.searchParams.get("category") || "";
      const category = await resolveCategoryMetadata(client, categoryId);
      if (category && !(await isCategoryAllocatedToMembership(client, category, membership))) {
        return fail("This Excel module is not allocated to your department.", 403);
      }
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
      const result = await client.rpc("nirf_distribution", {
        p_category: category.id,
        p_cycle: cycle,
        p_department: department,
        p_field: field,
      });
      if (!result.error && Array.isArray(result.data)) {
        return NextResponse.json({ data: result.data });
      }
      const fallbackRes = await fetchAllRecordsPaginated<{
        values: Record<string, unknown>;
      }>((from, to) => {
        let q = client
          .from("nirf_records")
          .select("values")
          .eq("category_id", category.id)
          .is("deleted_at", null)
          .order("id", { ascending: true })
          .range(from, to);
        if (cycle) q = q.eq("cycle_id", cycle);
        if (department) q = q.eq("department_id", department);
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
    const { client, membership, backendConfigured, error } = await identity();
    if (!client || !membership) {
      return fail(error || "Sign in required", backendConfigured ? 401 : 503);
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
      const values = recordSchema(category).safeParse(body.values);
      if (!values.success) return fail(values.error.issues[0].message);
      if (!uuid.safeParse(body.cycle).success)
        return fail("Choose an assessment cycle.");
      if (body.id && !uuid.safeParse(body.id).success)
        return fail("Invalid record");
      if (body.id && (!Number.isInteger(body.revision) || body.revision < 1))
        return fail("A current revision is required.");
      if (body.department && !uuid.safeParse(body.department).success)
        return fail("Choose a valid department.");

      const isDeptScopedRole =
        membership.role === "department_admin" || membership.role === "coordinator";
      if (isDeptScopedRole) {
        if (!membership.department_id) {
          return fail("Your account is missing an owning department assignment.", 403);
        }
        if (category.scope !== "verified-department-and-category-assignment") {
          return fail("Institutional categories are editable by Super Admin or Dean only.", 403);
        }
        if (membership.role === "coordinator") {
          const { data: assignHit } = await client
            .from("nirf_assignments")
            .select("category_id")
            .eq("user_id", membership.user_id)
            .eq("category_id", category.id)
            .maybeSingle();
          if (!assignHit) {
            return fail("This worksheet template is not assigned to your coordinator account.", 403);
          }
        }
      }

      const effectiveSaveDeptId = isDeptScopedRole
        ? membership.department_id
        : category.scope === "institutional"
        ? null
        : body.department || null;

      const adminClient = getAdminSupabaseClient();
      if (adminClient && (membership.role === "dean" || category.isCustom)) {
        const saved = await savePortalRecordServer({
          adminClient,
          userId: membership.user_id,
          actorRole: membership.role,
          category,
          cycleId: body.cycle,
          departmentId: effectiveSaveDeptId,
          values: values.data,
          id: body.id || null,
          revision: body.revision || null,
          deleted: body.deleted === true,
        });
        if (saved.error) {
          return fail(
            saved.error.includes("Revision conflict")
              ? "This record changed since you opened it. Close and reload before saving."
              : saved.error,
            409
          );
        }
        return NextResponse.json({ data: saved.data });
      }
      if (membership.role === "dean" && !adminClient) {
        return fail(
          "SUPABASE_SERVICE_ROLE_KEY is required for Dean institutional write access.",
          503
        );
      }

      const result = await client.rpc("nirf_save_record", {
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
      return NextResponse.json({ data: result.data });
    }

    if (body.action === "assignment.sync") {
      if (!["super_admin", "dean", "department_admin"].includes(membership.role)) {
        return fail("You are not permitted to manage coordinator assignments.", 403);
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
        return fail("Select a valid coordinator.");
      }

      const { data: targetMember } = await adminClient
        .from("nirf_memberships")
        .select("user_id,role,department_id")
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (!targetMember || targetMember.role !== "coordinator") {
        return fail("Target account is not a coordinator.", 404);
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
      const allowedDeptCatIds = new Set(
        deptVisible.categories
          .filter((c) => c.scope === "verified-department-and-category-assignment")
          .map((c) => c.id)
      );

      const cleanCatIds = Array.from(
        new Set(
          rawCatIds
            .map((id: unknown) => String(id || "").trim())
            .filter((id: string) => allowedDeptCatIds.has(id))
        )
      ) as string[];

      const { error: delErr } = await adminClient
        .from("nirf_assignments")
        .delete()
        .eq("user_id", targetUserId);
      if (delErr) {
        return fail(`Failed to clear old assignments: ${delErr.message}`, 500);
      }

      if (cleanCatIds.length > 0) {
        const { error: insErr } = await adminClient
          .from("nirf_assignments")
          .insert(
            cleanCatIds.map((catId) => ({
              user_id: targetUserId,
              category_id: catId,
            }))
          );
        if (insErr) {
          return fail(`Failed to save assignments: ${insErr.message}`, 500);
        }
      }

      await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.role,
        department_id: targetMember.department_id,
        action: "assignment.set",
        after_values: { user_id: targetUserId, category_ids: cleanCatIds },
      });

      return NextResponse.json({ ok: true, assignedCount: cleanCatIds.length });
    }

    if (body.action === "member.disable" || body.action === "member.enable") {
      if (!["super_admin", "dean", "department_admin"].includes(membership.role)) {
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
        const rpcRes = await client.rpc("nirf_admin_action", {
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
        (["super_admin", "dean"].includes(membership.role) &&
          ["dean", "department_admin", "coordinator"].includes(targetMember.role)) ||
        (membership.role === "department_admin" &&
          targetMember.role === "coordinator" &&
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
          actor_role: membership.role,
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
      if (!["super_admin", "dean", "department_admin"].includes(membership.role)) {
        return fail("Only Super Admin, Dean, or Department HOD can clean duplicate rows.", 403);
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
        actorRole: membership.role,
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
      if (membership.role === "dean" && body.action === "cycle.create") {
        const adminClient = getAdminSupabaseClient();
        if (!adminClient) {
          return fail("SUPABASE_SERVICE_ROLE_KEY is required on the server.", 503);
        }
        const cycleName = String(body.data?.name || "").trim();
        const cycleYear = Number(body.data?.year);
        if (cycleName.length < 2 || !Number.isInteger(cycleYear) || cycleYear < 2000 || cycleYear > 2200) {
          return fail("Enter a valid assessment cycle name and year.");
        }
        const { error: cycErr } = await adminClient
          .from("nirf_cycles")
          .insert({ name: cycleName, year: cycleYear });
        if (cycErr) {
          return fail(cycErr.message, 409);
        }
        await adminClient.from("nirf_audit").insert({
          actor_id: membership.user_id,
          actor_role: membership.role,
          action: "cycle.created",
          after_values: { name: cycleName, year: cycleYear },
        });
        return NextResponse.json({ ok: true });
      }

      const result = await client.rpc("nirf_admin_action", {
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
