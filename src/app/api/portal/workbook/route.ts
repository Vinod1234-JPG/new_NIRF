import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { identity, sameOrigin, readClientFor, withAdminPowers } from "@/features/portal/server";
import {
  canWrite,
  categories as officialCategories,
  isModuleVisibleToDepartment,
  modules as officialModules,
  recordSchema,
  sortRecordsSequentially,
} from "@/features/portal/model";
import {
  bulkInsertPortalRecordsOrdered,
  fetchAllRecordsPaginated,
  getAdminSupabaseClient,
  loadCustomModulesSnapshot,
  loadPipelineSettings,
  planDeduplicatedBulkInsert,
  resolveDepartmentTargetsForRow,
  type SimpleDepartmentRef,
} from "@/features/portal/custom-modules-server";
import { loadModuleTemplate } from "@/features/portal/module-template-server";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { loadActiveDepartments } from "@/features/portal/archive-server";
import {
  getVisibleApprovalStagesForRole,
  resolveInitialApprovalStage,
} from "@/features/portal/pipeline";
import { ExcelClientValidationError, ExcelEngine } from "@/lib/excel/excel-engine";
import { SafeExcelEvaluator } from "@/formula-engine/excel-evaluator";
import { buildTemplateGroups, consolidateGroupRecords, extraColumnKey } from "@/features/portal/template-groups";
import { checkRateLimit } from "@/lib/rate-limit";
import { readUploadForm } from "@/lib/upload-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const preferredRegion = "bom1";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin write denied" }, { status: 403 });
  }

  try {
    const { client: userClient, membership: rawMembership, backendConfigured, error } = await identity();
    if (!userClient || !rawMembership) {
      return NextResponse.json(
        { error: error || "Sign in required" },
        { status: backendConfigured ? 401 : 503 }
      );
    }
    const membership = withAdminPowers(rawMembership);
    const client = readClientFor(rawMembership, userClient, getAdminSupabaseClient());

    const rl = checkRateLimit(`workbook:${membership.user_id}`, 120, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const upload = await readUploadForm(request);
    if (upload.response) return upload.response;
    const form = upload.form;
    const operation = String(form.get("operation") || "");
    const categoryId = String(form.get("category") || "");
    const moduleParam = String(form.get("module") || "").toUpperCase();
    const cycleId = String(form.get("cycle") || "");
    const requestedDeptId = String(form.get("department") || "");

    const customSnapshot = await loadCustomModulesSnapshot(client);
    const activeModules = customSnapshot.modules;
    const activeCategories = customSnapshot.categories;

    const category = categoryId
      ? activeCategories.find((c) => c.id === categoryId)
      : undefined;
    const effectiveModuleCode = category?.module || moduleParam;
    const mod = activeModules.find((m) => m.code === effectiveModuleCode);

    if (!mod) {
      return NextResponse.json({ error: "Unknown source module or category" }, { status: 404 });
    }
    if (
      (membership.role === "department_admin" ||
        membership.role === "coordinator" ||
        membership.role === "faculty") &&
      !isModuleVisibleToDepartment(mod, membership.department_id)
    ) {
      return NextResponse.json(
        { error: "This Excel module is not allocated to your department." },
        { status: 403 }
      );
    }

    let coordinatorAssignedIds: string[] = [];
    if (membership.role === "coordinator" || membership.role === "faculty") {
      const assignRes = await client
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id);
      coordinatorAssignedIds = (assignRes.data || []).map((a) => a.category_id);
      if (membership.role === "faculty") {
        // The portal fills the calculation sheets; Faculty neither download nor upload them.
        const calculated = new Set(activeCategories.filter(isCalculationSheet).map((c) => c.id));
        coordinatorAssignedIds = coordinatorAssignedIds.filter((id) => !calculated.has(id));
      }

      const hasAssignedInModule = activeCategories.some(
        (c) =>
          c.module === mod.code &&
          c.scope === "verified-department-and-category-assignment" &&
          coordinatorAssignedIds.includes(c.id)
      );
      if (!hasAssignedInModule) {
        return NextResponse.json(
          { error: "No worksheets in this module are assigned to your account." },
          { status: 403 }
        );
      }
      if (category && !coordinatorAssignedIds.includes(category.id)) {
        return NextResponse.json(
          { error: "This worksheet template is not assigned to your account." },
          { status: 403 }
        );
      }
    }

    const scopedActiveCategories =
      membership.role === "coordinator" || membership.role === "faculty"
        ? activeCategories.filter((c) => coordinatorAssignedIds.includes(c.id))
        : activeCategories;

    /** The data people entered, with the portal's results, as an Excel file with plain values. */
    const exportFilledData = async (): Promise<NextResponse> => {
      const isCoordinator = membership.role === "coordinator";
      if (membership.role !== "super_admin" && !isCoordinator) {
        return NextResponse.json(
          { error: "This download is for the Super Admin and Coordinators." },
          { status: 403 }
        );
      }
      if (isCoordinator && !membership.department_id) {
        return NextResponse.json({ error: "Your account has no department." }, { status: 403 });
      }
      const deptId = isCoordinator ? membership.department_id : requestedDeptId || null;
      const moduleSheets = activeCategories.filter((c) => c.module === mod.code);
      const exportSheets = isCoordinator
        ? moduleSheets.filter((c) => coordinatorAssignedIds.includes(c.id))
        : moduleSheets;
      const exportIds = new Set(exportSheets.map((c) => c.id));
      const dataIds = moduleSheets.filter((c) => c.view !== "guidance").map((c) => c.id);
      const visibleStages = getVisibleApprovalStagesForRole(membership.role);
      const reader = getAdminSupabaseClient() || client;

      type DataRow = {
        id: string;
        category_id: string;
        department_id: string | null;
        values: Record<string, string | number>;
        source_row: number | null;
        created_at?: string;
        approval_stage: string;
      };
      const [rowsRes, deptRes, templateBuffer] = await Promise.all([
        fetchAllRecordsPaginated<DataRow>((from, to) => {
          let q = reader
            .from("nirf_records")
            .select("id,category_id,department_id,values,source_row,created_at,approval_stage")
            .in("category_id", dataIds)
            .is("deleted_at", null)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);
          if (cycleId) q = q.eq("cycle_id", cycleId);
          if (deptId) q = q.eq("department_id", deptId);
          return q;
        }, 50000),
        loadActiveDepartments(client),
        loadModuleTemplate(mod),
      ]);
      if (rowsRes.error) {
        return NextResponse.json({ error: "The data could not be loaded. Try again." }, { status: 503 });
      }
      const allRows = rowsRes.data || [];
      const usable = allRows.filter((r) => (visibleStages as string[]).includes(r.approval_stage));
      const exported = usable.filter((r) => exportIds.has(r.category_id));
      const waiting = allRows.filter((r) => exportIds.has(r.category_id)).length - exported.length;
      if (exported.length === 0) {
        return NextResponse.json(
          {
            error: waiting
              ? `There is no approved data to download yet. ${waiting} row(s) are still waiting for approval or were returned for correction.`
              : "No data has been entered in these sheets yet.",
          },
          { status: 404 }
        );
      }

      const deptById = new Map((deptRes.data || []).map((d) => [d.id, d]));
      const severalDepartments = new Set(exported.map((r) => r.department_id)).size > 1;
      const rowsByCategory: Record<string, Array<Record<string, string | number>>> = {};
      const extraColumns: Record<string, string[]> = {};
      for (const cat of moduleSheets) {
        const rows = usable.filter((r) => r.category_id === cat.id);
        if (rows.length === 0) continue;
        rowsByCategory[cat.id] = sortRecordsSequentially(rows, cat.fields).map((r) => ({
          ...r.values,
          __department: r.department_id || "",
          ...(typeof r.source_row === "number" ? { __sourceRow: r.source_row } : {}),
          ...(severalDepartments ? { [extraColumnKey(0)]: deptById.get(r.department_id || "")?.name || "" } : {}),
        }));
        if (severalDepartments) extraColumns[cat.id] = ["Department"];
      }
      const { formulaResults } = SafeExcelEvaluator.evaluateModule(mod.code, moduleSheets, rowsByCategory);
      const exportRows = Object.fromEntries(Object.entries(rowsByCategory).filter(([id]) => exportIds.has(id)));

      let outputBuffer: Buffer;
      try {
        if (!templateBuffer) throw new Error("no template");
        // Emptied first, so nothing typed into the uploaded workbook itself can be mistaken for data.
        const empty = await ExcelEngine.exportBlankTemplate(
          templateBuffer,
          exportSheets,
          loadOfficialTemplates(exportSheets.map((c) => c.name))
        );
        outputBuffer = await ExcelEngine.exportFromOfficialTemplate(empty, mod.code, exportRows, exportSheets, {
          restrictToProvidedCategories: true,
          calculatedValues: formulaResults,
          extraColumns,
        });
      } catch {
        outputBuffer = await ExcelEngine.generateCleanTemplateWorkbook(
          mod.code,
          exportRows,
          null,
          activeModules,
          exportSheets
        );
      }

      await getAdminSupabaseClient()
        ?.from("nirf_audit")
        .insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: deptId,
          category_id: exportSheets[0].id,
          action: "workbook.exported",
        })
        .then(
          () => undefined,
          () => undefined
        );

      const deptCode = deptId ? deptById.get(deptId)?.code : null;
      const fileName = `${deptCode ? `${excelSafeName(deptCode)}_` : ""}${excelSafeName(mod.code)}_Official_Data.xlsx`;
      return new NextResponse(new Uint8Array(outputBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "X-Rows-Exported": String(exported.length),
          "X-Rows-Waiting": String(waiting),
          "Cache-Control": "no-store",
        },
      });
    };

    if (operation === "export-consolidated") {
      // College-wide export of one template: every department's rows in one workbook.
      if (membership.role !== "super_admin" && membership.role !== "dean") {
        return NextResponse.json(
          { error: "Only the Dean and Super Admin can export college consolidated data." },
          { status: 403 }
        );
      }
      const group = buildTemplateGroups(activeModules, activeCategories).find((g) =>
        g.moduleCodes.includes(mod.code)
      );
      const baseMod = group && activeModules.find((m) => m.code === group.baseModuleCode);
      if (!group || !baseMod) {
        return NextResponse.json({ error: "Unknown Excel template" }, { status: 404 });
      }
      const baseCats = activeCategories.filter((c) => c.module === baseMod.code);
      const groupCats = activeCategories.filter((c) => group.moduleCodes.includes(c.module));
      const groupCatIds = groupCats
        .filter((c) => c.view !== "guidance" && c.view !== "analytics")
        .map((c) => c.id);

      const visibleExportStages = getVisibleApprovalStagesForRole(membership.role);
      const [deptRes, recordsRes, templateBuffer] = await Promise.all([
        loadActiveDepartments(client),
        groupCatIds.length
          ? fetchAllRecordsPaginated(
              (from, to) => {
                let q = client
                  .from("nirf_records")
                  .select("id,category_id,department_id,values,source_row,created_at")
                  .in("category_id", groupCatIds)
                  .in("approval_stage", visibleExportStages)
                  .is("deleted_at", null)
                  .order("created_at", { ascending: true })
                  .order("id", { ascending: true })
                  .range(from, to);
                if (cycleId) q = q.eq("cycle_id", cycleId);
                return q;
              },
              100000
            )
          : Promise.resolve({ data: [] as unknown[] }),
        loadModuleTemplate(baseMod),
      ]);

      // Optional: only the departments the user ticked (comma-separated ids). Empty = all.
      const onlyDepts = new Set(
        String(form.get("departments") || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
      type ConsolidatedRecord = Parameters<typeof consolidateGroupRecords>[0]["records"][number];
      const groupRecords = ((recordsRes.data || []) as ConsolidatedRecord[]).filter(
        (r) => onlyDepts.size === 0 || (r.department_id != null && onlyDepts.has(r.department_id))
      );
      const merged = consolidateGroupRecords({
        baseCategories: baseCats,
        groupCategories: groupCats,
        records: groupRecords,
        departments: (deptRes.data || []) as Array<{ id: string; code: string; name: string }>,
      });

      let outputBuffer: Buffer;
      try {
        if (!templateBuffer) throw new Error("no template");
        outputBuffer = await ExcelEngine.exportFromOfficialTemplate(
          templateBuffer,
          baseMod.code,
          merged.rows,
          baseCats,
          { clearExistingDataRows: true, dropRepeatedTemplateTotals: true, extraColumns: merged.extraColumns }
        );
      } catch {
        outputBuffer = await ExcelEngine.generateCleanTemplateWorkbook(
          baseMod.code,
          merged.rows,
          null,
          activeModules,
          baseCats
        );
      }

      const adminForAudit = getAdminSupabaseClient();
      if (adminForAudit) {
        await adminForAudit
          .from("nirf_audit")
          .insert({
            actor_id: membership.user_id,
            actor_role: membership.actualRole,
            department_id: null,
            category_id: baseCats[0]?.id || null,
            action: "workbook.exported",
            after_values: {
              consolidated: true,
              template: group.code,
              modules: group.moduleCodes.length,
              departments: onlyDepts.size ? [...onlyDepts] : "all",
            },
          })
          .then(
            () => undefined,
            () => undefined
          );
      }

      const fileName = `College_Consolidated_${group.code}_${excelSafeName(group.label)}.xlsx`;
      return new NextResponse(new Uint8Array(outputBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (operation === "export-data") {
      return exportFilledData();
    }

    if (operation === "export") {
      if (membership.role === "developer") {
        return NextResponse.json(
          { error: "Developer role is not authorized to export institutional workbooks." },
          { status: 403 }
        );
      }

      const effectiveDeptId =
        membership.role === "department_admin" ||
        membership.role === "coordinator" ||
        membership.role === "faculty"
          ? membership.department_id
          : requestedDeptId || null;

      const exportCategories = category
        ? [category]
        : scopedActiveCategories.filter((c) => c.module === mod.code);
      const moduleCategoryIds = exportCategories.map((c) => c.id);
      const isCoordinatorTemplateOnly =
        membership.role === "coordinator" || membership.role === "faculty";

      // The department name, the records and the template are independent: fetch them together.
      const deptCodePromise: Promise<string | null> = effectiveDeptId
        ? Promise.resolve(
            client.from("nirf_departments").select("code").eq("id", effectiveDeptId).single()
          ).then((r) => (r.data as { code?: string } | null)?.code || null)
        : Promise.resolve(null);

      const visibleExportStages = getVisibleApprovalStagesForRole(membership.role);
      const recordsPromise =
        !isCoordinatorTemplateOnly && moduleCategoryIds.length > 0
          ? fetchAllRecordsPaginated(
              (from, to) => {
                let recordsQuery = client
                  .from("nirf_records")
                  .select("id,category_id,values,source_row,created_at,updated_at")
                  .in("category_id", moduleCategoryIds)
                  .in("approval_stage", visibleExportStages)
                  .is("deleted_at", null)
                  .order("created_at", { ascending: true })
                  .order("id", { ascending: true })
                  .range(from, to);
                if (cycleId) recordsQuery = recordsQuery.eq("cycle_id", cycleId);
                if (effectiveDeptId) recordsQuery = recordsQuery.eq("department_id", effectiveDeptId);
                return recordsQuery;
              },
              20000
            )
          : Promise.resolve(null);

      const templatePromise = loadModuleTemplate(mod);

      const auditPromise = (async () => {
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        if (!serviceKey || !supabaseUrl) return;
        try {
          const adminClient = createSupabaseAdmin(supabaseUrl, serviceKey);
          await adminClient.from("nirf_audit").insert({
            actor_id: membership.user_id,
            actor_role: membership.actualRole,
            department_id: effectiveDeptId,
            category_id: category?.id || moduleCategoryIds[0],
            action: "workbook.exported",
          });
        } catch {
          // Ignore non-critical audit insert error
        }
      })();

      const [authDeptCode, recordsRes, templateBuffer] = await Promise.all([
        deptCodePromise,
        recordsPromise,
        templatePromise,
      ]);

      const scopedRecordsByCategory: Record<string, Array<Record<string, string | number>>> = {};
      const rawRowsByCategory: Record<
        string,
        Array<{ values: Record<string, string | number>; updated_at?: string }>
      > = {};
      if (recordsRes) {
        for (const row of recordsRes.data || []) {
          const cid = String((row as { category_id?: string }).category_id || "");
          if (!rawRowsByCategory[cid]) {
            rawRowsByCategory[cid] = [];
          }
          const vals = (row as { values?: unknown }).values;
          if (vals && typeof vals === "object") {
            rawRowsByCategory[cid].push(
              row as { values: Record<string, string | number>; updated_at?: string }
            );
          }
        }
        for (const cat of exportCategories) {
          const catRows = rawRowsByCategory[cat.id];
          if (!catRows || catRows.length === 0) continue;
          const isSummaryLike =
            cat.view === "mixed" ||
            ((cat.formulaSpecs?.length ?? 0) > 0 && /dashboard|summary|denominator/i.test(cat.name));
          scopedRecordsByCategory[cat.id] = sortRecordsSequentially(
            catRows,
            cat.fields
          ).map((r) => {
            const sr = (r as { source_row?: unknown }).source_row;
            if (isSummaryLike && typeof sr === "number" && Number.isFinite(sr) && sr > 0) {
              return { ...r.values, __sourceRow: sr } as Record<string, string | number>;
            }
            return r.values;
          });
        }
      }

      let outputBuffer: Buffer;
      if (templateBuffer) {
        try {
          // Faculty and Coordinators enter the data themselves: their template is always blank.
          outputBuffer = isCoordinatorTemplateOnly
            ? await ExcelEngine.exportBlankTemplate(
                templateBuffer,
                exportCategories,
                loadOfficialTemplates(exportCategories.map((c) => c.name))
              )
            : await ExcelEngine.exportFromOfficialTemplate(
                templateBuffer,
                mod.code,
                scopedRecordsByCategory,
                exportCategories,
                { restrictToProvidedCategories: Boolean(category), clearExistingDataRows: true }
              );
        } catch {
          outputBuffer = await ExcelEngine.generateCleanTemplateWorkbook(
            mod.code,
            scopedRecordsByCategory,
            authDeptCode,
            activeModules,
            exportCategories
          );
        }
      } else {
        outputBuffer = await ExcelEngine.generateCleanTemplateWorkbook(
          mod.code,
          scopedRecordsByCategory,
          authDeptCode,
          activeModules,
          exportCategories
        );
      }

      await auditPromise;

      const safeCatSlug = category
        ? `${category.name.replace(/[^a-zA-Z0-9_-]+/g, "_")}_Template.xlsx`
        : mod.filename;
      const downloadName = authDeptCode ? `${authDeptCode}_${safeCatSlug}` : safeCatSlug;

      return new NextResponse(new Uint8Array(outputBuffer), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${downloadName}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (
      operation === "preview" ||
      operation === "commit" ||
      operation === "preview-workbook" ||
      operation === "commit-workbook"
    ) {
      if (!canWrite(membership.role)) {
        return NextResponse.json({ error: "Your role has read-only access." }, { status: 403 });
      }

      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Choose a valid Excel workbook (.xlsx / .xls)" }, { status: 400 });
      }
      if (!/\.(xlsx|xls|xlsm)$/i.test(file.name)) {
        return NextResponse.json({ error: "Only Excel workbooks (.xlsx, .xls, .xlsm) are accepted" }, { status: 400 });
      }

      const isDeptScopedRole =
        membership.role === "department_admin" ||
        membership.role === "coordinator" ||
        membership.role === "faculty";
      if (isDeptScopedRole && !membership.department_id) {
        return NextResponse.json(
          { error: "Your account is missing an owning department assignment." },
          { status: 403 }
        );
      }

      let authDeptCode: string | null = null;
      let authDeptName: string | null = null;
      const effectiveDeptId = isDeptScopedRole
        ? membership.department_id
        : requestedDeptId || null;

      if (effectiveDeptId) {
        const deptQuery = await client
          .from("nirf_departments")
          .select("code,name")
          .eq("id", effectiveDeptId)
          .single();
        authDeptCode = deptQuery.data?.code || null;
        authDeptName = deptQuery.data?.name || null;
      }

      const buffer = Buffer.from(await file.arrayBuffer());

      // Multi-sheet Full Workbook Import Path
      if (operation === "preview-workbook" || operation === "commit-workbook") {
        const wbValidation = await ExcelEngine.validateFullWorkbook(
          buffer,
          mod.code,
          membership.role,
          authDeptCode,
          authDeptName,
          coordinatorAssignedIds,
          activeCategories
        );

        if (operation === "preview-workbook") {
          return NextResponse.json({
            added: wbValidation.addedCount,
            rejected: wbValidation.rejectedCount,
            isValid: wbValidation.isValid,
            errors: wbValidation.errors.map(
              (e) => `${e.sheet}!${e.coordinate}: ${e.message}`
            ),
            sheets: wbValidation.sheetResults.map((s) => ({
              categoryId: s.categoryId,
              sheetName: s.sheetName,
              status: s.status,
              note: s.note,
              addedCount: s.addedCount,
              rejectedCount: s.rejectedCount,
            })),
          });
        }

        if (!wbValidation.isValid) {
          return NextResponse.json(
            { error: "Workbook import blocked due to validation errors. Resolve staged errors first." },
            { status: 400 }
          );
        }
        if (!cycleId) {
          return NextResponse.json(
            { error: "Select an assessment cycle before committing." },
            { status: 400 }
          );
        }

        let committed = 0;
        let skippedDuplicates = 0;
        let cleanedDuplicates = 0;
        const sheetBreakdown: Array<{
          sheetName: string;
          committed: number;
          skippedDuplicates: number;
          cleanedDuplicates: number;
        }> = [];
        let allDepartmentsCache: SimpleDepartmentRef[] | null = null;
        const pipelineSettings = await loadPipelineSettings(
          getAdminSupabaseClient() || client,
          { forceFresh: true }
        );
        const initialApprovalStage = resolveInitialApprovalStage(
          membership.actualRole,
          pipelineSettings
        );

        for (const sheetRes of wbValidation.sheetResults) {
          if (sheetRes.status !== "valid" || sheetRes.addedCount === 0) continue;
          const sheetCat = activeCategories.find((c) => c.id === sheetRes.categoryId);
          if (!sheetCat) continue;

          const schema = recordSchema(sheetCat);
          const payloads: Array<{ rowIndex: number; data: Record<string, unknown> }> = [];

          for (const row of sheetRes.previewRows) {
            if (row.status !== "valid") continue;
            const parsed = schema.safeParse(row.values);
            if (!parsed.success) {
              return NextResponse.json(
                {
                  error: `${sheetRes.sheetName} Row ${row.rowIndex}: ${parsed.error.issues[0]?.message}`,
                },
                { status: 400 }
              );
            }
            payloads.push({ rowIndex: row.rowIndex, data: parsed.data });
          }

          const targetDept = sheetCat.scope === "institutional" ? null : effectiveDeptId;
          const bulkAdmin = getAdminSupabaseClient();

          let resolvedBulkItems: Array<{
            departmentId: string | null;
            values: Record<string, unknown>;
            sourceRow?: number | null;
          }> | null = null;
          if (sheetCat.scope !== "institutional" && !targetDept) {
            if (!bulkAdmin) {
              return NextResponse.json(
                { error: `${sheetRes.sheetName}: Select a department scope filter before importing a department-scoped workbook.` },
                { status: 400 }
              );
            }
            if (!allDepartmentsCache) {
              allDepartmentsCache = (await loadActiveDepartments(bulkAdmin)).data || [];
            }
            const deptFieldKey = sheetCat.fields.find((f) => f.department)?.key;
            resolvedBulkItems = payloads.flatMap((p) =>
              resolveDepartmentTargetsForRow(p.data, deptFieldKey, allDepartmentsCache || [], true).map(
                (t) => ({ ...t, sourceRow: p.rowIndex })
              )
            );
          }

          let sheetCommitted = 0;
          let sheetSkipped = 0;
          let sheetCleaned = 0;
          if (bulkAdmin) {
            const bulk = await bulkInsertPortalRecordsOrdered({
              adminClient: bulkAdmin,
              userId: membership.user_id,
              actorRole: membership.actualRole,
              category: sheetCat,
              cycleId,
              approvalStage: initialApprovalStage,
              items:
                resolvedBulkItems ||
                payloads.map((p) => ({
                  departmentId: targetDept || null,
                  values: p.data,
                  sourceRow: p.rowIndex,
                })),
            });
            if (bulk.error) {
              return NextResponse.json(
                { error: `${sheetRes.sheetName}: ${bulk.error}` },
                { status: 409 }
              );
            }
            sheetCommitted = bulk.inserted;
            sheetSkipped = bulk.skippedDuplicates;
            sheetCleaned = bulk.cleanedExcess;
            committed += bulk.inserted;
            skippedDuplicates += bulk.skippedDuplicates;
            cleanedDuplicates += bulk.cleanedExcess;
          } else {
            const existingRes = await fetchAllRecordsPaginated<{
              id: string;
              department_id: string | null;
              values: Record<string, unknown>;
              revision: number;
            }>((from, to) => {
              let q = client
                .from("nirf_records")
                .select("id,department_id,values,revision")
                .eq("category_id", sheetCat.id)
                .eq("cycle_id", cycleId)
                .is("deleted_at", null)
                .range(from, to);
              q = targetDept ? q.eq("department_id", targetDept) : q.is("department_id", null);
              return q;
            });
            const incomingWithMeta = payloads.map((p) => ({
              rowIndex: p.rowIndex,
              departmentId: targetDept || null,
              values: p.data,
            }));
            const plan = planDeduplicatedBulkInsert(existingRes.data, incomingWithMeta);
            sheetSkipped = plan.skippedDuplicates;
            skippedDuplicates += plan.skippedDuplicates;

            for (const item of plan.itemsToInsert) {
              const saveRes = await userClient.rpc("nirf_save_record", {
                p_category: sheetCat.id,
                p_cycle: cycleId,
                p_department: targetDept,
                p_values: item.values,
                p_id: null,
                p_revision: null,
                p_delete: false,
              });
              if (saveRes.error) {
                const errText = saveRes.error.message || "Failed to save record";
                return NextResponse.json(
                  { error: `${sheetRes.sheetName} Row ${item.rowIndex}: ${errText}` },
                  { status: 409 }
                );
              }
              sheetCommitted++;
              committed++;
            }
            sheetCleaned = await archiveSupersededRows(
              userClient, sheetCat.id, cycleId, targetDept, existingRes.data, plan.supersededIds
            );
            cleanedDuplicates += sheetCleaned;
          }
          sheetBreakdown.push({
            sheetName: sheetRes.sheetName,
            committed: sheetCommitted,
            skippedDuplicates: sheetSkipped,
            cleanedDuplicates: sheetCleaned,
          });
        }

        return NextResponse.json({
          ok: true,
          committed,
          skippedDuplicates,
          cleanedDuplicates,
          sheetBreakdown,
          approvalStage: initialApprovalStage,
        });
      }

      // Single-Category Import Path
      if (!category) {
        return NextResponse.json({ error: "Unknown source category" }, { status: 404 });
      }
      if (category.view === "guidance" || category.view === "analytics") {
        return NextResponse.json({ error: "Target category is read-only." }, { status: 400 });
      }
      if (isDeptScopedRole && category.scope !== "verified-department-and-category-assignment") {
        return NextResponse.json(
          { error: "Institutional scope categories are editable by Super Admin only." },
          { status: 403 }
        );
      }
      if (category.scope === "verified-department-and-category-assignment" && !effectiveDeptId) {
        return NextResponse.json(
          { error: "Select the owning department before importing." },
          { status: 400 }
        );
      }

      const validation = await ExcelEngine.validateImport(
        buffer,
        category.module,
        authDeptCode,
        category.id,
        authDeptName,
        activeCategories
      );

      if (operation === "preview") {
        return NextResponse.json({
          added: validation.addedCount,
          updated: validation.modifiedCount,
          unchanged: 0,
          rejected: validation.rejectedCount,
          isValid: validation.isValid,
          errors: validation.errors.map(
            (e) => `${e.sheet}!${e.coordinate}: ${e.message}`
          ),
        });
      }

      if (!validation.isValid) {
        return NextResponse.json(
          { error: "Import blocked due to validation errors. Resolve staged errors first." },
          { status: 400 }
        );
      }
      if (!cycleId) {
        return NextResponse.json(
          { error: "Select an assessment cycle before committing." },
          { status: 400 }
        );
      }

      const schema = recordSchema(category);
      const validPayloads: Array<{ rowIndex: number; data: Record<string, unknown> }> = [];
      for (const row of validation.previewRows) {
        if (row.status !== "valid") continue;
        const parsed = schema.safeParse(row.values);
        if (!parsed.success) {
          return NextResponse.json(
            { error: `Row ${row.rowIndex}: ${parsed.error.issues[0]?.message}` },
            { status: 400 }
          );
        }
        validPayloads.push({ rowIndex: row.rowIndex, data: parsed.data });
      }

      let committed = 0;
      let skippedDuplicates = 0;
      let cleanedDuplicates = 0;
      const targetDept = category.scope === "institutional" ? null : effectiveDeptId;
      const bulkAdminSingle = getAdminSupabaseClient();
      const pipelineSettingsSingle = await loadPipelineSettings(
        bulkAdminSingle || client,
        { forceFresh: true }
      );
      const initialStageSingle = resolveInitialApprovalStage(
        membership.actualRole,
        pipelineSettingsSingle
      );

      if (bulkAdminSingle) {
        const bulk = await bulkInsertPortalRecordsOrdered({
          adminClient: bulkAdminSingle,
          userId: membership.user_id,
          actorRole: membership.actualRole,
          category,
          cycleId,
          approvalStage: initialStageSingle,
          items: validPayloads.map((p) => ({
            departmentId: targetDept || null,
            values: p.data,
            sourceRow: p.rowIndex,
          })),
        });
        if (bulk.error) {
          return NextResponse.json({ error: bulk.error }, { status: 409 });
        }
        committed = bulk.inserted;
        skippedDuplicates = bulk.skippedDuplicates;
        cleanedDuplicates = bulk.cleanedExcess;
      } else {
        const existingRes = await fetchAllRecordsPaginated<{
          id: string;
          department_id: string | null;
          values: Record<string, unknown>;
          revision: number;
        }>((from, to) => {
          let q = client
            .from("nirf_records")
            .select("id,department_id,values,revision")
            .eq("category_id", category.id)
            .eq("cycle_id", cycleId)
            .is("deleted_at", null)
            .range(from, to);
          q = targetDept ? q.eq("department_id", targetDept) : q.is("department_id", null);
          return q;
        });
        const plan = planDeduplicatedBulkInsert(
          existingRes.data,
          validPayloads.map((p) => ({
            rowIndex: p.rowIndex,
            departmentId: targetDept || null,
            values: p.data,
          }))
        );
        skippedDuplicates = plan.skippedDuplicates;

        for (const item of plan.itemsToInsert) {
          const saveRes = await userClient.rpc("nirf_save_record", {
            p_category: category.id,
            p_cycle: cycleId,
            p_department: targetDept,
            p_values: item.values,
            p_id: null,
            p_revision: null,
            p_delete: false,
          });
          if (saveRes.error) {
            const errText = saveRes.error.message || "Failed to save record";
            return NextResponse.json(
              { error: `Commit aborted at row ${item.rowIndex}: ${errText}` },
              { status: 409 }
            );
          }
          committed++;
        }
        cleanedDuplicates = await archiveSupersededRows(
          userClient, category.id, cycleId, targetDept, existingRes.data, plan.supersededIds
        );
      }

      return NextResponse.json({
        ok: true,
        committed,
        skippedDuplicates,
        cleanedDuplicates,
        approvalStage: initialStageSingle,
      });
    }

    return NextResponse.json({ error: "Unsupported operation" }, { status: 400 });
  } catch (err) {
    const isClientValidation = err instanceof ExcelClientValidationError;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Workbook processing failed." },
      { status: isClientValidation ? err.status : 500 }
    );
  }
}

/**
 * Archives old single-date copies of rows that a re-upload brought back with every date
 * ("15/2/2025, 06/09/2025"), so the record is not shown twice. Archived rows can be restored.
 */
async function archiveSupersededRows(
  userClient: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }> },
  categoryId: string,
  cycleId: string,
  department: string | null | undefined,
  existing: Array<{ id: string; values: Record<string, unknown>; revision: number }>,
  ids: string[]
): Promise<number> {
  let archived = 0;
  for (const id of ids) {
    const row = existing.find((r) => r.id === id);
    if (!row) continue;
    const res = await userClient.rpc("nirf_save_record", {
      p_category: categoryId,
      p_cycle: cycleId,
      p_department: department || null,
      p_values: row.values,
      p_id: row.id,
      p_revision: row.revision,
      p_delete: true,
    });
    if (!res.error) archived++;
  }
  return archived;
}

function excelSafeName(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 80);
}

/**
 * Excel templates rarely change, but the all-departments ZIP asks for the same one up to 16
 * times. Warm server instances keep each downloaded template, keyed by its storage path and
 * content hash, so a re-uploaded template is fetched fresh.
 */

/** The bundled official workbooks that contain any of these worksheets (for their printed labels). */
function loadOfficialTemplates(sheetNames: string[]): Buffer[] {
  const wanted = new Set(sheetNames.map((n) => n.trim().toLowerCase().slice(0, 31)));
  const codes = new Set(
    officialCategories.filter((c) => wanted.has(c.name.trim().toLowerCase().slice(0, 31))).map((c) => c.module)
  );
  return officialModules
    .filter((m) => codes.has(m.code))
    .map((m) => path.resolve(process.cwd(), "src", "templates", "excels", m.filename))
    .filter((file) => fs.existsSync(file))
    .map((file) => fs.readFileSync(file));
}
