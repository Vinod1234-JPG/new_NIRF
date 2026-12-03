import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, sameOrigin } from "@/features/portal/server";
import { ExcelEngine } from "@/lib/excel/excel-engine";
import {
  MAX_EXCEL_MODULES,
  deduplicateModuleCode,
  deriveExcelModuleMeta,
  normalizeModuleCode,
  recordSchema,
} from "@/features/portal/model";
import {
  filterSnapshotForMembership,
  getAdminSupabaseClient,
  loadCustomModulesSnapshot,
  resolveDepartmentTargetsForRow,
  saveCustomModulesSnapshot,
  savePortalRecordServer,
  type SimpleDepartmentRef,
} from "@/features/portal/custom-modules-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const uuid = z.string().uuid();

type AdminClient = NonNullable<ReturnType<typeof getAdminSupabaseClient>>;

async function deleteStorageObjects(
  adminClient: AdminClient,
  targetModules: Array<{ storageBucket?: string; storagePath?: string }>,
  evidencePaths: string[]
) {
  const byBucket = new Map<string, string[]>();
  for (const mod of targetModules) {
    if (!mod.storageBucket || !mod.storagePath) continue;
    const list = byBucket.get(mod.storageBucket) || [];
    list.push(mod.storagePath);
    byBucket.set(mod.storageBucket, list);
  }
  if (evidencePaths.length > 0) {
    const evList = byBucket.get("nirf-evidence") || [];
    evList.push(...evidencePaths);
    byBucket.set("nirf-evidence", evList);
  }
  await Promise.allSettled(
    Array.from(byBucket.entries()).map(([bucket, paths]) =>
      adminClient.storage.from(bucket).remove(paths)
    )
  );
}

/**
 * Deletes records, evidence files, assignments, category rows, and template blobs
 * belonging to removed Excel modules in strict foreign-key dependency order.
 */
async function purgeModuleAssetsAndRecords(
  adminClient: AdminClient,
  targetModules: Array<{ storageBucket?: string; storagePath?: string }>,
  categoryIds: string[],
  options: { purgeAllOrphaned?: boolean } = {}
) {
  if (options.purgeAllOrphaned) {
    const { data: evidenceRows } = await adminClient
      .from("nirf_evidence")
      .select("storage_path");
    const evidencePaths = (evidenceRows || [])
      .map((r) => String(r.storage_path || ""))
      .filter(Boolean);

    await deleteStorageObjects(adminClient, targetModules, evidencePaths);

    // Clear child foreign-key tables before categories so no orphan rows remain.
    await adminClient.from("nirf_evidence").delete().not("id", "is", null);
    await adminClient.from("nirf_records").delete().not("id", "is", null);
    await adminClient.from("nirf_assignments").delete().neq("category_id", "");
    for (let i = 0; i < categoryIds.length; i += 100) {
      await adminClient
        .from("nirf_categories")
        .delete()
        .in("id", categoryIds.slice(i, i + 100));
    }
    return;
  }

  const evidencePaths: string[] = [];
  const recordIds: string[] = [];
  for (let i = 0; i < categoryIds.length; i += 100) {
    const chunk = categoryIds.slice(i, i + 100);
    const { data: recRows } = await adminClient
      .from("nirf_records")
      .select("id")
      .in("category_id", chunk);
    for (const r of recRows || []) {
      if (r.id) recordIds.push(String(r.id));
    }
  }

  for (let i = 0; i < recordIds.length; i += 100) {
    const chunk = recordIds.slice(i, i + 100);
    const { data: evRows } = await adminClient
      .from("nirf_evidence")
      .select("storage_path")
      .in("record_id", chunk);
    for (const ev of evRows || []) {
      if (ev.storage_path) evidencePaths.push(String(ev.storage_path));
    }
  }

  await deleteStorageObjects(adminClient, targetModules, evidencePaths);

  for (let i = 0; i < recordIds.length; i += 100) {
    await adminClient
      .from("nirf_evidence")
      .delete()
      .in("record_id", recordIds.slice(i, i + 100));
  }

  for (let i = 0; i < categoryIds.length; i += 100) {
    const chunk = categoryIds.slice(i, i + 100);
    await adminClient.from("nirf_records").delete().in("category_id", chunk);
    await adminClient.from("nirf_assignments").delete().in("category_id", chunk);
    await adminClient.from("nirf_categories").delete().in("id", chunk);
  }
}

export async function GET() {
  try {
    const { client, membership } = await identity();
    if (!client || !membership) {
      return NextResponse.json({ modules: [], categories: [] });
    }
    const snapshot = await loadCustomModulesSnapshot(client);
    let assignedIds: string[] | undefined;
    if (membership.role === "coordinator") {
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
    const { client, membership, backendConfigured, error } = await identity();
    if (!client || !membership) {
      return NextResponse.json(
        { error: error || "Sign in required" },
        { status: backendConfigured ? 401 : 503 }
      );
    }

    if (!["super_admin", "dean", "department_admin"].includes(membership.role)) {
      return NextResponse.json(
        {
          error:
            "Coordinators can fill, import, and export assigned data only. Only Super Admin, Dean, or Department HOD can manage or update Excel templates.",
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
      if (!["super_admin", "dean"].includes(membership.role)) {
        return NextResponse.json(
          { error: "Only Super Admin or Dean can allocate or remove institutional modules." },
          { status: 403 }
        );
      }
      const body = await request.json();
      if (body?.action === "remove") {
        const targetCode = String(body.moduleCode || "").trim().toUpperCase();
        if (!targetCode) {
          return NextResponse.json({ error: "Module code is required." }, { status: 400 });
        }

        const current = await loadCustomModulesSnapshot(adminClient);
        const removedModules = current.modules.filter((m) => m.code === targetCode);
        const removedCatIds = current.categories
          .filter((c) => c.module === targetCode)
          .map((c) => c.id);

        const nextModules = current.modules.filter((m) => m.code !== targetCode);
        const nextCategories = current.categories.filter((c) => c.module !== targetCode);

        const { error: cfgErr } = await saveCustomModulesSnapshot(
          adminClient,
          membership.user_id,
          nextModules,
          nextCategories
        );

        if (cfgErr) {
          return NextResponse.json(
            { error: "Unable to update module registry." },
            { status: 500 }
          );
        }

        await purgeModuleAssetsAndRecords(adminClient, removedModules, removedCatIds, {
          purgeAllOrphaned: nextModules.length === 0,
        });

        await adminClient.from("nirf_audit").insert({
          actor_id: membership.user_id,
          actor_role: membership.role,
          action: "module.removed",
        });

        return NextResponse.json({
          ok: true,
          modules: nextModules,
          categories: nextCategories,
        });
      }

      if (body?.action === "remove-all") {
        const current = await loadCustomModulesSnapshot(adminClient);
        const removedCatIds = current.categories.map((c) => c.id);

        const { error: cfgErr } = await saveCustomModulesSnapshot(
          adminClient,
          membership.user_id,
          [],
          []
        );

        if (cfgErr) {
          return NextResponse.json(
            { error: "Unable to clear module registry." },
            { status: 500 }
          );
        }

        await purgeModuleAssetsAndRecords(adminClient, current.modules, removedCatIds, {
          purgeAllOrphaned: true,
        });

        await adminClient.from("nirf_audit").insert({
          actor_id: membership.user_id,
          actor_role: membership.role,
          action: "module.removed_all",
        });

        return NextResponse.json({
          ok: true,
          modules: [],
          categories: [],
        });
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

        const current = await loadCustomModulesSnapshot(adminClient);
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
          actor_role: membership.role,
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

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Select a valid .xlsx Excel file." }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      return NextResponse.json(
        { error: "Only .xlsx Excel workbooks are supported." },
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

    const current = await loadCustomModulesSnapshot(adminClient);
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
      : rawName || file.name.replace(/\.xlsx$/i, "").replace(/[_-]+/g, " ").trim();

    const buffer = Buffer.from(await file.arrayBuffer());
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
      if (!uploadErr) {
        parsed.module.storageBucket = bucketName;
        parsed.module.storagePath = storagePath;
        if (existingWithCode && isIntentionalReplace && existingWithCode.storagePath) {
          await deleteStorageObjects(adminClient, [existingWithCode], []).catch(() => undefined);
        }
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

    const latestSnapshot = await loadCustomModulesSnapshot(adminClient);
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
    let importWarning: string | null = null;
    if (importRows && uuid.safeParse(cycleId).success) {
      const isAllDepartments =
        departmentId === "__ALL__" || allocatedDepartmentIds.length !== 1;
      const singleTargetDept =
        allocatedDepartmentIds.length === 1
          ? allocatedDepartmentIds[0]
          : uuid.safeParse(departmentId).success
          ? departmentId
          : null;

      const { data: deptRows } = await adminClient
        .from("nirf_departments")
        .select("id,code,name")
        .order("code");
      const allDepts = (deptRows || []) as SimpleDepartmentRef[];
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

      for (const sheetRes of validation.sheetResults) {
        if (sheetRes.status !== "valid" || sheetRes.addedCount === 0) continue;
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
        const saveItems: Array<{ departmentId: string | null; values: Record<string, unknown> }> = [];
        for (const row of sheetRes.previewRows) {
          if (row.status !== "valid") continue;
          const ok = schema.safeParse(row.values);
          if (!ok.success) continue;

          if (isInstitutional) {
            saveItems.push({ departmentId: null, values: ok.data });
          } else {
            const targets = resolveDepartmentTargetsForRow(
              ok.data,
              deptFieldKey,
              targetDepartmentsList
            );
            for (const t of targets) {
              saveItems.push(t);
            }
          }
        }

        for (let i = 0; i < saveItems.length; i += 20) {
          const chunk = saveItems.slice(i, i + 20);
          const saves = await Promise.all(
            chunk.map((item) =>
              membership.role === "dean"
                ? savePortalRecordServer({
                    adminClient,
                    userId: membership.user_id,
                    actorRole: membership.role,
                    category: sheetCat,
                    cycleId,
                    departmentId: item.departmentId,
                    values: item.values,
                  })
                : client.rpc("nirf_save_record", {
                    p_category: sheetCat.id,
                    p_cycle: cycleId,
                    p_department: item.departmentId,
                    p_values: item.values,
                    p_id: null,
                    p_revision: null,
                    p_delete: false,
                  })
            )
          );
          for (const s of saves) {
            if (!s.error) importedCount++;
            else if (!importWarning) {
              importWarning = typeof s.error === "string" ? s.error : s.error.message;
            }
          }
        }
      }
    }

    await adminClient.from("nirf_audit").insert({
      actor_id: membership.user_id,
      actor_role: membership.role,
      category_id: parsed.categories[0]?.id || null,
      action: "module.uploaded",
    });

    return NextResponse.json({
      ok: true,
      module: parsed.module,
      categories: parsed.categories,
      sheetSummaries: parsed.sheetSummaries,
      importedCount,
      importWarning,
      modules: nextModules,
      allCategories: nextCategories,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to upload Excel module." },
      { status: 500 }
    );
  }
}
