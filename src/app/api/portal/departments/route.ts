import { NextResponse } from "next/server";
import { z } from "zod";
import { identity, sameOrigin, withAdminPowers } from "@/features/portal/server";
import {
  fetchAllRecordsPaginated,
  getAdminSupabaseClient,
  loadCustomModulesSnapshot,
  saveCustomModulesSnapshot,
} from "@/features/portal/custom-modules-server";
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

      const { data: existing } = await adminClient
        .from("nirf_departments")
        .select("id,code,name")
        .eq("id", parsed.data.id)
        .maybeSingle();

      if (!existing) {
        return NextResponse.json({ error: "Department not found." }, { status: 404 });
      }

      const [memCountRes, recCountRes] = await Promise.all([
        adminClient
          .from("nirf_memberships")
          .select("user_id", { count: "exact", head: true })
          .eq("department_id", parsed.data.id),
        adminClient
          .from("nirf_records")
          .select("id", { count: "exact", head: true })
          .eq("department_id", parsed.data.id),
      ]);

      const memberCount = memCountRes.count || 0;
      const recordCount = recCountRes.count || 0;

      if ((memberCount > 0 || recordCount > 0) && !parsed.data.force) {
        return NextResponse.json(
          {
            error: `Department ${existing.code} currently has ${memberCount} member(s) and ${recordCount} record(s). Confirm cascade delete to remove them along with the department.`,
            requiresForce: true,
            memberCount,
            recordCount,
          },
          { status: 409 }
        );
      }

      if (parsed.data.force) {
        const { data: deptRecs, error: deptRecsErr } = await fetchAllRecordsPaginated<{ id: string }>(
          (from, to) =>
            adminClient
              .from("nirf_records")
              .select("id")
              .eq("department_id", parsed.data.id)
              .order("id", { ascending: true })
              .range(from, to),
          50000
        );
        if (deptRecsErr) {
          return NextResponse.json(
            { error: `Failed to inspect department records before delete: ${deptRecsErr}` },
            { status: 500 }
          );
        }
        const recIds = deptRecs.map((r) => r.id);
        if (recIds.length > 0) {
          for (let i = 0; i < recIds.length; i += 100) {
            await adminClient
              .from("nirf_evidence")
              .delete()
              .in("record_id", recIds.slice(i, i + 100));
          }
          await adminClient
            .from("nirf_records")
            .delete()
            .eq("department_id", parsed.data.id);
        }

        const { data: deptMembers } = await adminClient
          .from("nirf_memberships")
          .select("user_id")
          .eq("department_id", parsed.data.id);
        const deptUserIds = (deptMembers || [])
          .map((m) => m.user_id)
          .filter((id) => id !== membership.user_id);

        if (deptUserIds.length > 0) {
          await adminClient
            .from("nirf_assignments")
            .delete()
            .in("user_id", deptUserIds);
          await adminClient
            .from("nirf_memberships")
            .delete()
            .in("user_id", deptUserIds);
          for (const uid of deptUserIds) {
            await adminClient.auth.admin.deleteUser(uid).catch(() => undefined);
          }
        }
      }

      const { error: delDeptErr } = await adminClient
        .from("nirf_departments")
        .delete()
        .eq("id", parsed.data.id);

      if (delDeptErr) {
        return NextResponse.json(
          { error: `Unable to delete department: ${delDeptErr.message}` },
          { status: 500 }
        );
      }

      // Remove deleted department UUID from any allocated custom Excel modules
      const snapshot = await loadCustomModulesSnapshot(adminClient);
      const needsConfigClean = snapshot.modules.some(
        (m) => Array.isArray(m.departmentIds) && m.departmentIds.includes(parsed.data.id)
      );
      if (needsConfigClean) {
        const nextModules = snapshot.modules.map((m) =>
          Array.isArray(m.departmentIds)
            ? {
                ...m,
                departmentIds: m.departmentIds.filter((id) => id !== parsed.data.id),
              }
            : m
        );
        await saveCustomModulesSnapshot(
          adminClient,
          membership.user_id,
          nextModules,
          snapshot.categories
        );
      }

      await adminClient.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        action: "department.deleted",
        before_values: { code: existing.code, name: existing.name },
      });

      return NextResponse.json({
        ok: true,
        deletedId: parsed.data.id,
        code: existing.code,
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
