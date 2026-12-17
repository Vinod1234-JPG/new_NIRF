"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePlatform } from "@/context/platform-context";
import { fetchPortalJson } from "@/lib/query-client";
import { PortalIcon } from "@/components/landing/portal-theme";
import { NirfModal } from "@/components/ui/nirf-ui";
import { formatDateTime } from "@/lib/format-date";
import {
  type ApprovalStage,
  type PipelineSettings,
  describePipelineFlowForUploader,
} from "@/features/portal/pipeline";

interface PendingGroup {
  groupKey: string;
  categoryId: string;
  categoryName: string;
  moduleCode: string;
  departmentId: string | null;
  departmentCode: string;
  departmentName: string;
  cycleId: string;
  cycleName: string;
  stage: ApprovalStage;
  submittedByName: string;
  submittedRole: string;
  latestAt: string;
  count: number;
  recordIds: string[];
  previewRows: Array<{
    id: string;
    values: Record<string, string | number>;
    submittedByName: string;
    submittedRole: string;
    updatedAt: string;
  }>;
}

interface ReturnedRow {
  id: string;
  categoryId: string;
  categoryName: string;
  moduleCode: string;
  departmentCode: string;
  cycleId: string;
  rejectionReason: string;
  updatedAt: string;
  values: Record<string, string | number>;
}

interface PipelineGetResponse {
  settings: PipelineSettings;
  reviewerTargetStage: ApprovalStage | null;
  viewOnly: boolean;
  migrationRequired?: boolean;
  pendingGroups: PendingGroup[];
  returnedRows: ReturnedRow[];
  pipelineCounts: {
    pending_coordinator: number;
    pending_hod: number;
    pending_dean: number;
    approved: number;
    rejected: number;
  };
}

interface ApprovalQueuePanelProps {
  reviewerRole: "faculty" | "coordinator" | "department_admin" | "dean";
}

export function ApprovalQueuePanel({ reviewerRole }: ApprovalQueuePanelProps) {
  const {
    sessionStatus,
    member,
    activeCycleId,
    activeDepartmentId,
    pipelineSettings,
    setPipelineSettings,
    refreshWorkspace,
  } = usePlatform();
  const queryClient = useQueryClient();

  const isAuthorized =
    sessionStatus === "authenticated" && Boolean(member);

  const effectiveDept =
    member?.role === "department_admin" ||
    member?.role === "coordinator" ||
    member?.role === "faculty"
      ? member.department_id || ""
      : activeDepartmentId || "";

  const pipelineQuery = useQuery({
    queryKey: [
      "portal",
      "pipeline",
      {
        reviewerRole,
        userId: member?.user_id || "",
        cycle: activeCycleId || "",
        dept: effectiveDept,
      },
    ],
    enabled: isAuthorized,
    staleTime: 15_000,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (effectiveDept) qs.set("department", effectiveDept);
      return fetchPortalJson<PipelineGetResponse>(
        `/api/portal/pipeline?${qs.toString()}`,
        signal
      );
    },
  });

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [busyGroupKey, setBusyGroupKey] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{
    recordIds: string[];
    title: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [banner, setBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  if (!isAuthorized) return null;

  const data = pipelineQuery.data;
  const settings = data?.settings || pipelineSettings;
  const viewOnly = data?.viewOnly ?? false;
  const pendingGroups = data?.pendingGroups || [];
  const returnedRows = data?.returnedRows || [];
  const counts = data?.pipelineCounts;
  const migrationRequired = Boolean(data?.migrationRequired);

  const canActAsReviewer =
    !viewOnly &&
    member?.role === reviewerRole &&
    (reviewerRole === "coordinator" ||
      reviewerRole === "department_admin" ||
      reviewerRole === "dean");

  const handleApprove = async (recordIds: string[], busyKey: string, label: string) => {
    setBusyGroupKey(busyKey);
    setBanner(null);
    try {
      const res = await fetch("/api/portal/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve", recordIds }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Approval failed.");
      }
      if (data?.settings) setPipelineSettings(data.settings);
      const nextLabel =
        json.toStage === "pending_hod"
          ? "HOD Verification"
          : json.toStage === "pending_dean"
          ? "Dean Approval"
          : "Approved (Published to Super Admin)";
      setBanner({
        tone: "success",
        text: `Approved ${json.processed} row(s) in ${label}. Moved to: ${nextLabel}.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["portal"] });
      await refreshWorkspace({ silent: true });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to approve records.",
      });
    } finally {
      setBusyGroupKey(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusyGroupKey("reject-modal");
    setBanner(null);
    try {
      const res = await fetch("/api/portal/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reject",
          recordIds: rejectTarget.recordIds,
          reason: rejectReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Return failed.");
      }
      setRejectTarget(null);
      setRejectReason("");
      setBanner({
        tone: "success",
        text: `Returned ${json.processed} row(s) to the submitter for correction.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["portal"] });
      await refreshWorkspace({ silent: true });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to return records.",
      });
    } finally {
      setBusyGroupKey(null);
    }
  };

  const titleByRole: Record<ApprovalQueuePanelProps["reviewerRole"], string> = {
    faculty: "Your Upload Approval Pipeline Status",
    coordinator: "Coordinator Approval Queue (Faculty Submissions)",
    department_admin: "HOD Verification Queue (Coordinator & Faculty Data)",
    dean: "Dean Approval Queue (Department Verification -> Super Admin)",
  };

  const activeRouteHint = describePipelineFlowForUploader(
    reviewerRole === "department_admin" ? "department_admin" : reviewerRole,
    settings
  );

  return (
    <div className="nirf-card border-border-strong p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-text-primary">
              {titleByRole[reviewerRole]}
            </h2>
            {reviewerRole !== "faculty" && (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  viewOnly
                    ? "bg-panel-2 border-border text-text-muted"
                    : pendingGroups.length > 0
                    ? "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning"
                    : "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                }`}
              >
                {viewOnly
                  ? "View-Only (Approval Toggled OFF)"
                  : `${pendingGroups.reduce((s, g) => s + g.count, 0)} Pending Row(s)`}
              </span>
            )}
          </div>
          <p className="text-xs text-text-muted">
            {reviewerRole === "faculty"
              ? `Active submission path: ${activeRouteHint}`
              : viewOnly
              ? "Super Admin has toggled OFF approval at this dashboard level. Submissions automatically skip to the next active gate; this dashboard operates in View-Only mode."
              : `Review pending sheet batches below. Approved batches forward immediately along the pipeline (${activeRouteHint}).`}
          </p>
        </div>

        {counts && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
            {reviewerRole === "faculty" || reviewerRole === "coordinator" ? (
              <span className="px-2.5 py-1 rounded-full border border-border bg-panel-2 text-text-secondary tabular-nums">
                At Coordinator: {counts.pending_coordinator}
              </span>
            ) : null}
            {reviewerRole !== "dean" && (
              <span className="px-2.5 py-1 rounded-full border border-border bg-panel-2 text-text-secondary tabular-nums">
                At HOD: {counts.pending_hod}
              </span>
            )}
            <span className="px-2.5 py-1 rounded-full border border-border bg-panel-2 text-text-secondary tabular-nums">
              At Dean: {counts.pending_dean}
            </span>
            <span className="px-2.5 py-1 rounded-full border border-semantic-success-border bg-semantic-success-bg text-semantic-success tabular-nums">
              Approved: {counts.approved}
            </span>
          </div>
        )}
      </div>

      {migrationRequired && (
        <div className="p-3 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg text-xs text-semantic-warning">
          Run <code className="font-mono font-bold">supabase/migrations/20261217000012_approval_pipeline.sql</code> in Supabase SQL Editor to activate the multi-stage approval queue.
        </div>
      )}

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 p-3 rounded-[var(--r-md)] border text-xs font-medium ${
            banner.tone === "success"
              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="font-bold opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {reviewerRole !== "faculty" && !viewOnly && pendingGroups.length === 0 && !migrationRequired && (
        <div className="p-5 rounded-[var(--r-md)] border border-border bg-bg-2 text-xs text-text-muted text-center">
          No pending submissions waiting for your approval right now.
        </div>
      )}

      {reviewerRole !== "faculty" && viewOnly && (
        <div className="p-4 rounded-[var(--r-md)] border border-border bg-panel-2 text-xs text-text-muted flex items-center gap-2">
          <PortalIcon name="eye" />
          <span>
            Approval buttons are hidden because Super Admin turned OFF this verification step in Pipeline Settings. You retain full view visibility for your scope.
          </span>
        </div>
      )}

      {!viewOnly && pendingGroups.length > 0 && (
        <div className="space-y-3">
          {pendingGroups.map((group) => {
            const isExpanded = expandedKey === group.groupKey;
            const sheetHref = `/workbooks/${encodeURIComponent(group.moduleCode)}?category=${encodeURIComponent(
              group.categoryId
            )}`;

            return (
              <div
                key={group.groupKey}
                className="rounded-[var(--r-md)] border border-border bg-panel-2 p-4 space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
                        {group.departmentCode} · {group.moduleCode}
                      </span>
                      <span className="font-bold text-sm text-text-primary">
                        {group.categoryName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-semantic-warning-bg border border-semantic-warning-border text-semantic-warning text-[11px] font-bold tabular-nums">
                        {group.count} row{group.count === 1 ? "" : "s"} pending
                      </span>
                    </div>
                    <p className="text-[11px] text-text-muted">
                      Submitted by <strong>{group.submittedByName}</strong> ({group.submittedRole}) · Cycle: {group.cycleName} · Updated {formatDateTime(group.latestAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedKey(isExpanded ? null : group.groupKey)}
                      className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs"
                    >
                      <PortalIcon name="eye" />
                      <span>{isExpanded ? "Hide Rows" : "Preview Rows"}</span>
                    </button>
                    <Link
                      href={sheetHref}
                      className="nirf-btn nirf-btn-ghost min-h-[34px] px-3 text-xs text-accent-text"
                    >
                      Open Sheet →
                    </Link>
                    {canActAsReviewer && (
                      <>
                        <button
                          type="button"
                          disabled={busyGroupKey !== null}
                          onClick={() => {
                            setRejectTarget({
                              recordIds: group.recordIds,
                              title: `${group.departmentCode} — ${group.categoryName} (${group.count} rows)`,
                            });
                            setRejectReason("");
                          }}
                          className="nirf-btn nirf-btn-ghost min-h-[34px] px-3 text-xs text-semantic-error"
                        >
                          Return
                        </button>
                        <button
                          type="button"
                          disabled={busyGroupKey !== null}
                          onClick={() =>
                            void handleApprove(
                              group.recordIds,
                              group.groupKey,
                              `${group.departmentCode} ${group.categoryName}`
                            )
                          }
                          className="nirf-btn nirf-btn-primary min-h-[34px] px-3 text-xs"
                        >
                          <PortalIcon name="check" />
                          <span>
                            {busyGroupKey === group.groupKey
                              ? "Approving..."
                              : `Approve All (${group.count})`}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isExpanded && group.previewRows.length > 0 && (
                  <div className="table-scroll rounded-[var(--r-sm)] border border-border bg-bg-2">
                    <table className="nirf-table text-xs">
                      <thead>
                        <tr>
                          <th>Submitted</th>
                          <th>Preview Fields</th>
                          <th className="text-right">Row Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.previewRows.map((row) => {
                          const entries = Object.entries(row.values || {})
                            .filter(([, v]) => v !== "" && v !== null && v !== undefined)
                            .slice(0, 4);
                          return (
                            <tr key={row.id}>
                              <td className="whitespace-nowrap text-text-muted">
                                {row.submittedByName} ({row.submittedRole})
                              </td>
                              <td className="text-text-primary">
                                {entries.map(([k, v]) => `${k}: ${String(v)}`).join(" · ") || "Row record"}
                              </td>
                              <td className="text-right whitespace-nowrap space-x-2">
                                {canActAsReviewer && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busyGroupKey !== null}
                                      onClick={() => {
                                        setRejectTarget({
                                          recordIds: [row.id],
                                          title: `${group.categoryName} (1 row)`,
                                        });
                                        setRejectReason("");
                                      }}
                                      className="text-semantic-error font-bold hover:underline"
                                    >
                                      Return
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyGroupKey !== null}
                                      onClick={() =>
                                        void handleApprove(
                                          [row.id],
                                          row.id,
                                          group.categoryName
                                        )
                                      }
                                      className="text-accent-text font-bold hover:underline"
                                    >
                                      {busyGroupKey === row.id ? "..." : "Approve"}
                                    </button>
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {returnedRows.length > 0 && (
        <div className="rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg/40 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-xs text-semantic-error">
              Returned for Correction ({returnedRows.length})
            </h3>
            <span className="text-[11px] text-text-muted">
              Edit &amp; re-save returned rows in their sheet to re-enter the approval pipeline.
            </span>
          </div>
          <div className="space-y-1.5">
            {returnedRows.slice(0, 6).map((ret) => (
              <div
                key={ret.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-[var(--r-sm)] border border-border bg-panel-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-text-primary">
                    {ret.moduleCode} · {ret.categoryName}
                  </div>
                  <div className="text-[11px] text-semantic-error">
                    Reason: {ret.rejectionReason}
                  </div>
                </div>
                <Link
                  href={`/workbooks/${encodeURIComponent(ret.moduleCode)}?category=${encodeURIComponent(
                    ret.categoryId
                  )}`}
                  className="nirf-btn nirf-btn-secondary min-h-[30px] px-3 text-xs shrink-0"
                >
                  Fix in Sheet →
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      <NirfModal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Return Submission — ${rejectTarget?.title || ""}`}
        subtitle="Specify what needs to be corrected before resubmission."
      >
        <form onSubmit={handleRejectSubmit} className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-bold text-text-secondary">
              Reason for Returning
            </label>
            <textarea
              required
              minLength={3}
              maxLength={500}
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Faculty count mismatch on Sheet 2; verify against sanctioned list and re-upload."
              className="nirf-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="nirf-btn nirf-btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyGroupKey !== null}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              {busyGroupKey === "reject-modal" ? "Returning..." : "Return to Submitter"}
            </button>
          </div>
        </form>
      </NirfModal>
    </div>
  );
}
