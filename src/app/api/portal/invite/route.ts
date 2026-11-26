import { NextResponse } from "next/server";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { z } from "zod";
import { identity, sameOrigin } from "@/features/portal/server";
import { ProvisioningService } from "@/features/authentication/provisioning-service";

export const dynamic = "force-dynamic";

const inviteSchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().email(),
  role: z.enum(["dean", "department_admin", "coordinator"]),
  department: z.string().uuid().optional().or(z.literal("")),
});

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin write denied" }, { status: 403 });
  }

  const { client, membership, backendConfigured, error } = await identity();
  if (!client || !membership) {
    return NextResponse.json(
      { error: error || "Sign in required" },
      { status: backendConfigured ? 401 : 503 }
    );
  }

  const rawBody = await request.json().catch(() => null);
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
      role: membership.role,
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
          "Supabase Auth Admin credentials are not configured on the server. Set SUPABASE_SERVICE_ROLE_KEY to send account invitations.",
      },
      { status: 503 }
    );
  }

  try {
    const admin = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const origin = new URL(request.url).origin;
    const roleLoginPath =
      check.user.role === "dean"
        ? "/dean/login"
        : check.user.role === "department_admin"
        ? "/department-admin/login"
        : "/coordinator/login";
    const redirectTo = `${origin}${roleLoginPath}`;
    const targetEmail = check.user.email!;

    let targetUserId: string | null = null;
    let emailDispatched = false;
    let activationLink: string | null = null;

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

      // Handle case where user already exists in auth.users (repair orphaned auth user or reject duplicate)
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

    const insertRes = await admin.from("nirf_memberships").insert({
      user_id: targetUserId,
      full_name: check.user.fullName,
      role: check.user.role,
      department_id: check.user.departmentId || null,
      is_active: true,
    });

    if (insertRes.error) {
      return NextResponse.json(
        {
          error:
            insertRes.error.message ||
            "Invitation created in Auth, but membership record failed to save.",
        },
        { status: 500 }
      );
    }

    await admin.from("nirf_audit").insert({
      actor_id: membership.user_id,
      actor_role: membership.role,
      department_id: check.user.departmentId || null,
      action: "member.invited",
      after_values: { role: check.user.role, email: targetEmail },
    });

    return NextResponse.json({
      ok: true,
      userId: targetUserId,
      emailDispatched,
      activationLink,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to complete Supabase Admin invitation." },
      { status: 503 }
    );
  }
}
