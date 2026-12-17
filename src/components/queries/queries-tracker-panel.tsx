"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePlatform } from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import {
  buildQueryRedirectHref,
  canCloseOrReopenQueryRole,
  queryStatusMeta,
  reviewerRoleLabel,
  type PortalQuery,
} from "@/features/queries/types";
import { usePortalQueries } from "@/features/queries/use-portal-queries";
import { formatDateTime } from "@/lib/format-date";

export function QueriesTrackerPanel({
  mode,
  title,
  subtitle,
}: {
  mode: "coordinator" | "reviewer";
  title?: string;
  subtitle?: string;
}) {
  const { member, members, departments, activeDepartmentId } = usePlatform();
  const {
    queries,
    openCount,
    resolvedCount,
    migrationRequired,
    isLoading,
    resolveQuery,
    closeQuery,
    reopenQuery,
  } = usePortalQueries();

  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "resolved" | "closed">(
    mode === "coordinator" ? "open" : "all"
  );
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const deptById = useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );
  const memberById = useMemo(
    () => new Map(members.map((m) => [m.user_id, m])),
    [members]
  );

  const canReviewActions = canCloseOrReopenQueryRole(member?.role);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queries.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      const dCode = item.department_id ? deptById.get(item.department_id)?.code || "" : "";
      const coordName = item.assigned_coordinator_id
        ? memberById.get(item.assigned_coordinator_id)?.full_name || ""
        : "";
      return `${item.module_code} ${item.category_name} ${item.row_summary} ${item.field_label || ""} ${item.message} ${item.created_by_name} ${dCode} ${coordName}`
        .toLowerCase()
        .includes(q);
    });
  }, [queries, statusFilter, search, deptById, memberById]);

  const handleAction = async (
    q: PortalQuery,
    action: "resolve" | "close" | "reopen"
  ) => {
    if (busyId) return;
    setBusyId(q.id);
    setActionMsg(null);
    try {
      if (action === "resolve") {
        await resolveQuery(q.id, replyDrafts[q.id]?.trim());
        setActionMsg({
          tone: "success",
          text: `Marked query on "${q.category_name}" as fixed for reviewer verification.`,
        });
      } else if (action === "close") {
        await closeQuery(q.id);
        setActionMsg({
          tone: "success",
          text: `Closed verified query on "${q.category_name}".`,
        });
      } else {
        await reopenQuery(q.id);
        setActionMsg({
          tone: "success",
          text: `Reopened query on "${q.category_name}" for Coordinator attention.`,
        });
      }
    } catch (err) {
      setActionMsg({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to update query status.",
      });
    } finally {
      setBusyId(null);
    }
  };

  if (migrationRequired && mode === "coordinator") {
    return null;
  }

  return (
    <div
      className={`nirf-card p-6 space-y-4 ${
        openCount > 0 && mode === "coordinator"
          ? "border-semantic-warning-border bg-panel"
          : ""
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-text-primary">
              {title ||
                (mode === "coordinator"
                  ? "Queries & Mistakes Flagged for You"
                  : "Queries Sent to Coordinators")}
            </h2>
            {openCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold border bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning tabular-nums">
                {openCount} Open
              </span>
            )}
            {resolvedCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold border bg-semantic-info-bg border-semantic-info-border text-semantic-info tabular-nums">
                {resolvedCount} Fixed · Ready to Verify
              </span>
            )}
          </div>
          <p className="text-xs text-text-muted">
            {subtitle ||
              (mode === "coordinator"
                ? "Mistakes flagged by Dean, Super Admin, or HOD. Click Fix Mistake to jump straight to the exact sheet and row."
                : "Track corrections requested by Dean, Super Admin, or HOD across your active department scope.")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["open", "resolved", "closed", "all"] as const).map((tab) => {
            const count =
              tab === "all"
                ? queries.length
                : queries.filter((q) => q.status === tab).length;
            const label =
              tab === "open"
                ? "Open"
                : tab === "resolved"
                ? "Fixed"
                : tab === "closed"
                ? "Closed"
                : "All";
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`nirf-btn min-h-[32px] px-3 text-xs ${
                  statusFilter === tab ? "nirf-btn-primary" : "nirf-btn-secondary"
                }`}
              >
                {label} ({count})
              </button>
            );
          })}
          {queries.length > 4 && (
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter queries..."
              aria-label="Filter queries"
              className="nirf-input min-h-[32px] w-44 text-xs"
            />
          )}
        </div>
      </div>

      {migrationRequired && mode === "reviewer" && (
        <div
          role="status"
          className="p-3.5 rounded-[var(--r-sm)] border border-semantic-info-border bg-semantic-info-bg text-xs text-text-primary"
        >
          Run <code>supabase/migrations/20261217000009_nirf_queries.sql</code> in Supabase SQL Editor to enable Coordinator query tracking.
        </div>
      )}

      {actionMsg && (
        <div
          role={actionMsg.tone === "error" ? "alert" : "status"}
          className={`p-3 rounded-[var(--r-sm)] border text-xs font-semibold flex items-center justify-between gap-2 ${
            actionMsg.tone === "success"
              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
          }`}
        >
          <span>{actionMsg.text}</span>
          <button
            type="button"
            onClick={() => setActionMsg(null)}
            className="text-xs underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {isLoading && queries.length === 0 ? (
        <p className="text-xs text-text-muted py-3">Loading queries...</p>
      ) : filtered.length === 0 ? (
        <div className="p-6 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
          {statusFilter === "open"
            ? mode === "coordinator"
              ? "No open mistake queries pending for your assigned sections."
              : "No open queries in the current scope."
            : activeDepartmentId
            ? "No queries match this filter for the selected department."
            : "No queries recorded for this scope yet. Open any Excel sheet row and click Query to flag a mistake."}
        </div>
      ) : (
        <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
          {filtered.map((q) => {
            const deptCode = q.department_id
              ? deptById.get(q.department_id)?.code
              : null;
            const coordName = q.assigned_coordinator_id
              ? memberById.get(q.assigned_coordinator_id)?.full_name
              : null;
            const meta = queryStatusMeta(q.status);
            const redirectHref = buildQueryRedirectHref(q);
            const isBusy = busyId === q.id;

            return (
              <div
                key={q.id}
                className={`p-4 rounded-[var(--r-md)] border space-y-3 text-xs ${
                  q.status === "open" && q.priority === "urgent"
                    ? "border-semantic-error-border bg-semantic-error-bg/20"
                    : q.status === "open"
                    ? "border-semantic-warning-border bg-panel-2"
                    : "border-border bg-panel-2"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
                        {q.module_code}
                      </span>
                      <span className="font-bold text-text-primary">
                        {q.category_name || q.category_id}
                      </span>
                      {deptCode && (
                        <span className="font-mono px-1.5 py-0.5 rounded border border-border bg-panel text-accent-text font-bold">
                          {deptCode}
                        </span>
                      )}
                      {q.field_label && (
                        <span className="px-2 py-0.5 rounded border border-semantic-warning-border bg-semantic-warning-bg text-semantic-warning font-semibold">
                          Column: {q.field_label}
                        </span>
                      )}
                      {q.priority === "urgent" && (
                        <span className="px-2 py-0.5 rounded-full bg-semantic-error-bg border border-semantic-error-border text-semantic-error font-bold">
                          Urgent
                        </span>
                      )}
                    </div>
                    {q.row_summary && (
                      <p className="text-[11px] text-text-muted truncate">
                        Target: <span className="text-text-primary font-semibold">{q.row_summary}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-[var(--r-sm)] border border-border bg-panel space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
                    <span>
                      Raised by{" "}
                      <strong className="text-text-primary">
                        {q.created_by_name} ({reviewerRoleLabel(q.created_by_role)})
                      </strong>
                      {coordName ? ` → Coordinator: ${coordName}` : ""}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatDateTime(q.created_at)}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-text-primary">
                    {q.message}
                  </p>
                  {q.coordinator_reply && (
                    <p className="text-[11px] text-semantic-info pt-1 border-t border-border">
                      <strong>Coordinator note{q.resolved_by_name ? ` (${q.resolved_by_name})` : ""}:</strong>{" "}
                      {q.coordinator_reply}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={redirectHref}
                    className="nirf-btn nirf-btn-primary min-h-[34px] px-3 text-xs"
                  >
                    <span>
                      {mode === "coordinator"
                        ? "Fix Mistake in Sheet"
                        : "Open Flagged Row"}
                    </span>
                    <PortalIcon name="arrow" />
                  </Link>

                  <div className="flex flex-wrap items-center gap-2">
                    {q.status === "open" && (
                      <>
                        {mode === "coordinator" && (
                          <input
                            type="text"
                            value={replyDrafts[q.id] || ""}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [q.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional fix note..."
                            className="nirf-input min-h-[32px] w-44 text-xs"
                          />
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAction(q, "resolve")}
                          className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs"
                        >
                          {isBusy ? "Saving..." : "Mark Fixed"}
                        </button>
                      </>
                    )}

                    {canReviewActions && q.status !== "closed" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAction(q, "close")}
                        className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs text-semantic-success border-semantic-success-border"
                      >
                        {isBusy ? "Closing..." : "Verify & Close"}
                      </button>
                    )}

                    {canReviewActions && q.status !== "open" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAction(q, "reopen")}
                        className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs text-semantic-warning border-semantic-warning-border"
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
