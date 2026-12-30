"use client";

import React, { useRef, useState } from "react";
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
  approvalStageBadgeMeta,
  describePipelineFlowForUploader,
} from "@/features/portal/pipeline";

type ItemKind = "record" | "document";

interface QueueGroup {
  groupKey: string;
  kind: ItemKind;
  mode: "review" | "returned";
  stage: ApprovalStage;
  categoryId: string;
  categoryName: string;
  moduleCode: string;
  departmentId: string | null;
  departmentCode: string;
  departmentName: string;
  cycleId: string;
  cycleName: string;
  submittedByName: string;
  submittedRole: string;
  latestAt: string;
  count: number;
  ids: string[];
  canReturnDown: boolean;
  returnDownLabel: string | null;
  message: string | null;
  messageByName: string | null;
  messageByRole: string | null;
  previewRows: Array<{
    id: string;
    label: string;
    submittedByName: string;
    submittedRole: string;
    updatedAt: string;
    message: string | null;
  }>;
}

type StageCounts = Record<ApprovalStage, number>;

interface PipelineGetResponse {
  settings: PipelineSettings;
  reviewerTargetStage: ApprovalStage | null;
  returnedStage: ApprovalStage | null;
  viewOnly: boolean;
  migrationRequired?: boolean;
  documentsMigrationRequired?: boolean;
  reviewGroups: QueueGroup[];
  returnedGroups: QueueGroup[];
  pipelineCounts: StageCounts;
  documentCounts: StageCounts;
}

export type QueueRole = "faculty" | "coordinator" | "department_admin" | "dean" | "super_admin";

interface ApprovalQueuePanelProps {
  reviewerRole: QueueRole;
}

type PostAction = "approve" | "reject" | "resubmit" | "return_down";

const ROLE_TITLE: Record<QueueRole, string> = {
  faculty: "My Submissions & Returned Items",
  coordinator: "Coordinator Approval Queue",
  department_admin: "HOD Approval Queue",
  dean: "Dean Approval Queue",
  super_admin: "Super Admin Final Approval Queue",
};

const ROLE_FROM: Record<QueueRole, string> = {
  faculty: "",
  coordinator: "Faculty",
  department_admin: "Coordinator",
  dean: "HOD",
  super_admin: "Dean",
};

const ROLE_DOWN: Record<QueueRole, string> = {
  faculty: "",
  coordinator: "Faculty",
  department_admin: "Coordinator",
  dean: "HOD",
  super_admin: "Dean",
};

const COUNT_CHIPS: Array<{ stage: ApprovalStage; label: string }> = [
  { stage: "pending_coordinator", label: "At Coordinator" },
  { stage: "pending_hod", label: "At HOD" },
  { stage: "pending_dean", label: "At Dean" },
  { stage: "pending_super_admin", label: "At Super Admin" },
];

const RETURNED_CHIPS: ApprovalStage[] = [
  "returned_dean",
  "returned_hod",
  "returned_coordinator",
  "returned_faculty",
];

function itemWord(kind: ItemKind, n: number) {
  if (kind === "document") return n === 1 ? "document" : "documents";
  return n === 1 ? "row" : "rows";
}

export function ApprovalQueuePanel({ reviewerRole }: ApprovalQueuePanelProps) {
  const {
    sessionStatus,
    member,
    activeCycleId,
    pipelineSettings,
    refreshWorkspace,
  } = usePlatform();
  const queryClient = useQueryClient();

  const isAuthorized = sessionStatus === "authenticated" && Boolean(member);
  // The queue is the person's inbox: it always lists everything waiting for them, so it matches
  // the "items waiting for your approval" banner and menu badge. The department picked in the top
  // bar does not hide items (Dean / Super Admin see every department; each group names its dept).
  const effectiveDept =
    member?.role === "department_admin" || member?.role === "coordinator" || member?.role === "faculty"
      ? member.department_id || ""
      : "";

  const pipelineQuery = useQuery({
    queryKey: [
      "portal",
      "pipeline",
      { reviewerRole, userId: member?.user_id || "", cycle: activeCycleId || "", dept: effectiveDept },
    ],
    enabled: isAuthorized,
    staleTime: 15_000,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (effectiveDept) qs.set("department", effectiveDept);
      return fetchPortalJson<PipelineGetResponse>(`/api/portal/pipeline?${qs.toString()}`, signal);
    },
  });

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [messageTarget, setMessageTarget] = useState<{
    action: "reject" | "return_down";
    kind: ItemKind;
    ids: string[];
    title: string;
    toLabel: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [replaceId, setReplaceId] = useState<string | null>(null);

  if (!isAuthorized) return null;

  const data = pipelineQuery.data;
  const settings = data?.settings || pipelineSettings;
  const viewOnly = data?.viewOnly ?? false;
  const reviewGroups = data?.reviewGroups || [];
  const returnedGroups = data?.returnedGroups || [];
  const counts = data?.pipelineCounts;
  const docCounts = data?.documentCounts;
  const migrationRequired = Boolean(data?.migrationRequired);
  const canReview = reviewerRole !== "faculty" && !viewOnly && Boolean(data?.reviewerTargetStage);
  const pendingTotal = reviewGroups.reduce((s, g) => s + g.count, 0);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["portal"] });
    await refreshWorkspace({ silent: true });
  };

  const post = async (
    action: PostAction,
    kind: ItemKind,
    ids: string[],
    key: string,
    reason?: string
  ) => {
    setBusyKey(key);
    setBanner(null);
    try {
      const res = await fetch("/api/portal/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ...(kind === "record" ? { recordIds: ids } : { documentIds: ids }),
          ...(reason ? { reason } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "The update failed.");
      const where = approvalStageBadgeMeta(json.toStage).shortLabel;
      const n = Number(json.processed || 0);
      const what = `${n} ${itemWord(kind, n)}`;
      const text =
        action === "approve"
          ? `Approved ${what}. Now: ${where}.`
          : action === "resubmit"
          ? `Resubmitted ${what}. It restarts the approval chain: ${where}.`
          : `Returned ${what} with your message. Now: ${where}.`;
      setBanner({ tone: "success", text });
      await refresh();
      return true;
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "The update failed." });
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const handleMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageTarget) return;
    const ok = await post(messageTarget.action, messageTarget.kind, messageTarget.ids, "message-modal", message.trim());
    if (ok) {
      setMessageTarget(null);
      setMessage("");
    }
  };

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !replaceId) return;
    setBusyKey(`replace-${replaceId}`);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("replaceId", replaceId);
      const res = await fetch("/api/portal/documents", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Upload failed.");
      setBanner({
        tone: "success",
        text: `Uploaded the corrected document. It restarts the approval chain: ${approvalStageBadgeMeta(json.approvalStage).shortLabel}.`,
      });
      await refresh();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Upload failed." });
    } finally {
      setBusyKey(null);
      setReplaceId(null);
    }
  };

  const sheetHref = (g: QueueGroup) =>
    `/workbooks/${encodeURIComponent(g.moduleCode)}?category=${encodeURIComponent(g.categoryId)}`;

  const renderPreview = (g: QueueGroup) =>
    expandedKey === g.groupKey && g.previewRows.length > 0 ? (
      <div className="table-scroll rounded-[var(--r-sm)] border border-border bg-bg-2">
        <table className="nirf-table text-xs">
          <thead>
            <tr>
              <th>Submitted by</th>
              <th>{g.kind === "document" ? "Document" : "Preview fields"}</th>
              {g.mode === "returned" && <th>Message</th>}
              {g.kind === "document" && <th className="text-right">File</th>}
            </tr>
          </thead>
          <tbody>
            {g.previewRows.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap text-text-muted">
                  {row.submittedByName} ({row.submittedRole})
                </td>
                <td className="text-text-primary">{row.label}</td>
                {g.mode === "returned" && <td className="text-semantic-error">{row.message || "—"}</td>}
                {g.kind === "document" && (
                  <td className="text-right whitespace-nowrap">
                    <a
                      href={`/api/portal/documents?download=${encodeURIComponent(row.id)}`}
                      className="text-accent-text font-bold hover:underline"
                    >
                      Download
                    </a>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : null;

  const groupHeader = (g: QueueGroup) => (
    <div className="space-y-1 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-badge-bg text-badge-fg">
          {g.departmentCode} · {g.moduleCode}
        </span>
        <span className="font-bold text-sm text-text-primary">{g.categoryName}</span>
        <span
          className={`px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${approvalStageBadgeMeta(g.stage).toneClass}`}
        >
          {g.count} {itemWord(g.kind, g.count)}
        </span>
        {g.kind === "document" && (
          <span className="px-2 py-0.5 rounded-full border border-border bg-panel-2 text-[11px] font-bold text-text-secondary">
            Documents
          </span>
        )}
      </div>
      <p className="text-[11px] text-text-muted">
        Submitted by <strong>{g.submittedByName}</strong> ({g.submittedRole}) · {g.cycleName} · Updated{" "}
        {formatDateTime(g.latestAt)}
      </p>
    </div>
  );

  return (
    <div className="nirf-card border-border-strong p-6 space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        className="hidden"
        accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx"
        onChange={handleReplaceFile}
      />

      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-text-primary">{ROLE_TITLE[reviewerRole]}</h2>
            {reviewerRole !== "faculty" && (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  viewOnly
                    ? "bg-panel-2 border-border text-text-muted"
                    : pendingTotal > 0
                    ? "bg-semantic-warning-bg border-semantic-warning-border text-semantic-warning"
                    : "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                }`}
              >
                {viewOnly ? "View-only (approval switched OFF)" : `${pendingTotal} waiting for you`}
              </span>
            )}
            {returnedGroups.length > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-semantic-error-bg border-semantic-error-border text-semantic-error">
                {returnedGroups.reduce((s, g) => s + g.count, 0)} returned to you
              </span>
            )}
          </div>
          <p className="text-xs text-text-muted">
            {reviewerRole === "faculty"
              ? `Your uploads go: ${describePipelineFlowForUploader("faculty", settings)}. If anyone returns them, they come back down one step at a time with a message.`
              : viewOnly
              ? "Super Admin has switched OFF approval at your level. Submissions skip this step; you can still view them."
              : `Approve to send items up, or return them to the ${ROLE_DOWN[reviewerRole]} with a message.`}
          </p>
        </div>

        {counts && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
            {COUNT_CHIPS.map((c) => {
              const n = (counts[c.stage] || 0) + (docCounts?.[c.stage] || 0);
              return (
                <span
                  key={c.stage}
                  className="px-2.5 py-1 rounded-full border border-border bg-panel-2 text-text-secondary tabular-nums"
                >
                  {c.label}: {n}
                </span>
              );
            })}
            {(() => {
              const n = RETURNED_CHIPS.reduce(
                (s, st) => s + (counts[st] || 0) + (docCounts?.[st] || 0),
                0
              );
              return n > 0 ? (
                <span className="px-2.5 py-1 rounded-full border border-semantic-error-border bg-semantic-error-bg text-semantic-error tabular-nums">
                  Returned: {n}
                </span>
              ) : null;
            })()}
            <span className="px-2.5 py-1 rounded-full border border-semantic-success-border bg-semantic-success-bg text-semantic-success tabular-nums">
              Approved: {(counts.approved || 0) + (docCounts?.approved || 0)}
            </span>
          </div>
        )}
      </div>

      {migrationRequired && (
        <div className="p-3 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg text-xs text-semantic-warning">
          Run <code className="font-mono font-bold">supabase/migrations/20261223000013_stepwise_approval_workflow.sql</code>{" "}
          in the Supabase SQL Editor to turn on the approval workflow.
        </div>
      )}

      {banner && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 p-3 rounded-[var(--r-md)] border text-xs font-medium ${
            banner.tone === "success"
              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss" className="font-bold opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* ---------- Returned to me (with message) ---------- */}
      {returnedGroups.length > 0 && (
        <div className="rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg/40 p-4 space-y-3">
          <h3 className="font-bold text-xs text-semantic-error">Returned to you for correction</h3>
          {returnedGroups.map((g) => {
            const onlyFix = reviewerRole === "faculty";
            return (
              <div key={g.groupKey} className="rounded-[var(--r-md)] border border-border bg-panel-2 p-4 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  {groupHeader(g)}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedKey(expandedKey === g.groupKey ? null : g.groupKey)}
                      className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs"
                    >
                      <PortalIcon name="eye" />
                      <span>{expandedKey === g.groupKey ? "Hide" : "View"}</span>
                    </button>
                    {g.kind === "record" ? (
                      <Link href={sheetHref(g)} className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs">
                        Fix in sheet →
                      </Link>
                    ) : (
                      g.ids.length === 1 && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => {
                            setReplaceId(g.ids[0]);
                            replaceInputRef.current?.click();
                          }}
                          className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs"
                        >
                          {busyKey === `replace-${g.ids[0]}` ? "Uploading..." : "Upload corrected file"}
                        </button>
                      )
                    )}
                    {!onlyFix && g.canReturnDown && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setMessageTarget({
                            action: "return_down",
                            kind: g.kind,
                            ids: g.ids,
                            title: `${g.departmentCode} — ${g.categoryName}`,
                            toLabel: g.returnDownLabel || ROLE_DOWN[reviewerRole],
                          });
                          setMessage("");
                        }}
                        className="nirf-btn nirf-btn-ghost min-h-[34px] px-3 text-xs text-semantic-error"
                      >
                        Return to {g.returnDownLabel || ROLE_DOWN[reviewerRole]}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => void post("resubmit", g.kind, g.ids, g.groupKey)}
                      className="nirf-btn nirf-btn-primary min-h-[34px] px-3 text-xs"
                      title="Send it up again. It restarts the full approval chain."
                    >
                      {busyKey === g.groupKey ? "Resubmitting..." : `Resubmit (${g.count})`}
                    </button>
                  </div>
                </div>
                <div className="p-3 rounded-[var(--r-sm)] border border-semantic-error-border bg-bg-2 text-xs">
                  <span className="font-bold text-semantic-error">
                    Message{g.messageByName ? ` from ${g.messageByName}` : ""}
                    {g.messageByRole ? ` (${g.messageByRole})` : ""}:
                  </span>{" "}
                  <span className="text-text-primary">{g.message || "Returned for correction"}</span>
                </div>
                {renderPreview(g)}
              </div>
            );
          })}
          <p className="text-[11px] text-text-muted">
            {reviewerRole === "faculty"
              ? "Correct the data in the sheet (saving a correction resubmits it automatically) or upload a corrected document. It then goes through Coordinator → HOD → Dean → Super Admin again."
              : "Fix it and resubmit (it restarts the full chain), resubmit it as it is, or return it one more step down with your own message."}
          </p>
        </div>
      )}

      {/* ---------- Waiting for my approval ---------- */}
      {reviewerRole !== "faculty" && !viewOnly && reviewGroups.length === 0 && !migrationRequired && (
        <div className="p-5 rounded-[var(--r-md)] border border-border bg-bg-2 text-xs text-text-muted text-center">
          Nothing is waiting for your approval right now.
        </div>
      )}

      {canReview && reviewGroups.length > 0 && (
        <div className="space-y-3">
          {reviewGroups.map((g) => (
            <div key={g.groupKey} className="rounded-[var(--r-md)] border border-border bg-panel-2 p-4 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {groupHeader(g)}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExpandedKey(expandedKey === g.groupKey ? null : g.groupKey)}
                    className="nirf-btn nirf-btn-secondary min-h-[34px] px-3 text-xs"
                  >
                    <PortalIcon name="eye" />
                    <span>{expandedKey === g.groupKey ? "Hide" : "Preview"}</span>
                  </button>
                  {g.kind === "record" && (
                    <Link href={sheetHref(g)} className="nirf-btn nirf-btn-ghost min-h-[34px] px-3 text-xs text-accent-text">
                      Open sheet →
                    </Link>
                  )}
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => {
                      setMessageTarget({
                        action: "reject",
                        kind: g.kind,
                        ids: g.ids,
                        title: `${g.departmentCode} — ${g.categoryName}`,
                        toLabel: ROLE_FROM[reviewerRole],
                      });
                      setMessage("");
                    }}
                    className="nirf-btn nirf-btn-ghost min-h-[34px] px-3 text-xs text-semantic-error"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void post("approve", g.kind, g.ids, g.groupKey)}
                    className="nirf-btn nirf-btn-primary min-h-[34px] px-3 text-xs"
                  >
                    <PortalIcon name="check" />
                    <span>{busyKey === g.groupKey ? "Approving..." : `Approve (${g.count})`}</span>
                  </button>
                </div>
              </div>
              {renderPreview(g)}
            </div>
          ))}
        </div>
      )}

      {reviewerRole !== "faculty" && viewOnly && (
        <div className="p-4 rounded-[var(--r-md)] border border-border bg-panel-2 text-xs text-text-muted flex items-center gap-2">
          <PortalIcon name="eye" />
          <span>Approve and Reject are hidden because Super Admin switched OFF this step.</span>
        </div>
      )}

      <NirfModal
        open={Boolean(messageTarget)}
        onClose={() => setMessageTarget(null)}
        title={`${messageTarget?.action === "reject" ? "Reject" : "Return"} — ${messageTarget?.title || ""}`}
        subtitle={`It goes back to the ${messageTarget?.toLabel || "previous step"} with your message.`}
      >
        <form onSubmit={handleMessageSubmit} className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <label htmlFor="pipeline-return-message" className="font-bold text-text-secondary">
              Message for the {messageTarget?.toLabel || "previous step"}
            </label>
            <textarea
              id="pipeline-return-message"
              required
              minLength={3}
              maxLength={500}
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Faculty count on Sheet 2 does not match the sanctioned list. Please correct and resubmit."
              className="nirf-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button type="button" onClick={() => setMessageTarget(null)} className="nirf-btn nirf-btn-ghost text-xs">
              Cancel
            </button>
            <button type="submit" disabled={busyKey !== null} className="nirf-btn nirf-btn-primary text-xs">
              {busyKey === "message-modal" ? "Sending..." : `Send back to ${messageTarget?.toLabel || "previous step"}`}
            </button>
          </div>
        </form>
      </NirfModal>
    </div>
  );
}
