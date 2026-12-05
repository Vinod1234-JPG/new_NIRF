"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff } from "lucide-react";
import { THEME_CHANGE_EVENT } from "@/components/landing/portal-theme";

export interface ChartTokens {
  colors: string[];
  grid: string;
  axis: string;
  tooltipBg: string;
  tooltipBorder: string;
  text: string;
}

const DEFAULT_CHART_TOKENS: ChartTokens = {
  colors: [
    "var(--chart-1)",
    "var(--chart-2)",
    "var(--chart-3)",
    "var(--chart-4)",
    "var(--chart-5)",
    "var(--chart-6)",
    "var(--chart-7)",
    "var(--chart-8)",
  ],
  grid: "var(--chart-grid)",
  axis: "var(--chart-axis)",
  tooltipBg: "var(--chart-tooltip-bg)",
  tooltipBorder: "var(--chart-tooltip-border)",
  text: "var(--text)",
};

export function useChartTokens(): ChartTokens {
  const [tokens, setTokens] = useState<ChartTokens>(DEFAULT_CHART_TOKENS);

  useEffect(() => {
    const readTokens = () => {
      if (typeof window === "undefined") return;
      const cs = window.getComputedStyle(document.documentElement);
      const get = (name: string, fallback: string) =>
        cs.getPropertyValue(name).trim() || fallback;
      setTokens({
        colors: [
          get("--chart-1", "var(--chart-1)"),
          get("--chart-2", "var(--chart-2)"),
          get("--chart-3", "var(--chart-3)"),
          get("--chart-4", "var(--chart-4)"),
          get("--chart-5", "var(--chart-5)"),
          get("--chart-6", "var(--chart-6)"),
          get("--chart-7", "var(--chart-7)"),
          get("--chart-8", "var(--chart-8)"),
        ],
        grid: get("--chart-grid", "var(--chart-grid)"),
        axis: get("--chart-axis", "var(--chart-axis)"),
        tooltipBg: get("--chart-tooltip-bg", "var(--chart-tooltip-bg)"),
        tooltipBorder: get("--chart-tooltip-border", "var(--chart-tooltip-border)"),
        text: get("--text", "var(--text)"),
      });
    };

    readTokens();
    window.addEventListener(THEME_CHANGE_EVENT, readTokens);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, readTokens);
  }, []);

  return tokens;
}

export function NirfModal({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = "max-w-lg",
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const prevFocused = document.activeElement as HTMLElement | null;

    const focusTimer = window.setTimeout(() => {
      const firstFocusable = panelRef.current?.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      firstFocusable?.focus();
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      prevFocused?.focus?.();
    };
  }, [open]);

  if (!open || !mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      style={{ backgroundColor: "var(--overlay)" }}
    >
      <div
        ref={panelRef}
        className={`my-auto w-full ${maxWidthClass} max-h-[88vh] flex flex-col rounded-[var(--r-lg)] border border-border-strong bg-panel p-5 sm:p-6 text-text-primary shadow-donezo nirf-view-fade`}
      >
        <div className="flex items-start justify-between gap-4 mb-4 shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-semibold text-text-primary">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-text-muted mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close dialog"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-[var(--r-sm)] flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-row-hover transition-colors shrink-0"
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto flex-1 min-h-0 pr-1">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function NirfSkeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`nirf-skeleton ${className}`} aria-hidden="true" />;
}

export function NirfPasswordInput({
  className = "",
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={`nirf-input pr-11 ${className}`.trim()}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? "Hide password" : "Show password"}
        title={visible ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 px-3 flex items-center text-text-muted hover:text-text-primary transition-colors"
      >
        {visible ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
