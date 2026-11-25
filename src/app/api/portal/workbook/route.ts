import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { identity, sameOrigin } from "@/features/portal/server";
import { categoryById, modules, canWrite, recordSchema } from "@/features/portal/model";
import { ExcelEngine } from "@/lib/excel/excel-engine";

export const dynamic = "force-dynamic";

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

      // Restricted department exports remain fail-closed until full package leakage scrub is proven
      if (membership.role === "department_admin" || membership.role === "coordinator") {
        return NextResponse.json(
          {
            error:
              "Restricted departmental export is blocked until full OOXML package-wide leakage scrubbing is verified (Phase 8 gate). Only Super Admin and Dean institutional exports are enabled.",
          },
          { status: 422 }
        );
      }

      const mod = modules.find((m) => m.code === category.module);
      if (!mod) {
        return NextResponse.json({ error: "Module template metadata missing" }, { status: 404 });
      }

      const templatePath = path.resolve(process.cwd(), "References/Excels", mod.filename);
      if (!fs.existsSync(templatePath)) {
        return NextResponse.json({ error: "Original immutable workbook template not found on server" }, { status: 404 });
      }

      const templateBytes = fs.readFileSync(templatePath);
      const outputBuffer = await ExcelEngine.exportScopedWorkbook(templateBytes);

      await client.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.role,
        department_id: null,
        category_id: category.id,
        action: "workbook.exported",
      });

      return new NextResponse(new Uint8Array(outputBuffer), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${mod.filename}"`,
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

      // Derive authorized department code from DB membership when departmental
      let authDeptCode: string | null = null;
      const effectiveDeptId = membership.department_id || requestedDeptId || null;

      if (effectiveDeptId) {
        const deptQuery = await client
          .from("nirf_departments")
          .select("code")
          .eq("id", effectiveDeptId)
          .single();
        authDeptCode = deptQuery.data?.code || null;
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const validation = await ExcelEngine.validateImport(
        buffer,
        category.module,
        authDeptCode,
        category.id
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

      let committed = 0;
      for (const row of validation.previewRows) {
        if (row.status !== "valid") continue;
        const parsed = recordSchema(category).safeParse(row.values);
        if (!parsed.success) {
          return NextResponse.json(
            { error: `Row ${row.rowIndex}: ${parsed.error.issues[0]?.message}` },
            { status: 400 }
          );
        }
        const saveRes = await client.rpc("nirf_save_record", {
          p_category: category.id,
          p_cycle: cycleId,
          p_department: category.scope === "institutional" ? null : effectiveDeptId,
          p_values: parsed.data,
          p_id: null,
          p_revision: null,
          p_delete: false,
        });
        if (saveRes.error) {
          return NextResponse.json(
            { error: `Commit aborted at row ${row.rowIndex}: ${saveRes.error.message}` },
            { status: 409 }
          );
        }
        committed++;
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
