"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FolderGit2, Lock, Search, FileText, ArrowUpRight } from "lucide-react";
import { usePlatform } from "@/context/platform-context";

export default function EvidencePage() {
  const { sessionStatus, backendConfigured, member, evidence } = usePlatform();
  const [searchQuery, setSearchQuery] = useState("");

  const isAuthorized =
    sessionStatus === "authenticated" &&
    member &&
    member.role !== "developer";

  const filtered = evidence.filter((doc) =>
    `${doc.name} ${doc.storage_path}`
      .toLowerCase()
      .includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 shadow-lg">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-800 border border-emerald-400/30 text-emerald-200 mb-2">
          <FolderGit2 className="h-3.5 w-3.5" />
          Private Supabase Storage (`nirf-evidence`)
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Supporting Evidence Document Vault
        </h1>
        <p className="text-xs sm:text-sm text-emerald-100/85 mt-1 max-w-2xl">
          Row-scoped supporting documents stored privately with PostgreSQL RLS alignment across appointment letters, sanction orders, and accessibility checklists.
        </p>
      </div>

      {!isAuthorized ? (
        <div className="donezo-card p-8 text-center space-y-3">
          <Lock className="h-8 w-8 text-forest-800 mx-auto" />
          <h2 className="text-base font-extrabold text-text-primary">
            Authorized Institutional Session Required
          </h2>
          <p className="text-xs text-text-muted max-w-md mx-auto">
            {backendConfigured
              ? "Sign in as Super Admin, Dean, HOD, or Coordinator to access private evidence metadata."
              : "Supabase private storage credentials are not yet configured. No simulated documents are displayed."}
          </p>
          <Link
            href="/auth/login"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-forest-800 text-white text-xs font-bold"
          >
            <span>Portal Sign In</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="donezo-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search evidence documents..."
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-border text-xs bg-surface text-text-primary"
              />
            </div>
            <span className="text-xs font-bold text-text-muted tabular-nums">
              {filtered.length} file(s)
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 rounded-2xl border border-border bg-canvas/50 text-center text-xs text-text-muted">
              No supporting evidence attachments registered yet for your authorized scope.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((doc) => (
                <div
                  key={doc.id}
                  className="donezo-card p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-forest-50 text-forest-800 shrink-0">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-text-primary truncate">
                        {doc.name}
                      </p>
                      <p className="text-xs font-mono text-text-muted truncate mt-0.5">
                        {doc.storage_path}
                      </p>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-border text-xs text-text-muted flex items-center justify-between">
                    <span>{new Date(doc.created_at).toLocaleDateString()}</span>
                    <span className="font-mono text-forest-800 font-bold">
                      Private Bucket
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
