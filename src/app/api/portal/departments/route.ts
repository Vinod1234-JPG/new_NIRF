import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, sameOrigin, withAdminPowers } from "@/features/portal/server";
import {
  getAdminSupabaseClient,
  loadCustomModulesSnapshot,
  saveCustomModulesSnapshot,
} from "@/features/portal/custom-modules-server";
import {
  ARCHIVE_MIGRATION_HINT,
  archiveCategories,
  archiveRecordsAndDocuments,
  isMissingArchiveColumn,
  resolveArchiveTime,
} from "@/features/portal/archive-server";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

const departmentCodeSchema = z
  .string()
  .transform((s) => s.replace(/\s+/g, " ").trim().toUpperCase())
  .refine(
    (s) => s.length >= 2 && s.length <= 32 && /^[A-Z0-9\s&/.()_-]+$/.test(s),
    "Department code must be 2–32 characters (letters, numbers, spaces, &, /, -, _, . or parentheses)."
  );

const departmentNameSchema = z
  .string()
  .trim()
  .min(2, "Department name must be at least 2 characters.")
  .max(160, "Department name must be 160 characters or fewer.");

const createSchema = z.object({
  action: z.literal("create"),
  code: departmentCodeSchema,
  name: departmentNameSchema,
});

const updateSchema = z.object({
  action: z.literal("update"),
  id: z.string().uuid(),
  code: departmentCodeSchema,
  name: departmentNameSchema,
});

const deleteSchema = z.object({
  action: z.literal("delete"),
  id: z.string().uuid(),
  force: z.boolean().optional(),
});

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

    const rl = checkRateLimit(`dept:${membership.user_id}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    if (membership.role !== "super_admin") {
      return NextResponse.json(
        { error: "Only Super Admin can manage institutional departments." },
        { status: 403 }
      );
    }

    const adminClient = getAdminSupabaseClient();
    if (!adminClient) {
      return NextResponse.json(
        {
          error:
            "SUPABASE_SERVICE_ROLE_KEY is required on the server to manage departments.",
        },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    if (body.action === "create") {
      const parsed = createSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid department fields." },
          { status: 400 }
        );
      }

      const { data: created, error: insErr } = await adminClient
        .from("nirf_departments")
        .insert({ code: parsed.data.code, name: parsed.data.name })
        .select("id,code,name")
        .single();

      if (insErr) {
        const isDup = /duplicate|unique/i.test(insErr.message);
        if (isDup) {
          // The code may belong to an archived department: bring that one back.
          const { data: same } = await adminClient
            .from("nirf_departments")
            .select("*")
            .eq("code", parsed.data.code)
            .maybeSingle();
          if (same?.archived_at) {
            const { data: restored, error: restoreErr } = await adminClient
              .from("nirf_departments")
              .update({ archived_at: null, name: parsed.data.name })
              .eq("id", same.id)
              .select("id,code,name")
              .single();
            if (restoreErr) {
              return NextResponse.json({ error: restoreErr.message }, { status: 500 });
            }
            await adminClient.from("nirf_audit").insert({
              actor_id: membership.user_id,
              actor_role: membership.actualRole,
              department_id: restored.id,
              action: "department.restored",
              before_values: { code: same.code, name: same.name, archivedAt: same.archived_at },
              after_values: { code: restored.code, name: restored.name },
            });
            return NextResponse.json({ ok: true, department: restored, restored: true });
          }
        }
        return NextResponse.json(
          {
            error: isDup
              ? `Department code "${parsed.data.code}" already exists.`
              : insErr.message,
          },
          { status: isDup ? 409 : 400 }
        );
      }

      await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        department_id: created.id,
        action: "department.created",
        after_values: { code: created.code, name: created.name },
      });

      return NextResponse.json({ ok: true, department: created });
    }

    if (body.action === "update") {
      const parsed = updateSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid department fields." },
          { status: 400 }
        );
      }

      const { data: existing } = await adminClient
        .from("nirf_departments")
        .select("id,code,name")
        .eq("id", parsed.data.id)
        .maybeSingle();

      if (!existing) {
        return NextResponse.json({ error: "Department not found." }, { status: 404 });
      }

      const { data: updated, error: updErr } = await adminClient
        .from("nirf_departments")
        .update({ code: parsed.data.code, name: parsed.data.name })
        .eq("id", parsed.data.id)
        .select("id,code,name")
        .single();

      if (updErr) {
        const isDup = /duplicate|unique/i.test(updErr.message);
        return NextResponse.json(
          {
            error: isDup
              ? `Another department already uses code "${parsed.data.code}".`
              : updErr.message,
          },
          { status: isDup ? 409 : 400 }
        );
      }

      await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        department_id: updated.id,
        action: "department.updated",
        before_values: { code: existing.code, name: existing.name },
        after_values: { code: updated.code, name: updated.name },
      });

      return NextResponse.json({ ok: true, department: updated });
    }

    if (body.action === "delete") {
      const parsed = deleteSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid department delete request." },
          { status: 400 }
        );
      }

      // Naming archived_at also checks that the archive migration has run.
      const { data: existing, error: existingErr } = await adminClient
        .from("nirf_departments")
        .select("id,code,name,archived_at")
        .eq("id", parsed.data.id)
        .maybeSingle();

      if (existingErr) {
        const missing = isMissingArchiveColumn(existingErr.message);
        return NextResponse.json(
          { error: missing ? ARCHIVE_MIGRATION_HINT : existingErr.message },
          { status: missing ? 503 : 500 }
        );
      }
      if (!existing || existing.archived_at) {
        return NextResponse.json({ error: "Department not found." }, { status: 404 });
      }

      const [membersRes, recCountRes] = await Promise.all([
        adminClient
          .from("nirf_memberships")
          .select("user_id")
          .eq("department_id", existing.id)
          .eq("is_active", true)
          .neq("user_id", membership.user_id),
        adminClient
          .from("nirf_records")
          .select("id", { count: "exact", head: true })
          .eq("department_id", existing.id)
          .is("deleted_at", null),
      ]);
      if (membersRes.error || recCountRes.error) {
        return NextResponse.json(
          { error: "The department's accounts and records could not be checked. Nothing was changed." },
          { status: 500 }
        );
      }

      const memberIds = (membersRes.data || []).map((m) => String(m.user_id));
      const memberCount = memberIds.length;
      const recordCount = recCountRes.count || 0;

      if ((memberCount > 0 || recordCount > 0) && !parsed.data.force) {
        return NextResponse.json(
          {
            error: `Department ${existing.code} has ${memberCount} active member(s) and ${recordCount} record(s). Tick the box to archive them along with the department.`,
            requiresForce: true,
            memberCount,
            recordCount,
          },
          { status: 409 }
        );
      }

      // Modules only this department uses are archived with it. (Dropping just the department
      // would leave them with no department, which means "visible to every department".)
      const snapshot = await loadCustomModulesSnapshot(adminClient, { maxAgeMs: 0, strict: true });
      const uses = (m: { departmentIds?: string[] }) => Boolean(m.departmentIds?.includes(existing.id));
      const ownModules = snapshot.modules.filter((m) => uses(m) && m.departmentIds?.length === 1);
      const ownCodes = new Set(ownModules.map((m) => m.code));
      const ownCategories = snapshot.categories.filter((c) => ownCodes.has(c.module));
      const ownCategoryIds = ownCategories.map((c) => c.id);

      const time = await resolveArchiveTime(adminClient, ownCategoryIds);
      const archivedAt = time.archivedAt;
      const unfinished = (reason: string) =>
        NextResponse.json(
          { error: `Nothing was deleted, but archiving ${existing.code} did not finish. Try again. (${reason})` },
          { status: 500 }
        );

      // The department itself is marked last, so an interrupted run stays listed and can be retried.
      if (time.error) return unfinished(time.error);
      const cat = await archiveCategories(adminClient, ownCategoryIds, archivedAt);
      if (cat.error) return unfinished(cat.error);

      const base = { adminClient, userId: membership.user_id, archivedAt };
      const deptRows = await archiveRecordsAndDocuments({ ...base, scope: { departmentId: existing.id } });
      if (deptRows.error) return unfinished(deptRows.error);
      const sheetRows = await archiveRecordsAndDocuments({ ...base, scope: { categoryIds: ownCategoryIds } });
      if (sheetRows.error) return unfinished(sheetRows.error);

      const archivedRecords = deptRows.archivedRecords + sheetRows.archivedRecords;
      const { error: auditErr } = await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        department_id: existing.id,
        action: "department.archived",
        before_values: {
          code: existing.code,
          name: existing.name,
          modules: ownModules,
          categories: ownCategories,
        },
        after_values: {
          archivedAt,
          archivedRecords,
          archivedDocuments: deptRows.archivedDocuments + sheetRows.archivedDocuments,
          disabledMemberIds: memberIds,
          sharedModuleCodes: snapshot.modules.filter((m) => uses(m) && !ownCodes.has(m.code)).map((m) => m.code),
        },
      });
      if (auditErr) return unfinished(auditErr.message);

      for (let i = 0; i < memberIds.length; i += 50) {
        const { error: memErr } = await adminClient
          .from("nirf_memberships")
          .update({ is_active: false })
          .in("user_id", memberIds.slice(i, i + 50));
        if (memErr) return unfinished(memErr.message);
      }

      if (snapshot.modules.some(uses)) {
        const { error: cfgErr } = await saveCustomModulesSnapshot(
          adminClient,
          membership.user_id,
          snapshot.modules
            .filter((m) => !ownCodes.has(m.code))
            .map((m) =>
              uses(m)
                ? { ...m, departmentIds: m.departmentIds?.filter((id) => id !== existing.id) }
                : m
            ),
          snapshot.categories.filter((c) => !ownCodes.has(c.module))
        );
        if (cfgErr) return unfinished(cfgErr);
      }

      const { error: archiveErr } = await adminClient
        .from("nirf_departments")
        .update({ archived_at: archivedAt })
        .eq("id", existing.id);
      if (archiveErr) return unfinished(archiveErr.message);

      return NextResponse.json({
        ok: true,
        archivedId: existing.id,
        code: existing.code,
        archivedRecords,
        disabledMembers: memberCount,
      });
    }

    return NextResponse.json({ error: "Unsupported department action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Department operation failed." },
      { status: 500 }
    );
  }
}
