import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isSupabaseConfigured } from "@/features/portal/server";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/static") ||
    pathname.startsWith("/api") ||
    pathname === "/" ||
    pathname.startsWith("/auth") ||
    pathname.endsWith("/login")
  ) {
    return NextResponse.next();
  }

  const roleRoutes: Array<{ prefix: string; login: string }> = [
    { prefix: "/developer", login: "/developer/login" },
    { prefix: "/super-admin", login: "/super-admin/login" },
    { prefix: "/dean", login: "/dean/login" },
    { prefix: "/department-admin", login: "/department-admin/login" },
    { prefix: "/coordinator", login: "/coordinator/login" },
  ];

  const matched = roleRoutes.find((r) => pathname.startsWith(r.prefix));

  // Only incur remote supabase.auth.getUser() round-trip on protected role routes in production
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
    return NextResponse.redirect(new URL(matched.login, request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
