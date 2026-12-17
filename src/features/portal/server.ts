import { createClient } from "@/lib/supabase/server";
import { Membership } from "./model";

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!url || !anon) return false;
  if (
    url.includes("mock-local.supabase.co") ||
    url.includes("your-project.supabase.co") ||
    anon.includes("mock-") ||
    anon.includes("your-anon-key")
  ) {
    return false;
  }
  return true;
}

export async function identity() {
  if (!isSupabaseConfigured()) {
    return {
      client: null,
      user: null,
      membership: null,
      backendConfigured: false,
      error:
        "Supabase backend environment is not configured. Add real project credentials in .env.local and apply migrations to sign in.",
    };
  }

  const client = await createClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    return {
      client,
      user: null,
      membership: null,
      backendConfigured: true,
      error: "Sign in to access institutional data.",
    };
  }

  const [
    { data: membership, error: profileError },
    { data: assurance, error: assuranceError },
  ] = await Promise.all([
    client
      .from("nirf_memberships")
      .select("user_id,full_name,role,department_id,is_active")
      .eq("user_id", data.user.id)
      .eq("is_active", true)
      .single(),
    client.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);

  if (profileError || !membership) {
    return {
      client,
      user: data.user,
      membership: null,
      backendConfigured: true,
      error:
        "Your active portal membership is not available. Contact your institution administrator.",
    };
  }

  if (
    !["coordinator", "faculty"].includes(membership.role) &&
    assurance?.nextLevel === "aal2" &&
    (assuranceError || assurance?.currentLevel !== "aal2")
  ) {
    return {
      client,
      user: data.user,
      membership: null,
      backendConfigured: true,
      error: "Multi-factor authentication (AAL2) is required for this role portal.",
    };
  }

  return {
    client,
    user: data.user,
    membership: membership as Membership,
    backendConfigured: true,
    error: null,
  };
}

export function sameOrigin(request: Request) {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const urlOrigin = new URL(request.url).origin;
  if (origin === urlOrigin) return true;
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost && origin === `${forwardedProto}://${forwardedHost}`) {
    return true;
  }
  return false;
}

/**
 * Developer has every Super Admin power on the server (owner decision, 2026-12-06).
 * The returned membership carries role "super_admin" so every Super Admin check applies,
 * while `actualRole` keeps "developer" for audit logs and Developer-only tools (branding).
 * Super Admin limits still apply: neither role can create Super Admin or Developer accounts.
 */
export type EffectiveMembership = Membership & { actualRole: Membership["role"] };

export function withAdminPowers(membership: Membership): EffectiveMembership {
  return membership.role === "developer"
    ? { ...membership, role: "super_admin", actualRole: "developer" }
    : { ...membership, actualRole: membership.role };
}

/**
 * Database row rules (RLS) still see the real "developer" role, which has no institutional rows.
 * For a Developer, read with the server key; the API applies Super Admin visibility in code.
 * Database functions that rely on the signed-in user (auth.uid()) must keep using the user client.
 */
export function readClientFor<T>(membership: Membership, userClient: T, adminClient: T | null): T {
  return membership.role === "developer" && adminClient ? adminClient : userClient;
}
