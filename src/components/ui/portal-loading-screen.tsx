"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { RefreshCw, ShieldCheck } from "lucide-react";

interface PortalLoadingScreenProps {
  institutionName?: string;
  academicYear?: string;
  onRetry?: () => void;
}

/**
 * Full-viewport themed loading screen for both Light and Dark modes.
 * Shown while verifying the institutional session and syncing workspace state so
 * protected routes never flash unauthenticated chrome or blank skeleton placeholders.
 */
export function PortalLoadingScreen({
  institutionName = "Maharaja Institute of Technology Mysore",
  academicYear = "NIRF Engineering Data Portal",
  onRetry,
}: PortalLoadingScreenProps) {
  const [showRecovery, setShowRecovery] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setShowRecovery(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading NIRF Engineering Data Portal"
      className="nirf-loading-backdrop relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-canvas px-4 py-10 text-text-primary"
    >
      {/* Subtle ambient dual-mode glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-80"
        style={{
          background:
            "radial-gradient(620px circle at 50% 35%, var(--row-selected), transparent 72%)",
        }}
      />

      <div className="relative z-10 w-full max-w-md rounded-[var(--r-lg)] border border-border-strong bg-panel p-8 shadow-donezo">
        <div className="flex flex-col items-center text-center">
          {/* Crest with dual orbital rings */}
          <div className="relative mb-6 flex h-24 w-24 items-center justify-center">
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-border"
            />
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-accent border-r-accent-display"
              style={{ animationDuration: "1.35s" }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-2 animate-spin rounded-full border border-transparent border-b-accent-text/70"
              style={{ animationDuration: "2.2s", animationDirection: "reverse" }}
            />
            <div className="relative flex h-16 w-16 items-center justify-center rounded-full border border-border bg-panel-2 shadow-sm">
              <Image
                src="/images/mit-logo.png"
                alt={`${institutionName} crest`}
                width={44}
                height={44}
                priority
                className="h-11 w-11 rounded-full object-contain"
              />
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-panel-2 px-3 py-1 text-[11px] font-bold tracking-wide text-accent-text">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Verifying Institutional Workspace</span>
          </span>

          <h1 className="mt-4 font-display text-xl font-semibold tracking-tight text-text-primary">
            {institutionName}
          </h1>
          <p className="mt-1 text-xs font-medium text-text-muted">
            {academicYear} · Syncing Excel Modules &amp; Analytics
          </p>

          {/* Indeterminate progress sweep */}
          <div className="mt-6 w-full overflow-hidden rounded-full border border-border bg-bg-2 p-0.5">
            <div className="nirf-loading-bar h-2 w-2/5 rounded-full" />
          </div>

          <div className="mt-4 grid w-full grid-cols-3 gap-2 text-[11px] text-text-muted">
            <div className="rounded-[var(--r-sm)] border border-border bg-bg-2 px-2 py-1.5 font-medium">
              Auth Session
            </div>
            <div className="rounded-[var(--r-sm)] border border-border bg-bg-2 px-2 py-1.5 font-medium">
              Cycle Scope
            </div>
            <div className="rounded-[var(--r-sm)] border border-border bg-bg-2 px-2 py-1.5 font-medium">
              Excel Registry
            </div>
          </div>

          {showRecovery && (
            <div className="mt-6 w-full space-y-2.5 border-t border-border pt-4">
              <p className="text-xs text-text-muted">
                Taking longer than expected? Refresh the session or reload the page.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="nirf-btn nirf-btn-primary min-h-[36px] px-3.5 text-xs inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry Sync</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="nirf-btn nirf-btn-secondary min-h-[36px] px-3.5 text-xs"
                >
                  Reload Page
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
