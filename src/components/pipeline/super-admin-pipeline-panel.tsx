"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePlatform } from "@/context/platform-context";
import { fetchPortalJson } from "@/lib/query-client";
import { PortalIcon } from "@/components/landing/portal-theme";
import {
  type PipelineSettings,
  describePipelineFlowForUploader,
} from "@/features/portal/pipeline";

interface PipelineApiResponse {
  settings: PipelineSettings;
  migrationRequired?: boolean;
  pipelineCounts?: {
    pending_coordinator: number;
    pending_hod: number;
    pending_dean: number;
    approved: number;
    rejected: number;
  };
}

export function SuperAdminPipelinePanel() {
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

  const isSuperAdmin =
    sessionStatus === "authenticated" &&
    (member?.role === "super_admin" || member?.role === "developer");

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const pipelineQuery = useQuery({
    queryKey: [
      "portal",
      "pipeline",
      { role: member?.role || "", cycle: activeCycleId || "", dept: activeDepartmentId || "" },
    ],
    enabled: isSuperAdmin,
    staleTime: 20_000,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      if (activeCycleId) qs.set("cycle", activeCycleId);
      if (activeDepartmentId) qs.set("department", activeDepartmentId);
      return fetchPortalJson<PipelineApiResponse>(
        `/api/portal/pipeline?${qs.toString()}`,
        signal
      );
    },
  });

  if (!isSuperAdmin) return null;

  const settings = pipelineQuery.data?.settings || pipelineSettings;
  const counts = pipelineQuery.data?.pipelineCounts;
  const migrationRequired = Boolean(pipelineQuery.data?.migrationRequired);

  const handleToggle = async (
    key: "coordinatorApproval" | "hodApproval" | "deanApproval"
  ) => {
    const next: PipelineSettings = {
      coordinatorApproval:
        key === "coordinatorApproval"
          ? !settings.coordinatorApproval
          : settings.coordinatorApproval,
      hodApproval:
        key === "hodApproval" ? !settings.hodApproval : settings.hodApproval,
      deanApproval:
        key === "deanApproval" ? !settings.deanApproval : settings.deanApproval,
    };

    setBusyKey(key);
    setBanner(null);
    try {
      const res = await fetch("/api/portal/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-settings",
          coordinatorApproval: next.coordinatorApproval,
          hodApproval: next.hodApproval,
          deanApproval: next.deanApproval,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Unable to save pipeline toggle.");
      }
      setPipelineSettings(json.settings);
      const promoted = Number(json.promotedCount || 0);
      setBanner({
        tone: "success",
        text:
          promoted > 0
            ? `Pipeline updated. ${promoted} pending record(s) at the disabled stage were automatically forwarded to the next active step.`
            : "Pipeline settings saved and applied across Faculty, Coordinator, HOD, Dean, and Super Admin dashboards.",
      });
      await queryClient.invalidateQueries({ queryKey: ["portal"] });
      await refreshWorkspace({ silent: true });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to update pipeline.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const gates: Array<{
    key: "coordinatorApproval" | "hodApproval" | "deanApproval";
    title: string;
    enabled: boolean;
    onDesc: string;
    offDesc: string;
  }> = [
    {
      key: "coordinatorApproval",
      title: "Coordinator Approval",
      enabled: settings.coordinatorApproval,
      onDesc: "Faculty uploads require Coordinator approval before going to HOD.",
      offDesc: "OFF — Faculty uploads skip straight to HOD; Coordinator dashboard is View-Only.",
    },
    {
      key: "hodApproval",
      title: "HOD Approval",
      enabled: settings.hodApproval,
      onDesc: "Coordinator & Faculty submissions require HOD verification before Dean.",
      offDesc: "OFF — Submissions skip straight to Dean; HOD dashboard is View-Only.",
    },
    {
      key: "deanApproval",
      title: "Dean Approval",
      enabled: settings.deanApproval,
      onDesc: "HOD, Coordinator & Faculty data require Dean approval before Super Admin.",
      offDesc: "OFF — Data reflects directly in Super Admin; Dean dashboard is View-Only.",
    },
  ];

  return (
    <div className="nirf-card border-border-strong p-6 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-badge-bg text-badge-fg text-[11px] font-bold">
              <PortalIcon name="shield" />
              <span>Upload &amp; Approval Pipeline Settings</span>
            </span>
            {counts && (
              <span className="text-[11px] font-semibold text-text-muted tabular-nums">
                Upstream Pending: {counts.pending_coordinator} Coordinator · {counts.pending_hod} HOD · {counts.pending_dean} Dean
              </span>
            )}
          </div>
          <h2 className="font-display text-lg font-semibold text-text-primary">
            Super Admin Approval Pipeline Controls
          </h2>
          <p className="text-xs text-text-muted">
            Toggle any verification gate ON or OFF. Super Admin metrics and official exports show only <strong>Approved</strong> data after Dean verification.
          </p>
        </div>
      </div>

      {migrationRequired && (
        <div className="p-3.5 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg text-xs text-semantic-warning font-medium">
          Run <code className="font-mono font-bold">supabase/migrations/20261217000012_approval_pipeline.sql</code> in Supabase SQL Editor to enable staged approval columns and routing.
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

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {gates.map((gate) => (
          <div
            key={gate.key}
            className={`p-4 rounded-[var(--r-md)] border flex flex-col justify-between gap-3 ${
              gate.enabled
                ? "bg-panel-2 border-border-strong"
                : "bg-bg-2 border-border opacity-90"
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-text-primary">
                  {gate.title}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={gate.enabled}
                  disabled={busyKey !== null}
                  onClick={() => void handleToggle(gate.key)}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                    gate.enabled
                      ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                      : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                  }`}
                >
                  {busyKey === gate.key
                    ? "Saving..."
                    : gate.enabled
                    ? "ON"
                    : "OFF (View-Only)"}
                </button>
              </div>
              <p className="text-[11px] text-text-muted leading-relaxed">
                {gate.enabled ? gate.onDesc : gate.offDesc}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="p-3.5 rounded-[var(--r-md)] border border-border bg-bg-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
        <div>
          <span className="font-bold text-text-primary">Faculty upload: </span>
          <span className="text-text-muted">
            {describePipelineFlowForUploader("faculty", settings)}
          </span>
        </div>
        <div>
          <span className="font-bold text-text-primary">Coordinator upload: </span>
          <span className="text-text-muted">
            {describePipelineFlowForUploader("coordinator", settings)}
          </span>
        </div>
        <div>
          <span className="font-bold text-text-primary">HOD upload: </span>
          <span className="text-text-muted">
            {describePipelineFlowForUploader("department_admin", settings)}
          </span>
        </div>
        <div>
          <span className="font-bold text-text-primary">Dean upload: </span>
          <span className="text-text-muted">
            {describePipelineFlowForUploader("dean", settings)}
          </span>
        </div>
      </div>
    </div>
  );
}
