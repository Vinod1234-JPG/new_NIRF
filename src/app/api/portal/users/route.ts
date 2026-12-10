import { NextResponse } from "next/server";
import { identity } from "@/features/portal/server";
import { getAdminSupabaseClient } from "@/features/portal/custom-modules-server";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const preferredRegion = "bom1";

/**
 * Developer-only directory of every login account: membership role and
 * department joined with the Supabase Auth record (login email, last sign-in).
 * Passwords are never returned: Supabase stores only a one-way hash.
 */
export async function GET() {
  const { membership, backendConfigured, error } = await identity();
  if (!membership) {
    return NextResponse.json(
      { error: error || "Sign in required" },
      { status: backendConfigured ? 401 : 503 }
    );
  }
  if (membership.role !== "developer") {
    return NextResponse.json({ error: "Only the Developer can view all users." }, { status: 403 });
  }

  const rl = checkRateLimit(`users:${membership.user_id}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const admin = getAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json({ error: "Server admin client is not configured." }, { status: 503 });
  }

  const [memRes, deptRes] = await Promise.all([
    admin.from("nirf_memberships").select("user_id,full_name,role,department_id,is_active"),
    admin.from("nirf_departments").select("id,code,name"),
  ]);
  if (memRes.error || deptRes.error) {
    return NextResponse.json({ error: "Unable to load users." }, { status: 500 });
  }

  const authUsers: Array<{
    id: string;
    email?: string;
    last_sign_in_at?: string | null;
    created_at?: string;
    email_confirmed_at?: string | null;
    banned_until?: string | null;
  }> = [];
  for (let page = 1; page <= 20; page++) {
    const res = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (res.error) {
      return NextResponse.json({ error: "Unable to load login accounts." }, { status: 500 });
    }
    authUsers.push(...res.data.users);
    if (res.data.users.length < 1000) break;
  }

  const authById = new Map(authUsers.map((u) => [u.id, u]));
  const deptById = new Map((deptRes.data || []).map((d) => [d.id, d]));
  const seen = new Set<string>();

  const users = (memRes.data || []).map((m) => {
    seen.add(m.user_id);
    const a = authById.get(m.user_id);
    const d = m.department_id ? deptById.get(m.department_id) : undefined;
    return {
      user_id: m.user_id,
      full_name: m.full_name,
      role: m.role as string,
      department_id: m.department_id,
      department_code: d?.code || null,
      department_name: d?.name || null,
      is_active: m.is_active,
      email: a?.email || null,
      last_sign_in_at: a?.last_sign_in_at || null,
      created_at: a?.created_at || null,
      email_confirmed: Boolean(a?.email_confirmed_at),
      has_login: Boolean(a),
    };
  });

  // Login accounts that have no portal role (cannot open any dashboard).
  for (const a of authUsers) {
    if (seen.has(a.id)) continue;
    users.push({
      user_id: a.id,
      full_name: "",
      role: "no_role",
      department_id: null,
      department_code: null,
      department_name: null,
      is_active: false,
      email: a.email || null,
      last_sign_in_at: a.last_sign_in_at || null,
      created_at: a.created_at || null,
      email_confirmed: Boolean(a.email_confirmed_at),
      has_login: true,
    });
  }

  return NextResponse.json({ users });
}
