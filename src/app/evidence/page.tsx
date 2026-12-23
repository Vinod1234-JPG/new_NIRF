"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FolderGit2, Lock, Search, FileText } from "lucide-react";
import { usePlatform } from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import { NirfSkeleton } from "@/components/ui/nirf-ui";
import { DashboardManualButton } from "@/components/ui/dashboard-manual-button";
import { formatDate } from "@/lib/format-date";
import { DocumentUploadForm } from "@/components/pipeline/document-upload-form";
import { approvalStageBadgeMeta } from "@/features/portal/pipeline";

export default function EvidencePage() {
  const { sessionStatus, backendConfigured, member, evidence } = usePlatform();
  const [searchQuery, setSearchQuery] = useState("");

  const isLoadingSession = sessionStatus === "loading";
  const isAuthorized =
    sessionStatus === "authenticated" &&
    Boolean(member);

  const filtered = evidence.filter((doc) =>
    `${doc.name} ${doc.storage_path}`
      .toLowerCase()
      .includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 pb-12 nirf-view-fade">
      <div className="nirf-card border-border-strong p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-badge-bg text-badge-fg">
            <FolderGit2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Private Supabase Storage (nirf-evidence)</span>
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-text-primary tracking-tight">
            Supporting Evidence Document Vault
          </h1>
          <p className="text-sm text-text-muted max-w-2xl">
            Row-scoped supporting documents stored privately with PostgreSQL RLS alignment across appointment letters, sanction orders, and checklists.
          </p>
        </div>
        <div className="shrink-0 self-start">
          <DashboardManualButton manualKey="evidence" />
        </div>
      </div>

      {isLoadingSession ? (
        <div className="nirf-card p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <NirfSkeleton className="h-28 w-full rounded-xl" />
          <NirfSkeleton className="h-28 w-full rounded-xl" />
          <NirfSkeleton className="h-28 w-full rounded-xl" />
        </div>
      ) : !isAuthorized ? (
        <div className="nirf-card p-8 text-center space-y-3">
          <Lock className="h-8 w-8 text-accent-text mx-auto" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-text-primary">
            Authorized Institutional Session Required
          </h2>
          <p className="text-xs text-text-muted max-w-md mx-auto">
            {backendConfigured
              ? "Sign in as Super Admin, Dean, HOD, or Coordinator to access private evidence metadata."
              : "Supabase private storage credentials are not yet configured. No simulated documents are displayed."}
          </p>
          <Link
            href="/auth/login"
            className="nirf-btn nirf-btn-primary text-xs inline-flex"
          >
            <span>Portal Sign In</span>
            <PortalIcon name="arrow" />
          </Link>
        </div>
      ) : (
        <>
        <DocumentUploadForm />
        <div className="nirf-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search
                className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search evidence documents..."
                aria-label="Search evidence documents"
                className="nirf-input pl-9 text-xs"
              />
            </div>
            <span className="text-xs font-bold text-text-muted tabular-nums">
              {filtered.length} file(s)
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 rounded-xl border border-border bg-bg-2 text-center text-xs text-text-muted">
              No supporting evidence attachments registered yet for your authorized scope.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((doc) => (
                <div
                  key={doc.id}
                  className="nirf-card nirf-card-interactive p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-panel-2 border border-border text-accent-text shrink-0">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-text-primary truncate">
                        {doc.name}
                      </p>
                      <p className="text-xs font-mono text-text-muted truncate mt-0.5">
                        {doc.storage_path}
                      </p>
                    </div>
                  </div>
                  {doc.approval_stage && (
                    <div className="space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          approvalStageBadgeMeta(doc.approval_stage).toneClass
                        }`}
                      >
                        {approvalStageBadgeMeta(doc.approval_stage).shortLabel}
                      </span>
                      {doc.rejection_reason && doc.approval_stage.startsWith("returned_") && (
                        <p className="text-[11px] text-semantic-error">Message: {doc.rejection_reason}</p>
                      )}
                    </div>
                  )}
                  <div className="pt-2 border-t border-border text-xs text-text-muted flex items-center justify-between">
                    <span>{formatDate(doc.created_at)}</span>
                    <a
                      href={`/api/portal/documents?download=${encodeURIComponent(doc.id)}`}
                      className="font-bold text-accent-text hover:underline"
                    >
                      Download
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        </>
      )}
    </div>
  );
}
