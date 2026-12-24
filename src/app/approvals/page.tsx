"use client";

import React from "react";
import Link from "next/link";
import { usePlatform } from "@/context/platform-context";
import { NirfSkeleton } from "@/components/ui/nirf-ui";
import { ApprovalQueuePanel } from "@/components/pipeline/approval-queue-panel";
import { QueriesTrackerPanel } from "@/components/queries/queries-tracker-panel";

type QueueRole = React.ComponentProps<typeof ApprovalQueuePanel>["reviewerRole"];

/** One place, on every dashboard, for the signed-in person's approvals and queries. */
export default function ApprovalsAndQueriesPage() {
  const { sessionStatus, member } = usePlatform();

  if (sessionStatus === "loading") {
    return (
      <div className="space-y-4">
        <NirfSkeleton className="h-32" />
        <NirfSkeleton className="h-64" />
      </div>
    );
  }

  if (!member) {
    return (
      <div className="nirf-card p-8 text-center space-y-3">
        <p className="text-sm text-text-muted">Sign in to see your approvals and queries.</p>
        <Link href="/auth/login" className="nirf-btn nirf-btn-primary text-xs">
          Sign in
        </Link>
      </div>
    );
  }

  const role = member.role;
  const queueRole: QueueRole =
    role === "developer" || role === "super_admin"
      ? "super_admin"
      : (role as QueueRole);
  const fixesOwnSheets = role === "coordinator" || role === "faculty";

  return (
    <div className="space-y-6">
      <div className="nirf-card p-6 space-y-1">
        <h1 className="font-display text-2xl font-semibold text-text-primary">Approvals &amp; Queries</h1>
        <p className="text-xs text-text-muted">
          Items waiting for you, items returned to you with a message, and mistake queries on your sheets.
          Workflow: Faculty → Coordinator → HOD → Dean → Super Admin.
        </p>
      </div>

      <ApprovalQueuePanel reviewerRole={queueRole} />

      <QueriesTrackerPanel
        mode={fixesOwnSheets ? "coordinator" : "reviewer"}
        title={fixesOwnSheets ? "Queries & Mistakes Flagged on Your Sheets" : "Sheet Queries & Corrections"}
        subtitle={
          fixesOwnSheets
            ? "Sent by Dean, Super Admin, or HOD. Click Fix Mistake in Sheet to jump to the exact row."
            : "Mistake queries raised by Super Admin, Dean, or HOD. Track the fixes and verify them in the sheet."
        }
      />
    </div>
  );
}
