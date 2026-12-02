"use client";

import React from "react";
import Link from "next/link";
import { PortalIcon } from "@/components/landing/portal-theme";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <div
        role="alert"
        className="nirf-card max-w-md w-full p-8 text-center space-y-4 border-semantic-error-border"
      >
        <div className="w-12 h-12 mx-auto rounded-[var(--r-md)] border border-semantic-error-border bg-semantic-error-bg text-semantic-error flex items-center justify-center text-2xl">
          <PortalIcon name="shield" />
        </div>
        <p className="text-xs font-mono font-bold uppercase tracking-widest text-semantic-error">
          Workspace Error
        </p>
        <h1 className="font-display text-2xl font-semibold text-text-primary">
          Something Went Wrong
        </h1>
        <p className="text-sm text-text-muted">
          {error.message || "An unexpected error occurred while rendering this view."}
        </p>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="nirf-btn nirf-btn-primary"
          >
            <span>Try Again</span>
          </button>
          <Link href="/" className="nirf-btn nirf-btn-secondary">
            <span>Portal Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
