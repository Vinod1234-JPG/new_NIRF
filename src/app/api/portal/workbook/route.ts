import { NextResponse } from "next/server";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { identity, sameOrigin } from "@/features/portal/server";
import {
  categories,
  categoryById,
  modules,
  canWrite,
  recordSchema,
} from "@/features/portal/model";
import { ExcelEngine } from "@/lib/excel/excel-engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

    const form = await request.formData();
    const operation = String(form.get("operation") || "");
    const categoryId = String(form.get("category") || "");
    const cycleId = String(form.get("cycle") || "");
    const requestedDeptId = String(form.get("department") || "");

    const category = categoryById(categoryId);
    if (!category) {
      return NextResponse.json({ error: "Unknown source category" }, { status: 404 });
    }

    if (operation === "export") {
      if (membership.role === "developer") {
        return NextResponse.json(
          { error: "Developer role is not authorized to export institutional workbooks." },
          { status: 403 }
        );
      }

      const mod = modules.find((m) => m.code === category.module);
      if (!mod) {
        return NextResponse.json({ error: "Module template metadata missing" }, { status: 404 });
      }

      // Derive authorized department code so department exports include only their own records
      const effectiveDeptId =
        membership.role === "department_admin" || membership.role === "coordinator"
          ? membership.department_id
          : requestedDeptId || null;

      let authDeptCode: string | null = null;
      if (effectiveDeptId) {
        const deptQuery = await client
          .from("nirf_departments")
          .select("code")
          .eq("id", effectiveDeptId)
          .single();
        authDeptCode = deptQuery.data?.code || null;
      }

      // Query strictly RLS-authorized live records for all categories in this module
      const moduleCategoryIds = categories
        .filter((c) => c.module === mod.code)
        .map((c) => c.id);

      let recordsQuery = client
        .from("nirf_records")
        .select("category_id,values")
        .in("category_id", moduleCategoryIds)
        .is("deleted_at", null)
        .order("updated_at", { ascending: true });

      if (cycleId) {
        recordsQuery = recordsQuery.eq("cycle_id", cycleId);
      }
      if (effectiveDeptId) {
        recordsQuery = recordsQuery.eq("department_id", effectiveDeptId);
      }

      const recordsRes = await recordsQuery;
      const scopedRecordsByCategory: Record<string, Array<Record<string, string | number>>> = {};
      for (const row of recordsRes.data || []) {
        if (!scopedRecordsByCategory[row.category_id]) {
          scopedRecordsByCategory[row.category_id] = [];
        }
        if (row.values && typeof row.values === "object") {
          scopedRecordsByCategory[row.category_id].push(
            row.values as Record<string, string | number>
          );
        }
      }

      const outputBuffer = await ExcelEngine.generateCleanTemplateWorkbook(
        mod.code,
        scopedRecordsByCategory,
        authDeptCode
      );

      // Record audit event via service role if available (non-blocking for export)
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (serviceKey && supabaseUrl) {
        try {
          const adminClient = createSupabaseAdmin(supabaseUrl, serviceKey);
          await adminClient.from("nirf_audit").insert({
            actor_id: membership.user_id,
            actor_role: membership.role,
            department_id: effectiveDeptId,
            category_id: category.id,
            action: "workbook.exported",
          });
        } catch {
          // Ignore audit insert failure so file download still succeeds
        }
      }

      const downloadName = authDeptCode
        ? `${authDeptCode}_${mod.filename}`
        : mod.filename;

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

    if (operation === "preview" || operation === "commit") {
      if (!canWrite(membership.role)) {
        return NextResponse.json({ error: "Your role has read-only access." }, { status: 403 });
      }
      if (category.view === "guidance" || category.view === "analytics") {
        return NextResponse.json({ error: "Target category is read-only." }, { status: 400 });
      }

      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Choose a valid .xlsx file" }, { status: 400 });
      }
      if (!file.name.toLowerCase().endsWith(".xlsx")) {
        return NextResponse.json({ error: "Only .xlsx workbooks are accepted" }, { status: 400 });
      }

      // Derive authorized department code & full name from DB membership when departmental
      let authDeptCode: string | null = null;
      let authDeptName: string | null = null;
      const effectiveDeptId = membership.department_id || requestedDeptId || null;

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
      const validation = await ExcelEngine.validateImport(
        buffer,
        category.module,
        authDeptCode,
        category.id,
        authDeptName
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

      // Commit path
      if (!validation.isValid) {
        return NextResponse.json(
          { error: "Import blocked due to validation errors. Resolve staged errors first." },
          { status: 400 }
        );
      }
      if (!cycleId) {
        return NextResponse.json({ error: "Select an assessment cycle before committing." }, { status: 400 });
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
      const BATCH_SIZE = 20;
      const targetDept = category.scope === "institutional" ? null : effectiveDeptId;
      for (let i = 0; i < validPayloads.length; i += BATCH_SIZE) {
        const batch = validPayloads.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map((item) =>
            client.rpc("nirf_save_record", {
              p_category: category.id,
              p_cycle: cycleId,
              p_department: targetDept,
              p_values: item.data,
              p_id: null,
              p_revision: null,
              p_delete: false,
            })
          )
        );
        for (let j = 0; j < results.length; j++) {
          const saveRes = results[j];
          if (saveRes.error) {
            return NextResponse.json(
              { error: `Commit aborted at row ${batch[j].rowIndex}: ${saveRes.error.message}` },
              { status: 409 }
            );
          }
          committed++;
        }
      }

      return NextResponse.json({ ok: true, committed });
    }

    return NextResponse.json({ error: "Unsupported operation" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Workbook processing failed." },
      { status: 500 }
    );
  }
}
