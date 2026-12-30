import { NextResponse } from "next/server";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { z } from "zod";
import { identity, sameOrigin, withAdminPowers } from "@/features/portal/server";
import {
  filterSnapshotForMembership,
  loadCustomModulesSnapshot,
} from "@/features/portal/custom-modules-server";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { facultyHoldingSheets, sheetTakenMessage } from "@/features/portal/sheet-assignments-server";
import { ProvisioningService } from "@/features/authentication/provisioning-service";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

const inviteSchema = z.object({
  action: z.literal("invite").optional(),
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().email(),
  role: z.enum(["super_admin", "dean", "department_admin", "coordinator", "faculty"]),
  department: z.string().uuid().optional().or(z.literal("")),
  password: z
    .string()
    .min(8, "Initial password must be at least 8 characters.")
    .max(128)
    .optional()
    .or(z.literal("")),
  // Sheets the Coordinator picked for a new Faculty account. Only these are unlocked.
  categoryIds: z.array(z.string().trim().min(1).max(200)).max(500).optional(),
});

const resetAccessSchema = z.object({
  action: z.literal("reset-access"),
  userId: z.string().uuid(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128)
    .optional()
    .or(z.literal("")),
});

const deleteMemberSchema = z.object({
  action: z.literal("delete-member"),
  userId: z.string().uuid(),
});

function loginPathForRole(role: string): string {
  if (role === "dean") return "/dean/login";
  if (role === "department_admin") return "/department-admin/login";
  if (role === "coordinator") return "/coordinator/login";
  if (role === "faculty") return "/faculty/login";
  if (role === "super_admin") return "/super-admin/login";
  return "/auth/login";
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin write denied" }, { status: 403 });
  }

  const { client: userClient, membership: rawMembership, backendConfigured, error } = await identity();
  if (!userClient || !rawMembership) {
    return NextResponse.json(
      { error: error || "Sign in required" },
      { status: backendConfigured ? 401 : 503 }
    );
  }
  const membership = withAdminPowers(rawMembership);

  const rl = checkRateLimit(`invite:${membership.user_id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  if (
    !serviceRoleKey ||
    serviceRoleKey.includes("your-service-role") ||
    supabaseUrl.includes("mock-local.supabase.co")
  ) {
    return NextResponse.json(
      {
        error:
          "Supabase Auth Admin credentials are not configured on the server. Set SUPABASE_SERVICE_ROLE_KEY to manage institutional accounts.",
      },
      { status: 503 }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  const requestOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : new URL(request.url).origin;
  const configuredAppUrl = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  const origin =
    requestOrigin.includes("localhost") && configuredAppUrl && !configuredAppUrl.includes("localhost")
      ? configuredAppUrl
      : requestOrigin;

  const admin = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Action: Reset password or generate recovery link for an existing member
  if (rawBody && typeof rawBody === "object" && rawBody.action === "reset-access") {
    const resetParsed = resetAccessSchema.safeParse(rawBody);
    if (!resetParsed.success) {
      return NextResponse.json(
        { error: resetParsed.error.issues[0]?.message || "Invalid reset request." },
        { status: 400 }
      );
    }

    const { data: targetMember, error: memErr } = await admin
      .from("nirf_memberships")
      .select("user_id,full_name,role,department_id,is_active")
      .eq("user_id", resetParsed.data.userId)
      .single();

    if (memErr || !targetMember) {
      return NextResponse.json({ error: "Target account membership not found." }, { status: 404 });
    }

    const canManage =
      // Developer may also manage Super Admin credentials.
      (membership.actualRole === "developer" &&
        ["super_admin", "dean", "department_admin", "coordinator", "faculty"].includes(targetMember.role)) ||
      (membership.role === "super_admin" &&
        ["dean", "department_admin", "coordinator", "faculty"].includes(targetMember.role)) ||
      (membership.role === "department_admin" &&
        ["coordinator", "faculty"].includes(targetMember.role) &&
        targetMember.department_id === membership.department_id) ||
      (membership.role === "coordinator" &&
        targetMember.role === "faculty" &&
        targetMember.department_id === membership.department_id);

    if (!canManage) {
      return NextResponse.json(
        { error: "You are not authorized to reset credentials for this account." },
        { status: 403 }
      );
    }

    try {
      const authUserRes = await admin.auth.admin.getUserById(targetMember.user_id);
      const targetEmail = authUserRes.data.user?.email;
      if (!targetEmail) {
        return NextResponse.json({ error: "Target Auth user email not found." }, { status: 404 });
      }

      const newPassword = resetParsed.data.password?.trim() || "";
      if (newPassword) {
        const updRes = await admin.auth.admin.updateUserById(targetMember.user_id, {
          password: newPassword,
          email_confirm: true,
        });
        if (updRes.error) {
          return NextResponse.json({ error: updRes.error.message }, { status: 400 });
        }
        await admin.from("nirf_audit").insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: targetMember.department_id,
          action: "member.password_reset",
          after_values: { role: targetMember.role, email: targetEmail },
        });
        return NextResponse.json({
          ok: true,
          mode: "password_updated",
          email: targetEmail,
        });
      }

      const redirectTo = `${origin}${loginPathForRole(targetMember.role)}`;
      const recRes = await admin.auth.admin.generateLink({
        type: "recovery",
        email: targetEmail,
        options: { redirectTo },
      });
      if (recRes.error || !recRes.data.properties?.action_link) {
        return NextResponse.json(
          { error: recRes.error?.message || "Failed to generate recovery link." },
          { status: 400 }
        );
      }

      await admin.from("nirf_audit").insert({
        actor_id: membership.user_id,
        actor_role: membership.actualRole,
        department_id: targetMember.department_id,
        action: "member.recovery_link",
        after_values: { role: targetMember.role, email: targetEmail },
      });

      return NextResponse.json({
        ok: true,
        mode: "recovery_link",
        email: targetEmail,
        activationLink: recRes.data.properties.action_link,
      });
    } catch {
      return NextResponse.json(
        { error: "Unable to reset account access." },
        { status: 503 }
      );
    }
  }

  // Action: Delete member account (Super Admin only, cannot delete own current session)
  if (rawBody && typeof rawBody === "object" && rawBody.action === "delete-member") {
    if (membership.role !== "super_admin") {
      return NextResponse.json(
        { error: "Only Super Admin can delete institutional accounts." },
        { status: 403 }
      );
    }

    const delParsed = deleteMemberSchema.safeParse(rawBody);
    if (!delParsed.success) {
      return NextResponse.json(
        { error: delParsed.error.issues[0]?.message || "Invalid delete request." },
        { status: 400 }
      );
    }

    const targetUserId = delParsed.data.userId;
    if (targetUserId === membership.user_id) {
      return NextResponse.json(
        { error: "You cannot delete your own currently signed-in Super Admin account." },
        { status: 400 }
      );
    }

    const { data: targetMember, error: memErr } = await admin
      .from("nirf_memberships")
      .select("user_id,full_name,role,department_id")
      .eq("user_id", targetUserId)
      .maybeSingle();

    if (memErr || !targetMember) {
      return NextResponse.json(
        { error: "Member account not found." },
        { status: 404 }
      );
    }

    if (targetMember.role === "developer") {
      return NextResponse.json(
        { error: "Developer accounts cannot be deleted from the portal." },
        { status: 403 }
      );
    }

    await admin.from("nirf_assignments").delete().eq("user_id", targetUserId);
    const { error: delMemErr } = await admin
      .from("nirf_memberships")
      .delete()
      .eq("user_id", targetUserId);

    if (delMemErr) {
      return NextResponse.json(
        { error: `Failed to delete membership: ${delMemErr.message}` },
        { status: 500 }
      );
    }

    await admin.auth.admin.deleteUser(targetUserId).catch(() => undefined);

    await admin.from("nirf_audit").insert({
      actor_id: membership.user_id,
      actor_role: membership.actualRole,
      department_id: targetMember.department_id,
      action: "member.deleted",
      before_values: {
        full_name: targetMember.full_name,
        role: targetMember.role,
      },
    });

    return NextResponse.json({
      ok: true,
      deletedUserId: targetUserId,
      fullName: targetMember.full_name,
    });
  }

  // Action: Provision new institutional account (invite link OR direct initial password)
  const parsed = inviteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid invitation fields" },
      { status: 400 }
    );
  }

  const check = ProvisioningService.prepareProvisioningPayload({
    actor: {
      id: membership.user_id,
      email: "",
      fullName: membership.full_name,
      role: membership.actualRole,
      departmentId: membership.department_id || undefined,
      isActive: membership.is_active,
      createdAt: "",
    },
    targetRole: parsed.data.role,
    targetDepartmentId: parsed.data.department || undefined,
    fullName: parsed.data.name,
    email: parsed.data.email,
  });

  if (!check.success || !check.user) {
    return NextResponse.json(
      { error: check.error || "Provisioning rejected" },
      { status: 403 }
    );
  }

  try {
    const redirectTo = `${origin}${loginPathForRole(check.user.role || parsed.data.role)}`;
    const targetEmail = check.user.email!;
    const initialPassword = parsed.data.password?.trim() || "";

    // Sheets the Coordinator picked, checked before the account exists so that a refusal changes nothing.
    let uniqueCoordCatIds: string[] = [];
    const pickedCategoryIds = new Set(parsed.data.categoryIds || []);
    if (
      membership.role === "coordinator" &&
      check.user.role === "faculty" &&
      check.user.departmentId &&
      pickedCategoryIds.size > 0
    ) {
      const [{ data: coordAssigns }, snapshot] = await Promise.all([
        admin
          .from("nirf_assignments")
          .select("category_id")
          .eq("user_id", membership.user_id),
        loadCustomModulesSnapshot(admin),
      ]);
      const deptVisible = filterSnapshotForMembership(snapshot, {
        role: "department_admin",
        department_id: check.user.departmentId,
      });
      const validDeptWritableIds = new Set(
        deptVisible.categories
          .filter(
            (c) =>
              c.scope === "verified-department-and-category-assignment" &&
              !["guidance", "analytics"].includes(c.view) &&
              !isCalculationSheet(c)
          )
          .map((c) => c.id)
      );
      uniqueCoordCatIds = Array.from(
        new Set(
          (coordAssigns || [])
            .map((a) => String(a.category_id || "").trim())
            .filter((catId) => validDeptWritableIds.has(catId) && pickedCategoryIds.has(catId))
        )
      );
      const taken = await facultyHoldingSheets(admin, check.user.departmentId, uniqueCoordCatIds);
      if (taken.error) {
        return NextResponse.json({ error: `Failed to check who has these sheets: ${taken.error}` }, { status: 500 });
      }
      if (taken.holders.size > 0) {
        return NextResponse.json({ error: sheetTakenMessage(taken.holders, snapshot.categories) }, { status: 409 });
      }
    }

    let targetUserId: string | null = null;
    let emailDispatched = false;
    let directPasswordSet = false;
    let activationLink: string | null = null;

    if (initialPassword) {
      const createRes = await admin.auth.admin.createUser({
        email: targetEmail,
        password: initialPassword,
        email_confirm: true,
        user_metadata: {
          full_name: check.user.fullName,
          role: check.user.role,
        },
      });
      if (!createRes.error && createRes.data.user) {
        targetUserId = createRes.data.user.id;
        directPasswordSet = true;
      } else {
        const errMsg = createRes.error?.message || "";
        const listRes = await admin.auth.admin.listUsers({ perPage: 1000 });
        const existingUser = listRes.data?.users?.find(
          (u) => u.email?.toLowerCase() === targetEmail.toLowerCase()
        );
        if (existingUser) {
          const existingMember = await admin
            .from("nirf_memberships")
            .select("user_id")
            .eq("user_id", existingUser.id)
            .maybeSingle();
          if (existingMember.data) {
            return NextResponse.json(
              { error: "An institutional account with this email already exists." },
              { status: 409 }
            );
          }
          await admin.auth.admin.updateUserById(existingUser.id, {
            password: initialPassword,
            email_confirm: true,
          });
          targetUserId = existingUser.id;
          directPasswordSet = true;
        } else {
          return NextResponse.json(
            { error: errMsg || "Failed to create institutional account." },
            { status: 400 }
          );
        }
      }
    } else {
      const inviteRes = await admin.auth.admin.inviteUserByEmail(targetEmail, {
        data: {
          full_name: check.user.fullName,
          role: check.user.role,
        },
        redirectTo,
      });

      if (!inviteRes.error && inviteRes.data.user) {
        targetUserId = inviteRes.data.user.id;
        emailDispatched = true;
      } else {
        const errMsg = inviteRes.error?.message || "";
        const errCode = (inviteRes.error as { code?: string } | null)?.code || "";
        const isRateOrEmailErr =
          inviteRes.error?.status === 429 ||
          errCode === "over_email_send_rate_limit" ||
          /rate limit|smtp|email.*limit/i.test(errMsg);

        if (isRateOrEmailErr) {
          const linkRes = await admin.auth.admin.generateLink({
            type: "invite",
            email: targetEmail,
            options: {
              data: {
                full_name: check.user.fullName,
                role: check.user.role,
              },
              redirectTo,
            },
          });
          if (!linkRes.error && linkRes.data.user) {
            targetUserId = linkRes.data.user.id;
            activationLink = linkRes.data.properties?.action_link || null;
          } else if (
            linkRes.error &&
            !/already.*registered/i.test(linkRes.error.message)
          ) {
            return NextResponse.json(
              { error: linkRes.error.message || "Failed to generate invitation link." },
              { status: 400 }
            );
          }
        }

        if (!targetUserId) {
          const listRes = await admin.auth.admin.listUsers({ perPage: 1000 });
          const existingUser = listRes.data?.users?.find(
            (u) => u.email?.toLowerCase() === targetEmail.toLowerCase()
          );

          if (existingUser) {
            const existingMember = await admin
              .from("nirf_memberships")
              .select("user_id")
              .eq("user_id", existingUser.id)
              .maybeSingle();

            if (existingMember.data) {
              return NextResponse.json(
                { error: "An institutional account with this email already exists." },
                { status: 409 }
              );
            }

            targetUserId = existingUser.id;
            const recRes = await admin.auth.admin.generateLink({
              type: "recovery",
              email: targetEmail,
              options: { redirectTo },
            });
            activationLink = recRes.data?.properties?.action_link || null;
          } else {
            return NextResponse.json(
              {
                error:
                  errMsg || "Failed to dispatch invitation via Supabase Auth.",
              },
              { status: 400 }
            );
          }
        }
      }
    }

    const membershipRow = {
      user_id: targetUserId,
      full_name: check.user.fullName,
      role: check.user.role,
      department_id: check.user.departmentId || null,
      is_active: true,
    };
    // Record who created the account (column added by migration 20261230000014).
    let insertRes = await admin
      .from("nirf_memberships")
      .insert({ ...membershipRow, created_by: membership.user_id });
    if (insertRes.error && /created_by/i.test(insertRes.error.message || "")) {
      insertRes = await admin.from("nirf_memberships").insert(membershipRow);
    }

    if (insertRes.error) {
      return NextResponse.json(
        {
          error:
            insertRes.error.message ||
            "Account created in Auth, but membership record failed to save.",
        },
        { status: 500 }
      );
    }

    await admin.from("nirf_audit").insert({
      actor_id: membership.user_id,
      actor_role: membership.actualRole,
      department_id: check.user.departmentId || null,
      action: directPasswordSet ? "member.provisioned" : "member.invited",
      after_values: { role: check.user.role, email: targetEmail, user_id: targetUserId },
    });

    // When a Coordinator creates a Faculty account, unlock only the sheets the Coordinator picked
    // (each must be one of the Coordinator's own assigned department sheets).
    let autoUnlockedCount = 0;
    if (targetUserId && uniqueCoordCatIds.length > 0) {
      // Creating the account takes a moment: leave out a sheet that somebody else got meanwhile.
      const taken = await facultyHoldingSheets(admin, check.user.departmentId || null, uniqueCoordCatIds, targetUserId);
      const free = taken.error ? [] : uniqueCoordCatIds.filter((id) => !taken.holders.has(id));
      const { error: assignErr } = free.length
        ? await admin
            .from("nirf_assignments")
            .insert(free.map((catId) => ({ user_id: targetUserId, category_id: catId })))
        : { error: null };
      if (!assignErr && free.length > 0) {
        autoUnlockedCount = free.length;
        await admin.from("nirf_audit").insert({
          actor_id: membership.user_id,
          actor_role: membership.actualRole,
          department_id: check.user.departmentId,
          action: "assignment.set",
          after_values: {
            user_id: targetUserId,
            category_ids: free,
            source: "coordinator_faculty_create_selected",
          },
        });
      }
    }

    return NextResponse.json({
      ok: true,
      userId: targetUserId,
      email: targetEmail,
      loginPath: loginPathForRole(check.user.role || parsed.data.role),
      emailDispatched,
      directPasswordSet,
      activationLink,
      autoUnlockedCount,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to complete Supabase Admin provisioning." },
      { status: 503 }
    );
  }
}
