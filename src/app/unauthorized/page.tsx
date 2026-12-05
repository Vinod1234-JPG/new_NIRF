"use client";

import Link from "next/link";
import { ShieldAlert, ArrowLeft, LogIn } from "lucide-react";
import { usePlatform } from "@/context/platform-context";
import { getDashboardPathForRole, normalizeUserRole } from "@/lib/rbac";

export default function UnauthorizedPage() {
  const { member, sessionStatus, signOut } = usePlatform();

  const isAuthenticated = sessionStatus === "authenticated" && Boolean(member);
  const role = normalizeUserRole(member?.role);
  const homePath = isAuthenticated && role ? getDashboardPathForRole(role) : "/auth/login";

  return (
    <main className="flex min-h-[75vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-[#DCE5D5] bg-white p-8 shadow-sm">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600">
          <ShieldAlert className="h-6 w-6" />
        </div>

        <p className="text-xs font-semibold uppercase tracking-wider text-red-600">
          Access Denied (403)
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-[#182214]">
          You do not have permission to view this page
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#52604D]">
          {isAuthenticated && member
            ? `Your current role (${member.role.replace("_", " ")}) is not authorized to open this workspace or administrative route.`
            : "You need an authorized institutional session to access this workspace."}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href={homePath}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4F6F1A] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#3F5914]"
          >
            <ArrowLeft className="h-4 w-4" />
            {isAuthenticated ? "Return to My Dashboard" : "Go to Login"}
          </Link>

          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5D5] bg-[#F7FAF4] px-4 py-2.5 text-sm font-medium text-[#2A3724] transition hover:bg-[#EDF3E6]"
            >
              <LogIn className="h-4 w-4" />
              Switch Account
            </button>
          ) : null}
        </div>
      </div>
    </main>
  );
}
