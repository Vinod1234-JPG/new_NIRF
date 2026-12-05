import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isSupabaseConfigured } from "@/features/portal/server";
import {
  isRolePermittedForPath,
  matchProtectedRoute,
  normalizeUserRole,
} from "@/lib/rbac";

function buildLoginRedirect(request: NextRequest, loginPath: string): URL {
  const url = new URL(loginPath, request.url);
  const fullTarget = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  url.searchParams.set("next", fullTarget);
  return url;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/static") ||
    pathname.startsWith("/api") ||
    pathname === "/" ||
    pathname === "/unauthorized" ||
    pathname.startsWith("/auth") ||
    pathname.endsWith("/login")
  ) {
    return NextResponse.next();
  }

  const matched = matchProtectedRoute(pathname);

  // Only incur remote supabase.auth.getUser() round-trip on protected routes in production
  if (!matched || process.env.NODE_ENV !== "production" || !isSupabaseConfigured()) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: Parameters<typeof response.cookies.set>[2] }>) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data } = await supabase.auth.getUser();

  if (!data.user) {
    return NextResponse.redirect(buildLoginRedirect(request, matched.login));
  }

  const { data: membership, error: membershipError } = await supabase
    .from("nirf_memberships")
    .select("role, is_active")
    .eq("user_id", data.user.id)
    .maybeSingle();

  // Fail closed: if membership cannot be confirmed (including a lookup error), send to login.
  if (membershipError || !membership || membership.is_active === false) {
    return NextResponse.redirect(buildLoginRedirect(request, matched.login));
  }

  const role = normalizeUserRole(membership.role);
  if (!role || !isRolePermittedForPath(role, pathname)) {
    return NextResponse.redirect(new URL("/unauthorized", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
