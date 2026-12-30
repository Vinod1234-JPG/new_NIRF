import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, sameOrigin, readClientFor, withAdminPowers } from "@/features/portal/server";
import { ExcelClientValidationError, ExcelEngine } from "@/lib/excel/excel-engine";
import { checkRateLimit } from "@/lib/rate-limit";
import { readUploadForm } from "@/lib/upload-limit";
import {
  MAX_EXCEL_MODULES,
  deduplicateModuleCode,
  deriveExcelModuleMeta,
  normalizeModuleCode,
  recordSchema,
} from "@/features/portal/model";
import {
  bulkInsertPortalRecordsOrdered,
  clearReplacedCategoryRecords,
  filterSnapshotForMembership,
  getAdminSupabaseClient,
  loadCustomModulesSnapshot,
  loadPipelineSettings,
  resolveDepartmentTargetsForRow,
  saveCustomModulesSnapshot,
} from "@/features/portal/custom-modules-server";
import {
  archiveModules,
  listRemovedModules,
  loadActiveDepartments,
  restoreRemovedModule,
  unarchiveCategories,
} from "@/features/portal/archive-server";
import { resolveInitialApprovalStage } from "@/features/portal/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const preferredRegion = "bom1";

const uuid = z.string().uuid();

export async function GET() {
  try {
    const { client: userClient, membership: rawMembership } = await identity();
    if (!userClient || !rawMembership) {
      return NextResponse.json({ modules: [], categories: [] });
    }
    const membership = withAdminPowers(rawMembership);
    const client = readClientFor(rawMembership, userClient, getAdminSupabaseClient());
    const snapshot = await loadCustomModulesSnapshot(client);
    let assignedIds: string[] | undefined;
    if (membership.role === "coordinator" || membership.role === "faculty") {
      const assignRes = await client
        .from("nirf_assignments")
        .select("category_id")
        .eq("user_id", membership.user_id);
      assignedIds = (assignRes.data || []).map((a) => a.category_id);
    }
    const scoped = filterSnapshotForMembership(snapshot, membership, assignedIds);
    return NextResponse.json(
      { ...scoped, limit: MAX_EXCEL_MODULES },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ modules: [], categories: [] });
  }
}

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

    const rl = checkRateLimit(`modules:${membership.user_id}`, 250, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    if (!["super_admin", "department_admin", "dean"].includes(membership.role)) {
      return NextResponse.json(
        {
          error:
            "Only Super Admin, Dean, or Department HOD can manage or update Excel templates.",
        },
        { status: 403 }
      );
    }

    const adminClient = getAdminSupabaseClient();
    if (!adminClient) {
      return NextResponse.json(
        {
          error:
            "SUPABASE_SERVICE_ROLE_KEY is required on the server to register dynamic Excel modules.",
        },
        { status: 503 }
      );
    }

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => null);
      const isRemoveAction = ["remove", "remove-all", "list-removed", "restore"].includes(body?.action);
      const canRemove = membership.role === "super_admin" || membership.role === "dean";

      if (isRemoveAction) {
        if (!canRemove) {
          return NextResponse.json(
            { error: "Only Super Admin or Dean can remove or restore institutional Excel modules." },
            { status: 403 }
          );
        }
      } else if (membership.role !== "super_admin") {
        return NextResponse.json(
          { error: "Only Super Admin can allocate or configure institutional modules." },
          { status: 403 }
        );
      }
      if (body?.action === "remove") {
        const targetCode = String(body.moduleCode || "").trim().toUpperCase();
        if (!targetCode) {
          return NextResponse.json({ error: "Module code is required." }, { status: 400 });
        }

        const current = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });
        const removedModules = current.modules.filter((m) => m.code === targetCode);
        if (removedModules.length === 0) {
          return NextResponse.json({ error: `Module ${targetCode} not found.` }, { status: 404 });
        }
        const nextModules = current.modules.filter((m) => m.code !== targetCode);
        const nextCategories = current.categories.filter((c) => c.module !== targetCode);

        const archived = await archiveModules({
          adminClient,
          userId: membership.user_id,
          actorRole: membership.actualRole,
          modules: removedModules,
          categories: current.categories.filter((c) => c.module === targetCode),
          auditAction: "module.removed",
          auditDetails: { moduleCode: targetCode },
        });
        if (archived.error) {
          return NextResponse.json(
            { error: archived.error },
            { status: archived.migrationMissing ? 503 : 500 }
          );
        }

        const { error: cfgErr } = await saveCustomModulesSnapshot(
          adminClient,
          membership.user_id,
          nextModules,
          nextCategories
        );
        if (cfgErr) {
          return NextResponse.json(
            { error: "The module's data was archived, but it is still listed. Try again." },
            { status: 500 }
          );
        }

        return NextResponse.json({
          ok: true,
          modules: nextModules,
          categories: nextCategories,
          archivedRecords: archived.archivedRecords,
        });
      }

      if (body?.action === "remove-all") {
        const current = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });

        const archived = await archiveModules({
          adminClient,
          userId: membership.user_id,
          actorRole: membership.actualRole,
          modules: current.modules,
          categories: current.categories,
          everything: true,
          auditAction: "module.removed_all",
          auditDetails: { removedModules: current.modules.length },
        });
        if (archived.error) {
          return NextResponse.json(
            { error: archived.error },
            { status: archived.migrationMissing ? 503 : 500 }
          );
        }

        const { error: cfgErr } = await saveCustomModulesSnapshot(
          adminClient,
          membership.user_id,
          [],
          []
        );
        if (cfgErr) {
          return NextResponse.json(
            { error: "The data was archived, but the modules are still listed. Try again." },
            { status: 500 }
          );
        }

        return NextResponse.json({
          ok: true,
          modules: [],
          categories: [],
          removedModules: current.modules.length,
          archivedRecords: archived.archivedRecords,
        });
      }

      if (body?.action === "list-removed") {
        const current = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });
        const { removed, error: listErr } = await listRemovedModules(adminClient, current.modules);
        return listErr
          ? NextResponse.json({ error: `Removed modules could not be loaded. (${listErr})` }, { status: 500 })
          : NextResponse.json({ ok: true, removed });
      }

      if (body?.action === "restore") {
        const auditId = Number(body.auditId);
        const moduleCode = String(body.moduleCode || "").trim().toUpperCase();
        if (!Number.isSafeInteger(auditId) || auditId < 1 || !moduleCode) {
          return NextResponse.json({ error: "Choose a removed module to restore." }, { status: 400 });
        }
        const current = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });
        const restored = await restoreRemovedModule({
          adminClient,
          userId: membership.user_id,
          actorRole: membership.actualRole,
          auditId,
          moduleCode,
          current,
          saveRegistry: (modules, categories) =>
            saveCustomModulesSnapshot(adminClient, membership.user_id, modules, categories),
        });
        return restored.error
          ? NextResponse.json({ error: restored.error }, { status: restored.status })
          : NextResponse.json({ ok: true, moduleCode, restoredRecords: restored.restoredRecords });
      }

      if (body?.action === "allocate") {
        const targetCode = String(body.moduleCode || "").trim().toUpperCase();
        if (!targetCode) {
          return NextResponse.json({ error: "Module code is required." }, { status: 400 });
        }

        const rawDepts = Array.isArray(body.departmentIds) ? body.departmentIds : [];
        const validDeptIds = Array.from(
          new Set(
            rawDepts
              .map((d: unknown) => String(d || "").trim())
              .filter((d: string) => uuid.safeParse(d).success)
          )
        ) as string[];

        const current = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });
        const found = current.modules.some((m) => m.code === targetCode);
        if (!found) {
          return NextResponse.json({ error: `Module ${targetCode} not found.` }, { status: 404 });
        }

        const nextModules = current.modules.map((m) =>
          m.code === targetCode ? { ...m, departmentIds: validDeptIds } : m
        );

        const { error: cfgErr } = await saveCustomModulesSnapshot(
          adminClient,
          membership.user_id,
          nextModules,
          current.categories
        );

        if (cfgErr) {
          return NextResponse.json(
            { error: "Unable to save module department allocation." },
            { status: 500 }
          );
        }

        await adminClient.from("nirf_audit").insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          action: "module.allocated",
        });

        return NextResponse.json({
          ok: true,
          modules: nextModules,
          categories: current.categories,
        });
      }

      return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
    }

    if (!["super_admin", "department_admin"].includes(membership.role)) {
      return NextResponse.json(
        { error: "Only Super Admin or Department HOD can upload or update Excel templates." },
        { status: 403 }
      );
    }

    const upload = await readUploadForm(request);
    if (upload.response) return upload.response;
    const form = upload.form;
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Select a valid Excel workbook (.xlsx / .xls)." }, { status: 400 });
    }
    if (!/\.(xlsx|xls|xlsm)$/i.test(file.name)) {
      return NextResponse.json(
        { error: "Only Excel workbooks (.xlsx, .xls, .xlsm) are supported." },
        { status: 400 }
      );
    }

    const rawCode = String(form.get("code") || "").trim();
    const rawName = String(form.get("name") || "").trim();
    const description = String(form.get("description") || "").trim();
    const weight = Number(form.get("weight") || 0);
    const scope =
      String(form.get("scope") || "") === "institutional"
        ? "institutional"
        : "verified-department-and-category-assignment";
    const importRows = String(form.get("importRows") || "false") === "true";
    const replaceExisting = String(form.get("replaceExisting") || "false") === "true";
    const syncReplaceRows = String(form.get("syncReplaceRows") || "false") === "true";
    const updateTargetCode = normalizeModuleCode(String(form.get("updateTargetCode") || "").trim());
    const cycleId = String(form.get("cycleId") || "").trim();
    const departmentId = String(form.get("departmentId") || "").trim();
    const rawDeptIdsJson = String(form.get("departmentIds") || "").trim();
    let explicitDeptIds: string[] = [];
    if (rawDeptIdsJson) {
      try {
        const parsedIds = JSON.parse(rawDeptIdsJson);
        if (Array.isArray(parsedIds)) {
          explicitDeptIds = parsedIds
            .map((d) => String(d || "").trim())
            .filter((d) => uuid.safeParse(d).success);
        }
      } catch {
        // ignore invalid JSON
      }
    }
    if (
      explicitDeptIds.length === 0 &&
      departmentId &&
      departmentId !== "__ALL__" &&
      uuid.safeParse(departmentId).success
    ) {
      explicitDeptIds = [departmentId];
    }

    const isHodUser = membership.role === "department_admin";
    if (isHodUser && !membership.department_id) {
      return NextResponse.json(
        { error: "Your HOD account is missing a department assignment." },
        { status: 403 }
      );
    }

    const current = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });
    const updateTargetMod = updateTargetCode
      ? current.modules.find((m) => m.code === updateTargetCode)
      : undefined;

    if (updateTargetCode && !updateTargetMod) {
      return NextResponse.json(
        { error: `Module ${updateTargetCode} was not found for template update.` },
        { status: 404 }
      );
    }

    if (isHodUser && updateTargetMod) {
      const targetDepts = updateTargetMod.departmentIds || [];
      const ownsTarget =
        targetDepts.length === 1 && targetDepts[0] === membership.department_id;
      if (!ownsTarget) {
        return NextResponse.json(
          {
            error:
              "Department HODs can only update templates dedicated exclusively to their own department.",
          },
          { status: 403 }
        );
      }
    }

    const allocatedDepartmentIds = isHodUser
      ? [membership.department_id!]
      : scope === "institutional"
      ? []
      : updateTargetMod && explicitDeptIds.length === 0 && !rawDeptIdsJson && !departmentId
      ? updateTargetMod.departmentIds || []
      : Array.from(new Set(explicitDeptIds));

    let deptCodeHint: string | null = null;
    if (allocatedDepartmentIds.length === 1) {
      const { data: dRow } = await adminClient
        .from("nirf_departments")
        .select("code")
        .eq("id", allocatedDepartmentIds[0])
        .maybeSingle();
      deptCodeHint = dRow?.code || null;
    }

    const existingCodes = current.modules.map((m) => m.code);
    const requestedCode = updateTargetMod
      ? updateTargetMod.code
      : rawCode
      ? normalizeModuleCode(rawCode)
      : deriveExcelModuleMeta(file.name, existingCodes, deptCodeHint).code;

    const existingWithCode = current.modules.find((m) => m.code === requestedCode);
    const sameDeptScope = Boolean(
      existingWithCode &&
        JSON.stringify([...(existingWithCode.departmentIds || [])].sort()) ===
          JSON.stringify([...allocatedDepartmentIds].sort())
    );
    const isIntentionalReplace = Boolean(
      updateTargetMod ||
        (existingWithCode &&
          replaceExisting &&
          (sameDeptScope || !isHodUser))
    );

    if (isHodUser && existingWithCode && isIntentionalReplace && !updateTargetMod) {
      const targetDepts = existingWithCode.departmentIds || [];
      if (!(targetDepts.length === 1 && targetDepts[0] === membership.department_id)) {
        return NextResponse.json(
          { error: "Department HODs cannot overwrite modules owned by another department." },
          { status: 403 }
        );
      }
    }

    const moduleCode =
      existingWithCode && !isIntentionalReplace
        ? deduplicateModuleCode(requestedCode, existingCodes)
        : requestedCode || deduplicateModuleCode("MOD", existingCodes);

    if (!isIntentionalReplace && current.modules.length >= MAX_EXCEL_MODULES) {
      return NextResponse.json(
        {
          error: `Excel module limit reached (${MAX_EXCEL_MODULES} of ${MAX_EXCEL_MODULES} modules active). Remove an existing module before adding more.`,
          limit: MAX_EXCEL_MODULES,
        },
        { status: 400 }
      );
    }

    const moduleName = updateTargetMod
      ? rawName || updateTargetMod.name
      : rawName || file.name.replace(/\.(xlsx|xls|xlsm)$/i, "").replace(/[_-]+/g, " ").trim();

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const buffer = await ExcelEngine.ensureCleanXlsxBuffer(rawBuffer);
    const parsed = await ExcelEngine.parseUploadedExcelModule(buffer, {
      moduleCode,
      moduleName,
      description: description || updateTargetMod?.description,
      weight: weight > 0 || !updateTargetMod ? weight : updateTargetMod.weight,
      scope: updateTargetMod ? (updateTargetMod.departmentIds?.length === 0 ? scope : "verified-department-and-category-assignment") : scope,
      filename: file.name,
    });

    // Store original uploaded template cleanly in Supabase Storage (optional fallback if bucket unavailable)
    const bucketName = process.env.SUPABASE_BUCKET_TEMPLATES || "original-templates";
    const storagePath = `custom-modules/${parsed.module.code}_${Date.now()}.xlsx`;
    try {
      const uploadTask = (async () => {
        let { error: uploadErr } = await adminClient.storage
          .from(bucketName)
          .upload(storagePath, buffer, {
            contentType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            upsert: true,
          });
        if (uploadErr && /not found|bucket/i.test(uploadErr.message)) {
          await adminClient.storage
            .createBucket(bucketName, { public: false, fileSizeLimit: 10485760 })
            .catch(() => undefined);
          const retry = await adminClient.storage
            .from(bucketName)
            .upload(storagePath, buffer, {
              contentType:
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              upsert: true,
            });
          uploadErr = retry.error;
        }
        return uploadErr;
      })();
      const timeoutTask = new Promise<{ message: string }>((resolve) =>
        setTimeout(() => resolve({ message: "storage timeout" }), 5000)
      );
      const uploadErr = await Promise.race([uploadTask, timeoutTask]);
      if (!uploadErr) {
        // The previous template file stays in storage.
        parsed.module.storageBucket = bucketName;
        parsed.module.storagePath = storagePath;
      }
    } catch {
      // Storage failure does not block database registration; clean export fallback remains active
    }

    parsed.module.uploadedBy = existingWithCode?.uploadedBy || membership.full_name;
    parsed.module.updatedBy = membership.full_name;
    parsed.module.updatedAt = new Date().toISOString();
    parsed.module.sortOrder =
      existingWithCode && isIntentionalReplace
        ? existingWithCode.sortOrder ?? Math.max(0, current.modules.indexOf(existingWithCode))
        : current.modules.length;
    parsed.module.departmentIds = allocatedDepartmentIds;

    // Register every sheet inside public.nirf_categories so RLS, nirf_save_record, and assignments work natively
    const catRows = parsed.categories.map((c) => ({
      id: c.id,
      module: c.module,
      name: c.name,
      view_kind: c.view,
      scope: c.scope,
      fields: c.fields,
      capacity: c.capacity,
    }));

    const { error: upsertCatErr } = await adminClient
      .from("nirf_categories")
      .upsert(catRows, { onConflict: "id" });

    if (upsertCatErr) {
      return NextResponse.json(
        {
          error: `Could not register worksheets in nirf_categories: ${upsertCatErr.message}`,
        },
        { status: 500 }
      );
    }

    const reopened = await unarchiveCategories(adminClient, catRows.map((c) => c.id));
    if (reopened.error) {
      return NextResponse.json(
        { error: `Could not reopen archived worksheets: ${reopened.error}` },
        { status: 500 }
      );
    }

    const latestSnapshot = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });
    const oldModCategories = latestSnapshot.categories.filter(
      (c) => c.module === parsed.module.code
    );
    const newCatIdSet = new Set(parsed.categories.map((c) => c.id));
    const removedOldCatIds = oldModCategories
      .map((c) => c.id)
      .filter((id) => !newCatIdSet.has(id));
    if (isIntentionalReplace && removedOldCatIds.length > 0) {
      await adminClient.from("nirf_assignments").delete().in("category_id", removedOldCatIds);
    }

    const nextModules = isIntentionalReplace
      ? latestSnapshot.modules.map((m) =>
          m.code === parsed.module.code ? parsed.module : m
        )
      : [...latestSnapshot.modules, parsed.module];
    const nextCategories = [
      ...latestSnapshot.categories.filter((c) => c.module !== parsed.module.code),
      ...parsed.categories,
    ];

    const { error: cfgErr } = await saveCustomModulesSnapshot(
      adminClient,
      membership.user_id,
      nextModules,
      nextCategories
    );

    if (cfgErr) {
      return NextResponse.json(
        { error: `Could not save custom module registry: ${cfgErr}` },
        { status: 500 }
      );
    }

    // Optional immediate import of existing data rows inside the uploaded Excel
    let importedCount = 0;
    let replacedCount = 0;
    let skippedDuplicates = 0;
    let cleanedDuplicates = 0;
    let importWarning: string | null = null;
    // Imported rows follow the same approval chain as every other way of adding rows.
    const approvalStage = resolveInitialApprovalStage(
      membership.actualRole,
      await loadPipelineSettings(adminClient, { forceFresh: true })
    );
    if (importRows && uuid.safeParse(cycleId).success) {
      const isAllDepartments =
        departmentId === "__ALL__" || allocatedDepartmentIds.length !== 1;
      const singleTargetDept =
        allocatedDepartmentIds.length === 1
          ? allocatedDepartmentIds[0]
          : uuid.safeParse(departmentId).success
          ? departmentId
          : null;

      const allDepts = (await loadActiveDepartments(adminClient)).data || [];
      const targetDepartmentsList = isAllDepartments
        ? allocatedDepartmentIds.length > 0
          ? allDepts.filter((d) => allocatedDepartmentIds.includes(d.id))
          : allDepts
        : singleTargetDept
        ? allDepts.filter((d) => d.id === singleTargetDept)
        : [];

      const validation = await ExcelEngine.validateFullWorkbook(
        buffer,
        parsed.module.code,
        "super_admin",
        null,
        null,
        [],
        parsed.categories
      );

      // When replacing/updating a module workbook with syncReplaceRows, replace old portal rows
      // cleanly before inserting the new sheet rows so dashboards reflect updated Excel data cleanly.
      if (isIntentionalReplace && syncReplaceRows) {
        const allModuleCatIds = Array.from(
          new Set([...oldModCategories.map((c) => c.id), ...parsed.categories.map((c) => c.id)])
        );
        const scopedDeptIds = isHodUser
          ? [membership.department_id!]
          : allocatedDepartmentIds.length > 0
          ? allocatedDepartmentIds
          : singleTargetDept
          ? [singleTargetDept]
          : null;
        const clearRes = await clearReplacedCategoryRecords({
          adminClient,
          userId: membership.user_id,
          actorRole: membership.actualRole,
          categoryIds: allModuleCatIds,
          cycleId,
          departmentIds: scopedDeptIds,
        });
        replacedCount = clearRes.cleared;
        if (clearRes.error && !importWarning) {
          importWarning = clearRes.error;
        }
      }

      for (const sheetRes of validation.sheetResults) {
        if (sheetRes.errors.length > 0 && !importWarning) {
          const e0 = sheetRes.errors[0];
          importWarning = `${sheetRes.sheetName} (${e0.coordinate}): ${e0.message}`;
        }
        if (sheetRes.addedCount === 0) continue;
        const sheetCat = parsed.categories.find((c) => c.id === sheetRes.categoryId);
        if (!sheetCat) continue;
        const schema = recordSchema(sheetCat);
        const isInstitutional = sheetCat.scope === "institutional";

        if (!isInstitutional && targetDepartmentsList.length === 0) {
          importWarning = !isAllDepartments && !singleTargetDept
            ? "Workbook registered, but row auto-import requires choosing an owning department (or All Departments) for department-scoped workbooks."
            : "Workbook registered, but no matching departments exist to import rows into.";
          continue;
        }

        const deptFieldKey = sheetCat.fields.find((f) => f.department)?.key;
        const saveItems: Array<{
          departmentId: string | null;
          values: Record<string, unknown>;
          sourceRow?: number | null;
        }> = [];
        for (const row of sheetRes.previewRows) {
          if (row.status !== "valid") continue;
          const ok = schema.safeParse(row.values);
          if (!ok.success) continue;

          if (isInstitutional) {
            saveItems.push({ departmentId: null, values: ok.data, sourceRow: row.rowIndex });
          } else {
            const targets = resolveDepartmentTargetsForRow(
              ok.data,
              deptFieldKey,
              targetDepartmentsList,
              true
            );
            for (const t of targets) {
              saveItems.push({ ...t, sourceRow: row.rowIndex });
            }
          }
        }

        const bulk = await bulkInsertPortalRecordsOrdered({
          adminClient,
          userId: membership.user_id,
          actorRole: membership.actualRole,
          category: sheetCat,
          cycleId,
          approvalStage,
          items: saveItems,
        });
        importedCount += bulk.inserted;
        skippedDuplicates += bulk.skippedDuplicates;
        cleanedDuplicates += bulk.cleanedExcess;
        if (bulk.error && !importWarning) importWarning = bulk.error;
      }
    }

    await adminClient.from("nirf_audit").insert({
      actor_id: membership.user_id,
      actor_role: membership.actualRole,
      category_id: parsed.categories[0]?.id || null,
      action: "module.uploaded",
    });

    return NextResponse.json({
      ok: true,
      module: parsed.module,
      categories: parsed.categories.map(({ id, module: modCode, name, view }) => ({
        id,
        module: modCode,
        name,
        view,
      })),
      sheetSummaries: parsed.sheetSummaries,
      importedCount,
      replacedCount,
      skippedDuplicates,
      cleanedDuplicates,
      importWarning,
      approvalStage,
    });
  } catch (err) {
    const isClientValidation = err instanceof ExcelClientValidationError;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to upload Excel module." },
      { status: isClientValidation ? err.status : 500 }
    );
  }
}
