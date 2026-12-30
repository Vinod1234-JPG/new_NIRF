"use client";

import React from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { UpdateState, UpdateStatusSummary } from "@/features/portal/update-status";

export function updateSurfaceClass(state: UpdateState): string {
  return state === "updated"
    ? "border-semantic-info-border bg-semantic-info-bg/35"
    : "border-semantic-error-border bg-semantic-error-bg/25";
}

export function updatePillClass(state: UpdateState): string {
  return state === "updated"
    ? "border-semantic-info-border bg-semantic-info-bg text-semantic-info"
    : "border-semantic-error-border bg-semantic-error-bg text-semantic-error";
}

export function UpdateStatusBadge({
  status,
  showCounts = false,
  noun = "sheets",
  unassignedLabel,
  className,
}: {
  status: UpdateStatusSummary;
  showCounts?: boolean;
  noun?: string;
  unassignedLabel?: string;
  className?: string;
}) {
  const isUpdated = status.isUpdated;
  const Icon = isUpdated ? CheckCircle2 : AlertCircle;
  const displayLabel =
    !isUpdated && status.totalCount === 0 && unassignedLabel
      ? unassignedLabel
      : status.label;

  return (
    <Badge
      variant={isUpdated ? "info" : "destructive"}
      className={cn("font-semibold whitespace-nowrap", className)}
      data-update-state={status.state}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{displayLabel}</span>
      {showCounts && status.totalCount > 0 && !status.missingSheets && (
        <span className="font-mono text-[10px] opacity-85 tabular-nums">
          ({status.updatedCount}/{status.totalCount} {noun})
        </span>
      )}
    </Badge>
  );
}

export function UpdateStatusLegend({
  cycleName,
  className,
}: {
  cycleName?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 text-[11px] font-semibold",
        className
      )}
    >
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-semantic-info-border bg-semantic-info-bg text-semantic-info">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Blue = Updated</span>
      </span>
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-semantic-error-border bg-semantic-error-bg text-semantic-error">
        <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Red = Not Updated</span>
      </span>
      {cycleName && (
        <span className="text-text-muted">({cycleName})</span>
      )}
    </div>
  );
}
